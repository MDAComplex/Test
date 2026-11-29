/**
 * Biom-Atmosphären: werden einmal als Schleife (Samples) berechnet und dann im Spiel geloopt.
 * Nur Instrumente und Naturgeräusche, kein Gesang. Alles bewusst leise und dezent.
 */
export type AmbKind = 'grove' | 'grove2' | 'grove3' | 'grove4' | 'grove5' | 'grove6' | 'grove7' | 'grove8' | 'beach' | 'forest' | 'snow' | 'snow2' | 'snow3' | 'snow4' | 'desert' | 'desert2' | 'desert3' | 'desert4';
export const SR = 22050;
export const LOOP_S = 32;

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

class Buf {
  L: Float32Array; R: Float32Array;
  constructor(public n: number) { this.L = new Float32Array(n); this.R = new Float32Array(n); }
  add(src: Float32Array, at: number, gain: number, pan = 0) {
    const gl = gain * Math.cos((pan + 1) * Math.PI / 4), gr = gain * Math.sin((pan + 1) * Math.PI / 4);
    for (let i = 0; i < src.length; i++) { const j = (at + i) % this.n; this.L[j] += src[i] * gl; this.R[j] += src[i] * gr; }
  }
}
// ---------- Klangbausteine ----------
function env(n: number, a: number, r: number) { const e = new Float32Array(n); const A = Math.max(1, a * SR), Rr = Math.max(1, r * SR); for (let i = 0; i < n; i++) e[i] = Math.min(1, i / A) * Math.min(1, (n - i) / Rr); return e; }
/** gezupfte Saite (Karplus-Strong): Koto, Gitarre */
function pluck(f: number, dur: number, r: () => number, damp = 0.996, bright = 0.5) {
  const n = Math.floor(dur * SR), p = Math.max(2, Math.round(SR / f)), d = new Float32Array(p), out = new Float32Array(n);
  for (let i = 0; i < p; i++) d[i] = (r() * 2 - 1);
  let idx = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const cur = d[idx], nx = d[(idx + 1) % p];
    const v = damp * (bright * cur + (1 - bright) * (cur + nx) * 0.5);
    out[i] = cur; d[idx] = v * 0.5 + last * 0.5; last = v; idx = (idx + 1) % p;
  }
  const e = env(n, 0.002, 0.3); for (let i = 0; i < n; i++) out[i] *= e[i];
  return out;
}
/** Flöte (Shakuhachi/Panflöte): Sinus mit Vibrato und Atemrauschen */
function flute(f: number, dur: number, r: () => number, breath = 0.18) {
  const n = Math.floor(dur * SR), out = new Float32Array(n), e = env(n, 0.25, 0.5); let ph = 0, lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, vib = 1 + Math.sin(t * 5.2 * Math.PI * 2) * 0.006 * Math.min(1, t * 1.5);
    ph += f * vib / SR;
    lp += ((r() * 2 - 1) - lp) * 0.08;
    out[i] = (Math.sin(ph * Math.PI * 2) + Math.sin(ph * Math.PI * 4) * 0.12 + lp * breath) * e[i];
  }
  return out;
}
/** Glocke / Spieldose / Celesta: unharmonische Teiltöne, abklingend */
function bell(f: number, dur: number, decay = 2.2, parts: [number, number][] = [[1, 1], [2.76, 0.35], [5.4, 0.15], [8.93, 0.06]]) {
  const n = Math.floor(dur * SR), out = new Float32Array(n);
  for (const [m, a] of parts) for (let i = 0; i < n; i++) { const t = i / SR; out[i] += Math.sin(t * f * m * Math.PI * 2) * a * Math.exp(-t * decay * m * 0.7); }
  for (let i = 0; i < Math.min(n, 60); i++) out[i] *= i / 60;
  return out;
}
/** weiche Fläche (Akkord) */
function pad(freqs: number[], dur: number, bright = 0.3) {
  const n = Math.floor(dur * SR), out = new Float32Array(n), e = env(n, dur * 0.35, dur * 0.4);
  for (const f of freqs) for (let i = 0; i < n; i++) { const t = i / SR; out[i] += (Math.sin(t * f * Math.PI * 2) + Math.sin(t * f * 2.003 * Math.PI * 2) * bright * 0.4) * e[i] / freqs.length; }
  return out;
}
/** gefärbtes Rauschen mit Hüllkurve: lp = Tiefpass-Faktor 0..1, hp = Hochpass */
function noise(n: number, r: () => number, lpK: number, hpK = 0) {
  const out = new Float32Array(n); let lp = 0, hp = 0;
  for (let i = 0; i < n; i++) { lp += ((r() * 2 - 1) - lp) * lpK; hp += (lp - hp) * hpK; out[i] = lp - hp; }
  return out;
}
/** Vogelzwitschern: kurze, schnelle Tonhöhenbögen */
function bird(r: () => number, kind = 0) {
  const notes = 2 + Math.floor(r() * 4), base = 2600 + r() * 1800, out: number[] = [];
  for (let k = 0; k < notes; k++) {
    const len = Math.floor((0.05 + r() * 0.08) * SR), f0 = base * (0.9 + r() * 0.3), f1 = f0 * (kind ? 0.7 : 1.3 + r() * 0.3); let ph = 0;
    for (let i = 0; i < len; i++) { const t = i / len; ph += (f0 + (f1 - f0) * Math.sin(t * Math.PI * 0.5)) / SR; out.push(Math.sin(ph * Math.PI * 2) * Math.sin(t * Math.PI)); }
    for (let i = 0; i < Math.floor((0.03 + r() * 0.06) * SR); i++) out.push(0);
  }
  return Float32Array.from(out);
}
/** Möwe: "kjaa" (fallende Tonhöhe, rau) */
function gull(r: () => number) {
  const out: number[] = [];
  for (let c = 0; c < 2 + Math.floor(r() * 2); c++) {
    const len = Math.floor((0.25 + r() * 0.15) * SR); let ph = 0;
    for (let i = 0; i < len; i++) { const t = i / len, f = 1500 - t * 700 + Math.sin(i * 0.02) * 40; ph += f / SR; const s = Math.sin(ph * Math.PI * 2), s2 = Math.sin(ph * Math.PI * 6) * 0.3; out.push((s + s2) * Math.sin(Math.PI * Math.min(1, t * 3)) * (1 - t * 0.6)); }
    for (let i = 0; i < 0.12 * SR; i++) out.push(0);
  }
  return Float32Array.from(out);
}
/** einfacher Hall (Schroeder) für Raum */
function reverb(b: Buf, mix: number) {
  const combs = [1557, 1617, 1491, 1422].map((d) => Math.floor(d * SR / 44100));
  for (const ch of [b.L, b.R]) {
    const wet = new Float32Array(b.n);
    for (const d of combs) { const buf = new Float32Array(d); let k = 0; for (let pass = 0; pass < 2; pass++) for (let i = 0; i < b.n; i++) { const y = buf[k]; buf[k] = ch[i] + y * 0.82; k = (k + 1) % d; if (pass) wet[i] += y * 0.25; } }
    for (let i = 0; i < b.n; i++) ch[i] = ch[i] * (1 - mix) + wet[i] * mix;
  }
}
function normalize(b: Buf, peak: number) { let m = 1e-6; for (let i = 0; i < b.n; i++) m = Math.max(m, Math.abs(b.L[i]), Math.abs(b.R[i])); const k = peak / m; for (let i = 0; i < b.n; i++) { b.L[i] *= k; b.R[i] *= k; } }

