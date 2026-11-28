/**
 * Soundeffekte als berechnete Samples (keine Dateien), moderner Stil:
 * gefiltertes Rauschen (Wischen, Rascheln), weiche Körper, kurzer Hall. Varianten A/B/C zum Auswählen.
 */
export const FX_SR = 44100;
export type FxKind = 'kill' | 'shield' | 'medkit' | 'weapon' | 'hit' | 'mateDown' | 'victory';
export type FxVar = 'A' | 'B' | 'C';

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

export function renderFx(kind: FxKind, v: FxVar): Float32Array {
  const r = rng(kind.length * 977 + v.charCodeAt(0) * 31);
  let o: Float32Array;
  switch (kind) {
    case 'medkit':
      // weiches Wischen / Verband
      if (v === 'A') { o = buf(0.7); swoosh(o, 0, 0.32, 0.9, 500, 2600, 1.2, r); swoosh(o, 0.18, 0.3, 0.5, 2200, 900, 1.5, r); shimmer(o, 0.2, 0.45, 0.08, 1800, r); reverb(o, 0.18); }
      else if (v === 'B') { o = buf(0.8); swoosh(o, 0, 0.18, 0.8, 900, 3000, 1.4, r); swoosh(o, 0.2, 0.22, 0.8, 1000, 3400, 1.4, r); soft(o, 0.35, midi(79), midi(84), 0.4, 0.07, 0.03); reverb(o, 0.2); }
      else { o = buf(0.8); swoosh(o, 0, 0.5, 0.7, 300, 1800, 0.8, r, (t) => Math.pow(Math.sin(Math.PI * t), 0.7)); shimmer(o, 0.15, 0.55, 0.12, 2400, r, 2); reverb(o, 0.25); }
      break;
    case 'shield':
      // Energie lädt auf, gläsernes Schimmern
      if (v === 'A') { o = buf(0.9); swoosh(o, 0, 0.45, 0.6, 300, 3500, 2, r, (t) => t * t); shimmer(o, 0.3, 0.55, 0.22, 2200, r, 2); thump(o, 0.42, 90, 0.25, 0.25); reverb(o, 0.25); }
      else if (v === 'B') { o = buf(0.9); soft(o, 0, 220, 880, 0.4, 0.18, 0.2, 0.4); swoosh(o, 0, 0.4, 0.4, 600, 4000, 3, r, (t) => t); shimmer(o, 0.35, 0.5, 0.2, 3000, r); reverb(o, 0.3); }
      else { o = buf(0.8); swoosh(o, 0, 0.25, 0.7, 1500, 5000, 1.5, r); thump(o, 0.2, 110, 0.2, 0.3); shimmer(o, 0.22, 0.5, 0.15, 1600, r); reverb(o, 0.22); }
      break;
    case 'weapon':
      // Ausrüsten: Rascheln + mechanisches Einrasten
      if (v === 'A') { o = buf(0.6); swoosh(o, 0, 0.16, 0.5, 800, 2200, 1, r); click(o, 0.17, 0.9, 3200, r); click(o, 0.26, 0.7, 2400, r); thump(o, 0.26, 120, 0.12, 0.35); reverb(o, 0.1); }
      else if (v === 'B') { o = buf(0.6); swoosh(o, 0, 0.2, 0.6, 400, 1500, 0.9, r); thump(o, 0.18, 80, 0.2, 0.5); click(o, 0.2, 0.6, 1800, r); swoosh(o, 0.2, 0.06, 0.3, 4000, 3000, 2, r); reverb(o, 0.12); }
      else { o = buf(0.6); click(o, 0, 0.6, 2800, r); swoosh(o, 0.03, 0.14, 0.45, 2500, 1200, 1.5, r); click(o, 0.18, 1, 3600, r, 0.02); thump(o, 0.18, 140, 0.1, 0.3); reverb(o, 0.12); }
      break;
    case 'hit':
      // Treffer: knackig, aber weich (kein Piepen)
      if (v === 'A') { o = buf(0.25); thump(o, 0, 160, 0.09, 0.6); click(o, 0, 0.7, 4200, r, 0.008); }
      else if (v === 'B') { o = buf(0.25); swoosh(o, 0, 0.05, 0.9, 3000, 1500, 1.2, r, (t) => Math.exp(-t * 4)); thump(o, 0, 120, 0.08, 0.5); }
      else { o = buf(0.3); click(o, 0, 0.8, 2600, r, 0.01); soft(o, 0, 1300, 1150, 0.08, 0.18, 0.001, 0.05); thump(o, 0, 100, 0.06, 0.4); }
      break;
    case 'kill':
      // Abschuss: satter Schlag + Swoosh + heller Abschluss mit Hall
      if (v === 'A') { o = buf(1.0); thump(o, 0, 70, 0.35, 0.9); swoosh(o, 0, 0.3, 0.5, 3000, 400, 1, r, (t) => Math.exp(-t * 3)); soft(o, 0.04, midi(84), midi(84), 0.6, 0.12, 0.003, 0.3); reverb(o, 0.25, 1.3); }
      else if (v === 'B') { o = buf(1.0); swoosh(o, 0, 0.18, 0.6, 400, 3000, 1, r, (t) => t * t); thump(o, 0.17, 60, 0.4, 1); click(o, 0.17, 0.8, 3000, r, 0.015); shimmer(o, 0.2, 0.6, 0.12, 2000, r); reverb(o, 0.3, 1.3); }
      else { o = buf(1.1); thump(o, 0, 55, 0.5, 1); soft(o, 0.02, midi(76), midi(76), 0.7, 0.12, 0.005); soft(o, 0.02, midi(83), midi(83), 0.7, 0.08, 0.005); swoosh(o, 0, 0.5, 0.35, 2000, 200, 0.8, r, (t) => Math.exp(-t * 4)); reverb(o, 0.35, 1.5); }
      break;
    case 'mateDown':
      // Teamkamerad am Boden: dumpfer Schlag, gedämpfter fallender Ton
      if (v === 'A') { o = buf(1.2); thump(o, 0, 65, 0.5, 0.8); pad(o, 0.02, [midi(57), midi(60), midi(64)], 1.0, 0.35, 0.05); soft(o, 0.05, midi(69), midi(62), 0.8, 0.1, 0.02); reverb(o, 0.35, 1.4); }
      else if (v === 'B') { o = buf(1.1); swoosh(o, 0, 0.6, 0.5, 2500, 200, 1, r, (t) => Math.exp(-t * 2.5)); thump(o, 0, 50, 0.45, 0.8); soft(o, 0.1, midi(64), midi(64), 0.6, 0.06, 0.03); soft(o, 0.1, midi(67), midi(67), 0.6, 0.05, 0.03); reverb(o, 0.3, 1.3); }
      else { o = buf(1.3); for (const t of [0, 0.32]) thump(o, t, 55, 0.25, 0.7); pad(o, 0.05, [midi(52), midi(55), midi(59)], 1.1, 0.3, 0.04); reverb(o, 0.3, 1.4); }
      break;
    default:
      // Sieg: anschwellende Fläche, Schlag, Funkeln
      if (v === 'A') { o = buf(3); swoosh(o, 0, 0.8, 0.4, 200, 3000, 0.9, r, (t) => t * t); thump(o, 0.78, 55, 0.6, 1); pad(o, 0.78, [midi(60), midi(64), midi(67), midi(72)], 2.1, 0.5, 0.08); shimmer(o, 0.8, 1.6, 0.15, 2500, r); reverb(o, 0.35, 1.6); }
      else if (v === 'B') { o = buf(3); [[60, 0], [64, 0.18], [67, 0.36], [72, 0.54]].forEach(([m, t]) => soft(o, t, midi(m), midi(m), 1.4, 0.12, 0.01, 0.3)); pad(o, 0.5, [midi(48), midi(55), midi(60), midi(64)], 2.4, 0.4, 0.06); shimmer(o, 0.6, 2, 0.12, 3000, r); reverb(o, 0.4, 1.6); }
      else { o = buf(3.2); thump(o, 0, 50, 0.6, 1); swoosh(o, 0, 0.6, 0.4, 3500, 300, 0.8, r, (t) => Math.exp(-t * 3)); pad(o, 0, [midi(53), midi(57), midi(60)], 1.0, 0.4, 0.08); pad(o, 0.9, [midi(55), midi(59), midi(62), midi(67)], 2.2, 0.45, 0.09); shimmer(o, 1, 1.8, 0.14, 2800, r); reverb(o, 0.4, 1.6); }
  }
  return norm(o!);
}
