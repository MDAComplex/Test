/**
 * Soundeffekte als berechnete Samples (keine Dateien), moderner Stil:
 * gefiltertes Rauschen (Wischen, Rascheln), weiche Körper, kurzer Hall. Varianten A/B/C zum Auswählen.
 */
export const FX_SR = 44100;
export type FxKind = 'kill' | 'shield' | 'medkit' | 'weapon' | 'hit' | 'mateDown' | 'victory';
export type FxVar = 'A' | 'B' | 'C' | 'D';

const TAU = Math.PI * 2;
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const buf = (sec: number) => new Float32Array(Math.ceil(sec * FX_SR));
const S = (t: number) => Math.floor(t * FX_SR);

/** Rauschen durch Bandpass mit zeitlich veränderlicher Frequenz (Wischen, Swoosh), env(t 0..1) */
function swoosh(o: Float32Array, at: number, dur: number, vol: number, f0: number, f1: number, q: number, r: () => number, env: (t: number) => number = (t) => Math.sin(Math.PI * t)) {
  const s0 = S(at), n = S(dur); let y1 = 0, y2 = 0, x1 = 0, x2 = 0;
  for (let i = 0; i < n && s0 + i < o.length; i++) {
    const t = i / n, f = f0 * Math.pow(f1 / f0, t), w = TAU * f / FX_SR, al = Math.sin(w) / (2 * q), a0 = 1 + al;
    const b0 = al / a0, b2 = -al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0;
    const x = r() * 2 - 1, y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    o[s0 + i] += y * vol * env(t);
  }
}
/** weicher Ton (Sinus + leichter Oberton), Tonhöhe gleitet, sanfte Hüllkurve */
function soft(o: Float32Array, at: number, f0: number, f1: number, dur: number, vol: number, att = 0.01, harm = 0.15) {
  const s0 = S(at), n = S(dur); let ph = 0;
  for (let i = 0; i < n && s0 + i < o.length; i++) { const t = i / n; ph += f0 * Math.pow(f1 / f0, t) / FX_SR; const e = Math.min(1, i / (att * FX_SR)) * Math.pow(1 - t, 2); o[s0 + i] += (Math.sin(ph * TAU) + Math.sin(ph * TAU * 2) * harm) * e * vol; }
}
/** tiefer Körper/Schlag (Kick-artig) */
function thump(o: Float32Array, at: number, f: number, dur: number, vol: number) {
  const s0 = S(at), n = S(dur); let ph = 0;
  for (let i = 0; i < n && s0 + i < o.length; i++) { const t = i / FX_SR; ph += f * (1 + 2.5 * Math.exp(-t * 40)) / FX_SR; o[s0 + i] += Math.sin(ph * TAU) * Math.exp(-t * (6 / dur)) * vol; }
}
/** kurzer Klick (Metall/Plastik): gefiltertes Rauschen sehr kurz + Resonanz */
function click(o: Float32Array, at: number, vol: number, res: number, r: () => number, len = 0.012) {
  swoosh(o, at, len, vol, res, res * 0.8, 3, r, (t) => Math.exp(-t * 6));
  const s0 = S(at); for (let i = 0; i < S(0.05) && s0 + i < o.length; i++) { const t = i / FX_SR; o[s0 + i] += Math.sin(t * res * 0.6 * TAU) * Math.exp(-t * 90) * vol * 0.4; }
}
/** glänzendes Schimmern (viele leise hohe Sinus mit zufälliger Phase) */
function shimmer(o: Float32Array, at: number, dur: number, vol: number, base: number, r: () => number, rise = 1) {
  const parts = Array.from({ length: 7 }, () => ({ f: base * (1 + r() * 1.5), ph: r() * TAU, d: 0.3 + r() * 0.7 }));
  const s0 = S(at), n = S(dur);
  for (let i = 0; i < n && s0 + i < o.length; i++) { const t = i / n; let v = 0; for (const p of parts) v += Math.sin(i / FX_SR * p.f * (1 + t * 0.15 * rise) * TAU + p.ph) * Math.sin(Math.PI * Math.min(1, t / p.d)); o[s0 + i] += v / parts.length * vol * Math.sin(Math.PI * t); }
}
/** weiche Fläche (gefilterter Sägezahn-Akkord) */
function pad(o: Float32Array, at: number, freqs: number[], dur: number, vol: number, bright: number) {
  const s0 = S(at), n = S(dur); const ph = freqs.map(() => 0); let lp = 0;
  for (let i = 0; i < n && s0 + i < o.length; i++) {
    const t = i / n; let v = 0;
    freqs.forEach((f, k) => { ph[k] += f * (1 + Math.sin(i / FX_SR * 5 + k) * 0.002) / FX_SR; v += (2 * (ph[k] % 1) - 1); });
    lp += (v / freqs.length - lp) * bright * (0.3 + 0.7 * Math.min(1, t * 3));
    o[s0 + i] += lp * vol * Math.min(1, t * 6) * Math.pow(1 - t, 1.5);
  }
}
function reverb(o: Float32Array, mix: number, size = 1) {
  const wet = new Float32Array(o.length);
  for (const d0 of [1116, 1188, 1277, 1356]) { const d = Math.floor(d0 * size), b = new Float32Array(d); let k = 0; for (let i = 0; i < o.length; i++) { const y = b[k]; b[k] = o[i] + y * 0.78; k = (k + 1) % d; wet[i] += y * 0.25; } }
  for (let i = 0; i < o.length; i++) o[i] = o[i] * (1 - mix) + wet[i] * mix;
}
function norm(o: Float32Array, peak = 0.85) { let m = 1e-6; for (const v of o) m = Math.max(m, Math.abs(v)); for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * peak / m * 1.1) / Math.tanh(1.1); return o; }