// ---------- Atmosphären ----------
export function renderAmbience(kind: AmbKind): { L: Float32Array; R: Float32Array } {
  const N = LOOP_S * SR, b = new Buf(N), r = rng(kind.length * 977 + kind.charCodeAt(0) * 13);
  const at = (s: number) => Math.floor(s * SR);
  const windBed = (vol: number, lpK: number, slow: number) => {
    const w = noise(N, r, lpK, 0.004);
    for (let i = 0; i < N; i++) { const t = i / N; w[i] *= 0.6 + 0.4 * Math.sin(t * Math.PI * 2 * slow) * Math.sin(t * Math.PI * 2 * (slow + 1) + 1); }
    b.add(w, 0, vol, -0.2); b.add(w.slice().reverse(), 0, vol * 0.8, 0.2);
  };
  if (kind === 'grove5' || kind === 'grove6' || kind === 'grove7' || kind === 'grove8') {
    const sc = [62, 63, 67, 69, 70, 74, 75, 79, 81, 82, 86];
    const clack = () => { const o = new Float32Array(0.25 * SR | 0); for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] = (Math.sin(t * 2 * Math.PI * 900) * 0.6 + Math.sin(t * 2 * Math.PI * 1430) * 0.4) * Math.exp(-t * 40); } return o; };
    const gong = () => { const o = new Float32Array(8 * SR); for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] = (Math.sin(t * 2 * Math.PI * 73) + Math.sin(t * 2 * Math.PI * 146.7) * 0.5 + Math.sin(t * 2 * Math.PI * 221) * 0.3 + Math.sin(t * 2 * Math.PI * 312) * 0.15) * Math.exp(-t * 0.45) * (1 + 0.15 * Math.sin(t * 2 * Math.PI * 1.3)) * Math.min(1, i / 400); } return o; };
    const stream = (vol: number) => { const w = noise(N, r, 0.35, 0.08); for (let i = 0; i < N; i++) w[i] *= 0.7 + 0.3 * Math.sin(i / SR * 3.1) * Math.sin(i / SR * 1.7); b.add(w, 0, vol, -0.3); };
    if (kind === 'grove5') {
      // Garten am Wasser: langsame Koto-Töne, Bachplätschern, Bambus-Wasserspiel klackt, Vögel
      stream(0.05);
      const pat = [0, 2, 4, -1, 3, -1, 2, -1, 5, 4, -1, 2, 1, -1, -1, -1];
      for (let i = 0, t = 0; t < LOOP_S - 2; i++, t += 0.9) { const st = pat[i % 16]; if (st >= 0) b.add(pluck(midi(sc[st]), 3, r, 0.998, 0.3), at(t), 0.28, (st - 3) * 0.12); }
      for (const t of [7, 23]) b.add(clack(), at(t), 0.12, 0.5);
      for (let t = 2; t < LOOP_S - 1; t += 3 + r() * 4) b.add(bird(r), at(t), 0.03, r() - 0.5);
    } else if (kind === 'grove6') {
      // Tempel: Shakuhachi solo mit Atem, tiefe Tempelglocke, leiser Wind
      windBed(0.04, 0.02, 2);
      b.add(gong(), at(0.2), 0.22, 0); b.add(gong(), at(16), 0.18, 0);
      for (const [t, st, d] of [[2, 5, 4.5], [7.5, 4, 3], [11, 6, 4.5], [18, 5, 3.5], [22.5, 3, 4], [27, 4, 4]] as const) b.add(flute(midi(sc[st]), d, r, 0.5), at(t), 0.22, 0.15);
    } else if (kind === 'grove7') {
      // Fest-Stimmung (leise): hohe Shinobue-Flöte, Koto-Begleitung, Taiko und Holzklappern im Takt
      const beat = 0.42;
      const mel = [7, 8, 7, 5, 4, -1, 5, 7, 8, 9, 8, 7, 5, -1, 4, -1];
      for (let i = 0, t = 0; t < LOOP_S - 1.5; i++, t += beat) {
        const m = mel[i % 16]; if (m >= 0) b.add(flute(midi(sc[m] + 12), beat * 1.6, r, 0.25), at(t), 0.1, 0.25);
        if (i % 2 === 0) b.add(pluck(midi(sc[(i / 2) % 4 === 0 ? 0 : 2] - 12), 1.2, r, 0.99, 0.6), at(t), 0.16, -0.25);
      }
      const taiko: number[] = []; for (let i = 0; i < 0.5 * SR; i++) { const t = i / SR; taiko.push(Math.sin(t * Math.PI * 2 * (85 - t * 50)) * Math.exp(-t * 9)); }
      const tk = Float32Array.from(taiko);
      for (let t = 0; t < LOOP_S - 0.5; t += beat * 4) { b.add(tk, at(t), 0.16, 0); b.add(tk, at(t + beat * 2.5), 0.08, 0); b.add(clack(), at(t + beat * 1), 0.04, 0.4); b.add(clack(), at(t + beat * 3), 0.04, -0.4); }
    } else {
      // Zen-Garten: sehr ruhig, Windspiel, vereinzelte Koto-Flageoletts, Bach ganz leise
      stream(0.03); windBed(0.025, 0.02, 2);
      for (let t = 1, i = 0; t < LOOP_S - 2; t += 2.4 + r() * 1.6, i++) b.add(bell(midi(sc[4 + (i * 3) % 6] + 12), 3, 1.0, [[1, 1], [2, 0.25], [3, 0.08]]), at(t), 0.07, Math.sin(i) * 0.5);
      for (let t = 0.5; t < LOOP_S - 1; t += 1.2 + r() * 2.5) b.add(bell(midi(sc[8 + Math.floor(r() * 3)] + 12), 2, 1.6, [[1, 1], [2.4, 0.4], [4.1, 0.15]]), at(t), 0.035, 0.6);
      b.add(gong(), at(12), 0.07, 0);
    }
    reverb(b, 0.45);
  } else if (kind === 'grove3' || kind === 'grove4') {
    // Japanischer: Shamisen-artige Zupfer (hart angeschlagen), Shakuhachi im Vordergrund, Windspiel (Fūrin), leise Taiko
    const sc = kind === 'grove3' ? [64, 65, 69, 71, 72, 76, 77, 81, 83] : [62, 63, 67, 69, 70, 74, 75, 79, 81];
    windBed(0.03, 0.02, 2);
    const beat = kind === 'grove3' ? 0.5 : 0.6;
    const pat = kind === 'grove3' ? [4, -1, 3, 2, -1, 1, 2, -1, 4, 5, 4, -1, 2, -1, -1, -1] : [0, 2, -1, 3, 4, -1, 3, -1, 2, -1, 0, 1, -1, 0, -1, -1];
    for (let t = 0, i = 0; t < LOOP_S - 1.5; t += beat, i++) { const st = pat[i % pat.length]; if (st >= 0) b.add(pluck(midi(sc[st]), 1.4, r, 0.99, 0.85), at(t), 0.26, -0.25); }
    // Shakuhachi: lange, atmende Töne mit Tonhöhen-Biegung am Anfang
    const phr = kind === 'grove3' ? [[1, 6, 3.5], [5.5, 5, 2.5], [9, 7, 4], [17, 6, 3], [21, 4, 4.5], [27, 5, 3.5]] : [[2, 5, 4], [7, 6, 3], [12, 4, 4.5], [18, 7, 3], [23, 5, 5]];
    for (const [t, st, d] of phr) { const f = flute(midi(sc[st]), d, r, 0.45); b.add(f, at(t), 0.2, 0.25); }
    // Windspiel: hohe, klare Glöckchen, zufällig
    for (let t = 0.5; t < LOOP_S - 1; t += 1.5 + r() * 3) b.add(bell(midi(sc[6 + Math.floor(r() * 3)] + 12), 2.5, 1.5, [[1, 1], [2.4, 0.4], [4.1, 0.15]]), at(t), 0.05, 0.6);
    // leise Taiko: tiefer Schlag alle 4 Takte
    const taiko: number[] = []; for (let i = 0; i < 0.7 * SR; i++) { const t = i / SR; taiko.push(Math.sin(t * Math.PI * 2 * (70 - t * 40)) * Math.exp(-t * 7)); }
    for (let t = 0; t < LOOP_S - 1; t += beat * 8) { b.add(Float32Array.from(taiko), at(t), 0.18, 0); b.add(Float32Array.from(taiko), at(t + beat * 6), 0.1, 0); }
    reverb(b, 0.4);
  } else if (kind === 'grove' || kind === 'grove2') {
    // Japanisch: Koto (pentatonisch, In-Skala) + Shakuhachi-Flöte, leiser Wind, ab und zu ein Wasserspiel-Klack
    const scale = kind === 'grove' ? [62, 63, 67, 69, 70, 74, 75, 79] : [64, 65, 69, 71, 72, 76, 77, 81];
    windBed(0.05, 0.02, 2);
    const bpm = kind === 'grove' ? 66 : 58, beat = 60 / bpm;
    const phrase = kind === 'grove' ? [0, 2, 3, -1, 4, 3, 2, -1, 0, 1, 2, -1, 3, -1, -1, -1] : [5, 4, 2, -1, 3, -1, 2, 0, -1, 1, 2, -1, 4, -1, -1, -1];
    for (let rep = 0; rep * phrase.length * beat < LOOP_S - 1; rep++) phrase.forEach((st, i) => {
      if (st < 0) return; const t = (rep * phrase.length + i) * beat;
      if (t > LOOP_S - 2) return;
      b.add(pluck(midi(scale[st] - 12 * (rep % 2 && i % 4 === 0 ? 1 : 0)), 2.5, r, 0.997, 0.35), at(t), 0.32, (st - 3) * 0.15);
    });
    // Bass-Zupfer
    for (let t = 0; t < LOOP_S - 2; t += beat * 8) b.add(pluck(midi(scale[0] - 24), 3.5, r, 0.998, 0.2), at(t), 0.28, 0);
    // Flöte: zwei lange Phrasen
    const fl = kind === 'grove' ? [[4, 3, 2.5], [8, 5, 3], [17, 4, 2.5], [21, 2, 4]] : [[3, 6, 3], [9, 4, 2.5], [18, 5, 3.5], [24, 3, 3]];
    for (const [t, st, d] of fl) b.add(flute(midi(scale[st] + 12), d, r, 0.25), at(t), 0.12, 0.3);
    reverb(b, 0.35);
  } else if (kind === 'beach') {
    // Meeresrauschen: Wellen schwellen an und ab, dazu ganz selten Möwen
    const waves = noise(N, r, 0.06, 0.002);
    const per = [7.2, 9.1, 8.0, 7.6];
    let t0 = 0; const ampl = new Float32Array(N);
    for (let k = 0; t0 < LOOP_S; k++) { const p = per[k % per.length]; for (let i = at(t0); i < Math.min(N, at(t0 + p)); i++) { const u = (i / SR - t0) / p; ampl[i] = Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.6)), 2) * 0.85 + 0.15; } t0 += p; }
    for (let i = 0; i < N; i++) waves[i] *= ampl[i];
    b.add(waves, 0, 0.32, -0.3); b.add(waves.slice().reverse(), at(3), 0.26, 0.3);
    const foam = noise(N, r, 0.4, 0.15); for (let i = 0; i < N; i++) foam[i] *= ampl[i] * ampl[i] * 0.4;
    b.add(foam, 0, 0.12, 0);
    for (const [t, p] of [[3, -0.6], [9.5, 0.4], [16, -0.2], [22.5, 0.7], [28, -0.5]]) b.add(gull(r), at(t), 0.05 + r() * 0.03, p);
    reverb(b, 0.2);
  } else if (kind === 'forest') {
    // Wald: Blätterrauschen im Wind, Vögel in verschiedenen Entfernungen, ein Specht
    // leises Blätterrauschen, dafür viele Vögel (nah und fern)
    for (let t = 0.3; t < LOOP_S - 1; t += 0.5 + r() * 1.2) b.add(bird(r, r() < 0.3 ? 1 : 0), at(t), 0.06 + r() * 0.1, r() * 1.8 - 0.9);
    // Kuckuck in der Ferne
    for (const t of [9, 25]) for (const [dt, m] of [[0, 76], [0.45, 72]]) b.add(flute(midi(m), 0.35, r, 0.05), at(t + dt), 0.05, -0.5);
    const knock: number[] = []; for (let k = 0; k < 8; k++) { for (let i = 0; i < 300; i++) knock.push(Math.sin(i * 0.5) * Math.exp(-i / 60)); for (let i = 0; i < 1500; i++) knock.push(0); }
    b.add(Float32Array.from(knock), at(14), 0.05, 0.6);
    reverb(b, 0.25);
  } else if (kind === 'snow3' || kind === 'snow4') {
    // weihnachtlich und fröhlich: Dur, Schlittenglöckchen im Takt, Glockenspiel-Melodie, Pizzicato-Bass, Kaminknistern
    windBed(0.025, 0.03, 2);
    const waltz = kind === 'snow3', beat = waltz ? 0.42 : 0.5;
    const prog = waltz ? [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]] : [[67, 71, 74], [60, 64, 67], [62, 66, 69], [67, 71, 74]];
    const mel = waltz ? [76, 76, 76, 76, 76, 76, 76, 79, 72, 74, 76, -1, 77, 77, 77, 77, 77, 76, 76, 76, 79, 79, 77, 74, 72, -1] : [79, 81, 79, 77, 76, 77, 79, -1, 74, 76, 77, -1, 76, 77, 79, -1, 79, 81, 79, 77, 76, 77, 79, -1, 74, -1, 79, -1, 76, 72, -1, -1];
    const barLen = beat * (waltz ? 3 : 4);
    for (let k = 0; k * barLen < LOOP_S - 0.5; k++) {
      const ch = prog[k % 4];
      b.add(pad(ch.map((m) => midi(m - 12)), barLen + 1.5, 0.15), at(k * barLen), 0.16, 0);
    }
    for (let i = 0, t = 0; t < LOOP_S - 1; i++, t += beat) { const m = mel[i % mel.length]; if (m > 0 && i % 2 === 0) { const bl = bell(midi(m), 2.5, 2.2, [[1, 1], [2, 0.08]]); for (let j = 0; j < 900; j++) bl[j] *= j / 900; b.add(bl, at(t), 0.05, Math.sin(i) * 0.3); } }
    // Schlittenglöckchen auf jedem Schlag (leise)
    for (let t = 0; t < LOOP_S - 0.3; t += beat) { const n = noise(1800, r, 0.9, 0.6); const jg = new Float32Array(1800); for (let i = 0; i < 1800; i++) jg[i] = (n[i] * 0.5 + Math.sin(i * 1.1) * 0.3 + Math.sin(i * 1.57) * 0.3) * Math.exp(-i / 500); b.add(jg, at(t), 0.003, 0.4); }
    // Kaminknistern
    for (let t = 0; t < LOOP_S; t += 0.05 + r() * 0.25) { const c = noise(120, r, 0.9, 0.5); for (let i = 0; i < 120; i++) c[i] *= Math.exp(-i / 25); b.add(c, at(t), 0.03 * r(), -0.5); }
    reverb(b, 0.3);
  } else if (kind === 'snow' || kind === 'snow2') {
    // Winter: Spieldose/Celesta, weiche Streicherfläche, kalter Wind, ganz leise Schlittenglöckchen
    windBed(0.07, 0.03, 2);
    const prog = kind === 'snow' ? [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]] : [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
    const mel = kind === 'snow' ? [76, 74, 72, 71, 72, 74, 76, 79, 77, 76, 74, 72, 71, 69, 71, 72] : [72, 76, 79, 76, 74, 77, 81, 77, 72, 76, 79, 84, 79, 77, 76, 74];
    const bar = LOOP_S / 8;
    for (let k = 0; k < 8; k++) b.add(pad(prog[k % 4].map(midi), bar + 1.5, 0.2), at(k * bar), 0.12, 0);
    mel.forEach((m, i) => b.add(bell(midi(m), 3, 2.0), at(i * (LOOP_S / 16) + 0.1), 0.14, Math.sin(i) * 0.4));
    for (let k = 0; k < 8; k++) b.add(bell(midi(prog[k % 4][0] - 12), 3.5, 1.2, [[1, 1], [2, 0.3], [3, 0.1]]), at(k * bar), 0.1, 0);
    const bells: number[] = []; for (let k = 0; k < 10; k++) { for (let i = 0; i < 900; i++) bells.push((Math.sin(i * 0.9) + Math.sin(i * 1.37)) * Math.exp(-i / 250) * (r() * 0.4 + 0.6)); for (let i = 0; i < 1400; i++) bells.push(0); }
    b.add(Float32Array.from(bells), at(kind === 'snow' ? 11 : 23), 0.025, 0.4);
    reverb(b, 0.4);
  } else if (kind === 'desert3' || kind === 'desert4') {
    // desert3: Wild-West (Gitarre gezupft im Wechselbass, Mundharmonika-artige Töne, Hufgetrappel fern)
    // desert4: Oase (Oud-artige Zupfer, Handtrommel, Wind, sehr ruhig)
    windBed(0.1, 0.05, 2);
    if (kind === 'desert3') {
      const prog = [[52, 56, 59], [57, 61, 64], [59, 63, 66], [52, 56, 59]], beat = 0.45;
      for (let k = 0; k * beat * 8 < LOOP_S - 1; k++) { const ch = prog[k % 4]; for (let j = 0; j < 8; j++) { const m = j % 2 === 0 ? ch[0] - 12 + (j % 4 === 2 ? 7 : 0) : ch[1 + (j % 3 === 0 ? 1 : 0)]; b.add(pluck(midi(m), 1.6, r, 0.993, 0.5), at((k * 8 + j) * beat), j % 2 ? 0.12 : 0.2, -0.2); } }
      for (const [t, m, d] of [[3.6, 71, 1.4], [5.4, 68, 1], [7.2, 66, 2.5], [18, 71, 1.4], [19.8, 73, 1], [21.6, 71, 2.8]] as const) { const f = flute(midi(m), d, r, 0.35); for (let i = 0; i < f.length; i++) f[i] = Math.tanh(f[i] * 2.2) * 0.6; b.add(f, at(t), 0.1, 0.3); }
      const hoof: number[] = []; for (let k = 0; k < 24; k++) { for (const gap of [0.08, 0.1, 0.2]) { for (let i = 0; i < 400; i++) hoof.push(Math.sin(i * 0.12) * Math.exp(-i / 80)); for (let i = 0; i < gap * SR; i++) hoof.push(0); } }
      b.add(Float32Array.from(hoof), at(10), 0.02, 0.7);
    } else {
      const sc = [50, 51, 54, 55, 57, 58, 61, 62], beat = 0.55;
      const pat = [0, 1, 2, 1, 0, -1, 3, 2, 4, 3, 2, 1, 0, -1, -1, -1];
      for (let t = 0, i = 0; t < LOOP_S - 1.5; t += beat, i++) { const st = pat[i % pat.length]; if (st >= 0) { b.add(pluck(midi(sc[st]), 1.8, r, 0.994, 0.7), at(t), 0.2, -0.2); if (i % 4 === 0) b.add(pluck(midi(sc[st] + 12), 1.2, r, 0.99, 0.7), at(t + 0.06), 0.07, -0.1); } }
      const drum = (f: number, len: number) => { const o = new Float32Array(len * SR | 0); for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] = Math.sin(t * Math.PI * 2 * f * (1 - t)) * Math.exp(-t * 12); } return o; };
      for (let t = 0; t < LOOP_S - 0.5; t += beat * 4) { b.add(drum(110, 0.4), at(t), 0.15, 0); b.add(drum(220, 0.2), at(t + beat * 1.5), 0.08, 0.2); b.add(drum(220, 0.2), at(t + beat * 3), 0.08, 0.2); }
      b.add(flute(midi(62), 5, r, 0.4), at(12), 0.08, 0.3);
    }
    reverb(b, 0.3);
  } else {
    // Wüste: heißer Wind, tiefer Bordun, langsame Gitarre (phrygisch), Röhrenflöte, ganz leise Rassel
    windBed(0.16, 0.05, 2);
    const root = kind === 'desert' ? 50 : 52, sc = [0, 1, 4, 5, 7, 8, 10, 12].map((x) => x + root);
    const dr = new Float32Array(N); for (let i = 0; i < N; i++) { const t = i / SR; dr[i] = (Math.sin(t * midi(root - 12) * Math.PI * 2) + Math.sin(t * midi(root - 5) * Math.PI * 2) * 0.5) * (0.7 + 0.3 * Math.sin(t * 0.4)); }
    b.add(dr, 0, 0.05, 0);
    const pat = kind === 'desert' ? [0, 2, 1, -1, 0, -1, 4, 3, 2, -1, 1, 0, -1, -1, -1, -1] : [4, 5, 4, 2, -1, 1, 2, -1, 4, 6, 5, 4, -1, 2, -1, -1];
    const beat = LOOP_S / 32;
    for (let rep = 0; rep < 2; rep++) pat.forEach((st, i) => { if (st >= 0) b.add(pluck(midi(sc[st]), 2.2, r, 0.995, 0.45), at((rep * 16 + i) * beat), 0.22, -0.2); });
    for (const [t, st, d] of (kind === 'desert' ? [[6, 7, 3], [20, 5, 3.5]] : [[9, 6, 3], [24, 4, 3]])) b.add(flute(midi(sc[st]), d, r, 0.3), at(t), 0.08, 0.3);
    const sh: number[] = []; for (let k = 0; k < 16; k++) { const nn = noise(600, r, 0.7, 0.4); for (let i = 0; i < 600; i++) sh.push(nn[i] * Math.exp(-i / 150)); for (let i = 0; i < Math.floor(beat * SR * 2) - 600; i++) sh.push(0); }
    b.add(Float32Array.from(sh), 0, 0.03, 0.5);
    reverb(b, 0.3);
  }
  normalize(b, 0.8);
  return { L: b.L, R: b.R };
}

