/**
 * Biom-Atmosphären: werden einmal als Schleife (Samples) berechnet und dann im Spiel geloopt.
 * Nur Instrumente und Naturgeräusche, kein Gesang. Alles bewusst leise und dezent.
 */
export type AmbKind = 'grove' | 'grove2' | 'beach' | 'forest' | 'snow' | 'snow2' | 'desert' | 'desert2';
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
  if (kind === 'grove' || kind === 'grove2') {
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
    b.add(waves, 0, 0.5, -0.3); b.add(waves.slice().reverse(), at(3), 0.4, 0.3);
    const foam = noise(N, r, 0.4, 0.15); for (let i = 0; i < N; i++) foam[i] *= ampl[i] * ampl[i] * 0.4;
    b.add(foam, 0, 0.25, 0);
    for (const t of [5.5, 19]) b.add(gull(r), at(t), 0.06, t < 10 ? -0.6 : 0.5);
    reverb(b, 0.2);
  } else if (kind === 'forest') {
    // Wald: Blätterrauschen im Wind, Vögel in verschiedenen Entfernungen, ein Specht
    windBed(0.22, 0.12, 3);
    const leaves = noise(N, r, 0.5, 0.25); for (let i = 0; i < N; i++) leaves[i] *= 0.4 + 0.6 * Math.pow(Math.sin(i / N * Math.PI * 6 + 2), 2);
    b.add(leaves, 0, 0.06, 0);
    for (let t = 0.8; t < LOOP_S - 1; t += 1.6 + r() * 2.8) b.add(bird(r, r() < 0.3 ? 1 : 0), at(t), 0.05 + r() * 0.06, r() * 1.6 - 0.8);
    const knock: number[] = []; for (let k = 0; k < 8; k++) { for (let i = 0; i < 300; i++) knock.push(Math.sin(i * 0.5) * Math.exp(-i / 60)); for (let i = 0; i < 1500; i++) knock.push(0); }
    b.add(Float32Array.from(knock), at(14), 0.05, 0.6);
    reverb(b, 0.25);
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