/** Klett-Ratsch: viele winzige Knackser dicht hintereinander */
function velcro(o: Float32Array, at: number, dur: number, vol: number, r: () => number, bright = 3000) {
  for (let t = 0; t < dur; t += 0.002 + r() * 0.004) swoosh(o, at + t, 0.004, vol * (0.5 + r() * 0.5) * Math.sin(Math.PI * t / dur), bright * (0.8 + r() * 0.6), bright, 2, r, (u) => 1 - u);
}
/** Stoffrascheln: körniges, tiefes Rauschen */
function rustle(o: Float32Array, at: number, dur: number, vol: number, r: () => number) {
  for (let t = 0; t < dur; t += 0.008 + r() * 0.02) swoosh(o, at + t, 0.03 + r() * 0.03, vol * (0.4 + r() * 0.6) * Math.sin(Math.PI * t / dur), 500 + r() * 900, 400 + r() * 700, 0.9, r);
}
/** Metall-Klang (Waffe): unharmonische Teiltöne, schnell abklingend */
function clank(o: Float32Array, at: number, vol: number, base: number, r: () => number, decay = 30) {
  const parts = [[1, 1], [2.32, 0.6], [3.71, 0.4], [5.13, 0.25], [6.8, 0.15]].map(([m, a]) => [m * (0.98 + r() * 0.04), a]);
  const s0 = S(at); for (let i = 0; i < S(0.2) && s0 + i < o.length; i++) { const t = i / FX_SR; let v = 0; for (const [m, a] of parts) v += Math.sin(t * base * m * TAU) * a * Math.exp(-t * decay * (0.7 + m * 0.15)); o[s0 + i] += v * vol * 0.4; }
  swoosh(o, at, 0.01, vol * 0.7, base * 3, base * 2, 2, r, (u) => 1 - u);
}
/** kurzer, heller Synth-Zupfer (Karplus-Strong) */
function pluck(o: Float32Array, at: number, f: number, dur: number, vol: number, r: () => number, bright = 0.6) {
  const p = Math.max(2, Math.round(FX_SR / f)), d = new Float32Array(p); for (let i = 0; i < p; i++) d[i] = r() * 2 - 1;
  const s0 = S(at), n = S(dur); let k = 0;
  for (let i = 0; i < n && s0 + i < o.length; i++) { const cur = d[k], nx = d[(k + 1) % p]; d[k] = 0.996 * (bright * cur + (1 - bright) * (cur + nx) / 2); o[s0 + i] += cur * vol * Math.pow(1 - i / n, 1.5); k = (k + 1) % p; }
}