/** Lautstärke im Spiel je Atmosphäre (alles leise) */
export const AMB_GAIN: Record<string, number> = { grove: 0.16, beach: 0.18, forest: 0.18, snow: 0.15, desert: 0.15 };

/** Geräusch-Schleifen für Objekte (mono, nahtlos) */
export type SpotKind = 'stream' | 'falls' | 'fountain' | 'fire' | 'surf';
export function renderSpot(kind: SpotKind): Float32Array {
  const len = 6 * SR, r = rng(kind.length * 31 + 7), n = len + SR;
  let o: Float32Array;
  if (kind === 'stream') {
    // Bach: gurgelndes, mittelhohes Rauschen mit kleinen Blubbern
    o = noise(n, r, 0.25, 0.05);
    for (let i = 0; i < n; i++) o[i] *= 0.7 + 0.3 * Math.sin(i / SR * 2.3) * Math.sin(i / SR * 3.7);
    for (let t = 0; t < n / SR - 0.1; t += 0.05 + r() * 0.15) { const f = 400 + r() * 900, L = 0.04 * SR | 0, s0 = Math.floor(t * SR); for (let i = 0; i < L && s0 + i < n; i++) o[s0 + i] += Math.sin(i / SR * Math.PI * 2 * f * (1 + i / L)) * Math.sin(Math.PI * i / L) * 0.25; }
  } else if (kind === 'falls') {
    // Wasserfall: kräftiges, breites Rauschen
    const lo = noise(n, r, 0.12, 0.002), hi = noise(n, r, 0.6, 0.2);
    o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = lo[i] * 1.2 + hi[i] * 0.5;
  } else if (kind === 'fountain') {
    // Brunnen: helles Plätschern
    const hi = noise(n, r, 0.7, 0.3); o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = hi[i] * (0.6 + 0.4 * Math.abs(Math.sin(i / SR * 9 + Math.sin(i / SR * 2))));
  } else if (kind === 'surf') {
    // fernes Meeresrauschen: tief, langsam an- und abschwellend (stört die Musik nicht)
    o = noise(n, r, 0.03, 0.001);
    for (let i = 0; i < n; i++) { const t = i / SR; o[i] *= 0.55 + 0.45 * Math.pow(Math.sin(t * Math.PI / 3), 2); }
  } else {
    // Lagerfeuer: Knistern und leises Rauschen
    o = noise(n, r, 0.05, 0.01); for (let i = 0; i < n; i++) o[i] *= 0.4;
    for (let t = 0; t < n / SR; t += 0.02 + r() * 0.2) { const c = noise(150, r, 0.9, 0.5), s0 = Math.floor(t * SR), a = 0.4 + r() * 0.9; for (let i = 0; i < 150 && s0 + i < n; i++) o[s0 + i] += c[i] * Math.exp(-i / 30) * a; }
  }
  // nahtlos: Ende in den Anfang überblenden
  const out = o.slice(0, len), X = SR;
  for (let i = 0; i < X; i++) { const k = i / X; out[i] = out[i] * k + o[len + i] * (1 - k); }
  let mx = 1e-6; for (let i = 0; i < len; i++) mx = Math.max(mx, Math.abs(out[i]));
  for (let i = 0; i < len; i++) out[i] *= 0.8 / mx;
  return out;
}
/** einzelne Klänge: Tempelglocke, Bambus-Klack */
export function renderOneShot(kind: 'gong' | 'clack'): Float32Array {
  if (kind === 'gong') { const o = new Float32Array(8 * SR); for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] = (Math.sin(t * 2 * Math.PI * 73) + Math.sin(t * 2 * Math.PI * 146.7) * 0.5 + Math.sin(t * 2 * Math.PI * 221) * 0.3 + Math.sin(t * 2 * Math.PI * 312) * 0.15) * Math.exp(-t * 0.45) * Math.min(1, i / 400) * 0.5; } return o; }
  const o = new Float32Array(0.3 * SR); for (let i = 0; i < o.length; i++) { const t = i / SR; o[i] = (Math.sin(t * 2 * Math.PI * 900) * 0.6 + Math.sin(t * 2 * Math.PI * 1430) * 0.4) * Math.exp(-t * 35) * 0.8; } return o;
}
