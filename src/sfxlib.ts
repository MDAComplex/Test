/**
 * Soundeffekte als berechnete Samples (keine Dateien), moderner Stil:
 * gefiltertes Rauschen (Wischen, Rascheln), weiche Körper, kurzer Hall. Varianten A/B/C zum Auswählen.
 */
export const FX_SR = 44100;
export type FxKind = 'shield' | 'medkit' | 'weapon' | 'mateDown' | 'confetti';
export type FxVar = 'A' | 'B' | 'C' | 'D';

const TAU = Math.PI * 2;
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
/** tiefer Körper/Schlag (Kick-artig) */
function thump(o: Float32Array, at: number, f: number, dur: number, vol: number) {
  const s0 = S(at), n = S(dur); let ph = 0;
  for (let i = 0; i < n && s0 + i < o.length; i++) { const t = i / FX_SR; ph += f * (1 + 2.5 * Math.exp(-t * 40)) / FX_SR; o[s0 + i] += Math.sin(ph * TAU) * Math.exp(-t * (6 / dur)) * vol; }
}
/** kurzer Klick (Metall/Plastik): gefiltertes Rauschen sehr kurz + Resonanz */
/** glänzendes Schimmern (viele leise hohe Sinus mit zufälliger Phase) */
function shimmer(o: Float32Array, at: number, dur: number, vol: number, base: number, r: () => number, rise = 1) {
  const parts = Array.from({ length: 7 }, () => ({ f: base * (1 + r() * 1.5), ph: r() * TAU, d: 0.3 + r() * 0.7 }));
  const s0 = S(at), n = S(dur);
  for (let i = 0; i < n && s0 + i < o.length; i++) { const t = i / n; let v = 0; for (const p of parts) v += Math.sin(i / FX_SR * p.f * (1 + t * 0.15 * rise) * TAU + p.ph) * Math.sin(Math.PI * Math.min(1, t / p.d)); o[s0 + i] += v / parts.length * vol * Math.sin(Math.PI * t); }
}
/** weiche Fläche (gefilterter Sägezahn-Akkord) */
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
/** kurzer, heller Synth-Zupfer (Karplus-Strong) */

/** Metall-Schaben (Verschluss zurückziehen): resonantes Rauschen, Tonhöhe steigt */
/** harter Einrast-Schlag: Knack + kurzer Metallkörper + tiefer Rumms */
/** helles Waffen-Klack ohne tiefen Rumms (Knack + kurzer Metallklang) */
/** einfache Schlagzeug-Klänge für die Siegesmusik */

/** breite Synth-Fläche (mehrere verstimmte Sägezähne, Tiefpass), Hüllkurve pro Akkord */
/** Pumpen (Sidechain): leiser direkt nach jedem Kick */

/** moderne Sieges-Musik mit viel Bass: C = Future Bass, D = Bass House */

export function renderFx(kind: FxKind, v: FxVar): Float32Array {
  const r = rng(kind.length * 977 + v.charCodeAt(0) * 31);
  let o: Float32Array;
  switch (kind) {
    case 'confetti':
      // Konfetti-Kanonen: zwei Knalle, Papier-Rauschen, kurzes Funkeln
      o = buf(1.6);
      for (const t of [0, 0.09]) { thump(o, t, 70, 0.18, 0.8); swoosh(o, t, 0.012, 1, 7000, 4000, 0.8, r, (u) => 1 - u); swoosh(o, t, 0.08, 0.6, 2500, 900, 0.7, r, (u) => Math.exp(-u * 5)); }
      for (let t = 0.05; t < 1.2; t += 0.004 + r() * 0.01) swoosh(o, t, 0.012, 0.18 * Math.exp(-t * 2.5) * (0.4 + r() * 0.6), 3000 + r() * 4000, 3000, 2, r, (u) => 1 - u);
      shimmer(o, 0.1, 1.2, 0.12, 3200, r);
      reverb(o, 0.18, 1.2);
      break;
    case 'shield':
      // kurz und sauber: ein einziger aufsteigender, gläserner Swoosh
      o = buf(0.3); swoosh(o, 0, 0.2, 0.6, 700, 2200, 2, r, (t) => Math.sin(Math.PI * t)); shimmer(o, 0.03, 0.2, 0.2, 2100, r, 0.5); reverb(o, 0.12);
      break;
    case 'medkit':
      // kurz und sauber: ein einzelner Klett-Ratsch mit etwas Stoff
      o = buf(0.3); velcro(o, 0, 0.16, 0.6, r, 2800); rustle(o, 0, 0.18, 0.2, r); reverb(o, 0.06);
      break;
    case 'weapon':
      // Waffe aufnehmen: ein weiches Kratzen des Verschlusses
      { o = buf(0.22); swoosh(o, 0, 0.13, 0.6, 1300, 2300, 2.5, r, (t) => Math.sin(Math.PI * t)); swoosh(o, 0, 0.13, 0.3, 500, 900, 1.2, r, (t) => Math.sin(Math.PI * t)); reverb(o, 0.08); }
      return norm(o, 0.42);
    case 'mateDown':
      // gewählt: Herzschlag (zwei tiefe, gedämpfte Schläge)
      o = buf(0.6); thump(o, 0, 60, 0.18, 0.9); thump(o, 0.17, 52, 0.25, 0.75); swoosh(o, 0, 0.45, 0.2, 400, 150, 0.8, r, (t) => Math.exp(-t * 3)); reverb(o, 0.15);
      break;
  }
  return norm(o!);
}