/** Metall-Schaben (Verschluss zurückziehen): resonantes Rauschen, Tonhöhe steigt */
function scrape(o: Float32Array, at: number, dur: number, vol: number, f0: number, f1: number, r: () => number) {
  swoosh(o, at, dur, vol, f0, f1, 5, r, (t) => Math.sin(Math.PI * Math.min(1, t * 1.3)) * (0.6 + 0.4 * Math.sin(t * 60)));
  swoosh(o, at, dur, vol * 0.5, f0 * 0.4, f1 * 0.4, 2, r);
}
/** harter Einrast-Schlag: Knack + kurzer Metallkörper + tiefer Rumms */
function slam(o: Float32Array, at: number, vol: number, r: () => number, body = 260, ring = 3200) {
  swoosh(o, at, 0.006, vol, 6000, 4000, 1, r, (t) => 1 - t);
  swoosh(o, at, 0.05, vol * 0.8, ring, ring * 0.9, 7, r, (t) => Math.exp(-t * 5));
  swoosh(o, at, 0.08, vol * 0.9, body * 2, body, 1.5, r, (t) => Math.exp(-t * 4));
  thump(o, at, body * 0.45, 0.07, vol * 0.5);
}
/** einfache Schlagzeug-Klänge für die Siegesmusik */
function kick(o: Float32Array, at: number, vol: number) { thump(o, at, 55, 0.25, vol); }
function snare(o: Float32Array, at: number, vol: number, r: () => number) { swoosh(o, at, 0.15, vol, 3000, 1800, 0.7, r, (t) => Math.exp(-t * 5)); soft(o, at, 200, 160, 0.08, vol * 0.4, 0.001, 0); }
function hat(o: Float32Array, at: number, vol: number, r: () => number) { swoosh(o, at, 0.04, vol, 9000, 8000, 1.5, r, (t) => Math.exp(-t * 6)); }

/** breite Synth-Fläche (mehrere verstimmte Sägezähne, Tiefpass), Hüllkurve pro Akkord */
function supersaw(o: Float32Array, at: number, freqs: number[], dur: number, vol: number, cutoff: number, att = 0.02, rel = 0.3) {
  const s0 = S(at), n = S(dur), det = [-0.012, -0.006, 0, 0.006, 0.012];
  const ph = freqs.flatMap(() => det.map(() => Math.random()));
  let y1 = 0, y2 = 0;
  const k = 1 - Math.exp(-TAU * cutoff / FX_SR);
  for (let i = 0; i < n && s0 + i < o.length; i++) {
    let v = 0, j = 0;
    for (const f of freqs) for (const d of det) { ph[j] += f * (1 + d) / FX_SR; v += 2 * (ph[j] % 1) - 1; j++; }
    v /= freqs.length * det.length;
    y1 += (v - y1) * k; y2 += (y1 - y2) * k;
    const t = i / FX_SR, e = Math.min(1, t / att) * Math.min(1, (dur - t) / rel);
    o[s0 + i] += y2 * vol * Math.max(0, e);
  }
}
/** Pumpen (Sidechain): leiser direkt nach jedem Kick */
function pump(o: Float32Array, from: number, to: number, beat: number, depth = 0.6) {
  for (let i = S(from); i < Math.min(o.length, S(to)); i++) { const t = (i / FX_SR - from) % beat; o[i] *= 1 - depth * Math.exp(-t * 12); }
}

export function renderFx(kind: FxKind, v: FxVar): Float32Array {
  const r = rng(kind.length * 977 + v.charCodeAt(0) * 31);
  let o: Float32Array;
  switch (kind) {
    case 'shield':
      o = buf(0.9); swoosh(o, 0, 0.45, 0.6, 300, 3500, 2, r, (t) => t * t); shimmer(o, 0.3, 0.55, 0.22, 2200, r, 2); reverb(o, 0.25);
      break;
    case 'medkit':
      // gewählt: B (zweimal Klett-Ratsch mit Rascheln)
      o = buf(0.7); velcro(o, 0, 0.18, 0.55, r, 2600); velcro(o, 0.22, 0.14, 0.45, r, 3200); rustle(o, 0.05, 0.4, 0.3, r); reverb(o, 0.08);
      break;
    case 'hit':
      // gewählt: C
      o = buf(0.12); swoosh(o, 0, 0.025, 0.9, 4000, 2500, 1, r, (t) => Math.exp(-t * 6)); thump(o, 0, 220, 0.04, 0.6);
      break;
    case 'weapon':
      // Waffe aufnehmen: Griff, Verschluss zurück, hart nach vorn
      // gewählt: A ohne Einrast-Knall (nur Griff und Kratzen)
      o = buf(0.4); rustle(o, 0, 0.12, 0.4, r); scrape(o, 0.12, 0.1, 0.6, 1800, 3200, r); reverb(o, 0.08);
      break;
    case 'kill':
      // Basis C (Bass-Schlag, fallender Swoosh, heller Ton), ohne schrilles Pfeifen
      if (v === 'A') { o = buf(0.8); thump(o, 0, 50, 0.4, 1); swoosh(o, 0, 0.3, 0.6, 5000, 300, 1, r, (t) => Math.exp(-t * 3)); pluck(o, 0.03, midi(84), 0.3, 0.35, r, 0.85); pluck(o, 0.12, midi(88), 0.35, 0.28, r, 0.75); reverb(o, 0.22, 1.2); }
      else if (v === 'B') { o = buf(0.8); thump(o, 0, 48, 0.45, 1); swoosh(o, 0, 0.3, 0.6, 4500, 300, 1, r, (t) => Math.exp(-t * 3)); [76, 79, 84].forEach((m) => pluck(o, 0.03, midi(m), 0.4, 0.22, r, 0.7)); reverb(o, 0.22, 1.2); }
      else if (v === 'C') { o = buf(0.8); thump(o, 0, 52, 0.4, 1); swoosh(o, 0, 0.25, 0.6, 5000, 400, 1, r, (t) => Math.exp(-t * 3)); pluck(o, 0.03, midi(79), 0.25, 0.35, r, 0.8); pluck(o, 0.11, midi(84), 0.4, 0.3, r, 0.65); soft(o, 0.11, midi(72), midi(72), 0.35, 0.08, 0.005, 0.3); reverb(o, 0.22, 1.2); }
      else { o = buf(0.8); thump(o, 0, 45, 0.5, 1); swoosh(o, 0, 0.35, 0.6, 4000, 250, 0.9, r, (t) => Math.exp(-t * 3)); pluck(o, 0.03, midi(81), 0.35, 0.33, r, 0.75); pluck(o, 0.03, midi(69), 0.35, 0.2, r, 0.6); reverb(o, 0.25, 1.3); }
      break;
    case 'mateDown':
      // vier ganz unterschiedliche Ideen
      if (v === 'A') {
        // Funk-Alarm: kurzes Rauschen wie ein Funkgerät, dann gedämpfter tiefer Ton
        o = buf(0.6); swoosh(o, 0, 0.12, 0.5, 1800, 1500, 3, r, (t) => (t < 0.1 || t > 0.9 ? 1 : 0.6)); soft(o, 0.12, midi(55), midi(52), 0.4, 0.4, 0.01, 0.5); thump(o, 0.12, 70, 0.15, 0.4); reverb(o, 0.15);
      } else if (v === 'B') {
        // Herzschlag: zwei tiefe, gedämpfte Schläge
        o = buf(0.6); thump(o, 0, 60, 0.18, 0.9); thump(o, 0.17, 52, 0.25, 0.75); swoosh(o, 0, 0.45, 0.2, 400, 150, 0.8, r, (t) => Math.exp(-t * 3)); reverb(o, 0.15);
      } else if (v === 'C') {
        // dumpfer Akkord-Stich, gedämpft und kurz (wie unter Wasser)
        o = buf(0.6); supersaw(o, 0, [midi(52), midi(55), midi(59)], 0.45, 0.6, 700, 0.005, 0.3); thump(o, 0, 65, 0.15, 0.6); reverb(o, 0.2);
      } else {
        // Glas-Riss: kurzes helles Knacken, dann tiefer Nachhall
        o = buf(0.6); for (let i = 0; i < 6; i++) swoosh(o, i * 0.012, 0.02, 0.5, 5000 + r() * 3000, 4000, 4, r, (t) => 1 - t); soft(o, 0.05, midi(58), midi(55), 0.45, 0.3, 0.01, 0.3); reverb(o, 0.25, 1.2);
      }
      break;
    default: {
      // Siegesmusik wie ein einsetzender Refrain: breite Akkorde, pumpender Beat, Bass, Arpeggio, Lead
      const A = v === 'A', bpm = A ? 126 : 100, bt = 60 / bpm, bars = A ? 4 : 3, len = bars * 4 * bt;
      o = buf(len + 3);
      const prog = A ? [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]] : [[50, 57, 62, 66], [55, 62, 67, 71], [57, 64, 69, 73]];
      const lead = A ? [76, -1, 76, 74, 72, -1, 74, 76, 77, -1, 77, 76, 74, -1, 72, 74, 76, -1, 79, -1, 76, -1, 74, 72, 74, -1, 71, -1, 72, -1, 74, -1] : [78, -1, -1, 81, 83, -1, 81, -1, 78, -1, -1, 76, 74, -1, 76, -1, 78, -1, 81, -1, 85, -1, -1, 83];
      // kurzer Anlauf (Riser) vor dem Refrain
      swoosh(o, 0, 0.6, 0.35, 300, 6000, 0.9, r, (t) => t * t);
      const st = 0.6;
      for (let bar = 0; bar < bars; bar++) {
        const ch = prog[bar % prog.length], b0 = st + bar * 4 * bt;
        supersaw(o, b0, ch.map(midi), 4 * bt, 0.55, A ? 2600 : 2000, 0.01, 0.15);
        supersaw(o, b0, [midi(ch[0] - 24)], 4 * bt, 0.5, 400, 0.005, 0.1);
        for (let q = 0; q < 4; q++) {
          const t = b0 + q * bt;
          if (A || q % 2 === 0) thump(o, t, 52, 0.3, 0.9);
          if (q % 2 === 1) { swoosh(o, t, 0.18, 0.4, 2500, 1500, 0.6, r, (u) => Math.exp(-u * 4)); thump(o, t, 180, 0.08, 0.2); }
          swoosh(o, t + bt / 2, 0.05, 0.12, 9000, 8000, 1.5, r, (u) => Math.exp(-u * 6));
        }
        for (let q = 0; q < 8; q++) pluck(o, b0 + q * bt / 2, midi(ch[q % ch.length] + 12), bt * 0.4, 0.12, r, 0.85);
      }
      pump(o, st, st + len, bt, 0.45);
      lead.forEach((m, i) => { if (m > 0) supersaw(o, st + i * bt / 2, [midi(m)], bt * 0.9, 0.35, 3500, 0.01, 0.08); });
      // Schluss: großer Akkord mit Becken
      const fin = A ? [57, 60, 64, 69] : [50, 57, 62, 66, 69];
      thump(o, st + len, 48, 0.5, 1); swoosh(o, st + len, 2, 0.3, 9000, 6000, 0.6, r, (u) => Math.exp(-u * 2.5));
      supersaw(o, st + len, fin.map(midi), 2.4, 0.55, 2200, 0.01, 1.6);
      supersaw(o, st + len, [midi(fin[0] - 24)], 2.2, 0.45, 400, 0.01, 1.5);
      reverb(o, 0.2, 1.4);
    }
  }
  return norm(o!);
}
