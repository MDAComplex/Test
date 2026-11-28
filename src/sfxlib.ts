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
      if (v === 'A') { o = buf(0.6); rustle(o, 0, 0.12, 0.4, r); scrape(o, 0.12, 0.1, 0.6, 1800, 3200, r); slam(o, 0.3, 1, r, 240, 3400); reverb(o, 0.08); }
      else if (v === 'B') { o = buf(0.5); slam(o, 0, 0.5, r, 400, 4500); scrape(o, 0.1, 0.07, 0.6, 2500, 4200, r); slam(o, 0.2, 0.9, r, 320, 4200); reverb(o, 0.08); }
      else { o = buf(0.55); scrape(o, 0, 0.09, 0.7, 900, 1600, r); slam(o, 0.09, 0.8, r, 180, 2400); scrape(o, 0.2, 0.08, 0.6, 1600, 900, r); slam(o, 0.28, 1, r, 200, 2600); reverb(o, 0.1); }
      break;
    case 'kill':
      // spektakulär: Bass-Drop, Knall, heller Stinger
      if (v === 'A') { o = buf(0.9); thump(o, 0, 45, 0.45, 1); slam(o, 0, 0.7, r, 300, 5000); [76, 83, 88].forEach((m) => pluck(o, 0.02, midi(m), 0.5, 0.25, r, 0.9)); shimmer(o, 0.05, 0.6, 0.15, 4000, r); reverb(o, 0.25, 1.2); }
      else if (v === 'B') { o = buf(1.0); swoosh(o, 0, 0.12, 0.7, 500, 6000, 1, r, (t) => t * t); thump(o, 0.11, 40, 0.5, 1); slam(o, 0.11, 0.8, r, 260, 4500); pluck(o, 0.12, midi(88), 0.4, 0.35, r, 0.9); pluck(o, 0.22, midi(88), 0.3, 0.15, r, 0.9); pluck(o, 0.32, midi(88), 0.25, 0.07, r, 0.9); reverb(o, 0.25, 1.2); }
      else { o = buf(0.9); thump(o, 0, 50, 0.4, 1); swoosh(o, 0, 0.3, 0.6, 5000, 300, 1, r, (t) => Math.exp(-t * 3)); pluck(o, 0.03, midi(84), 0.25, 0.35, r, 0.9); pluck(o, 0.12, midi(96), 0.4, 0.3, r, 0.9); shimmer(o, 0.12, 0.5, 0.12, 5000, r); reverb(o, 0.22, 1.2); }
      break;
    case 'mateDown':
      // Richtung A: zwei gezupfte Töne nach unten mit Schlag
      if (v === 'A') { o = buf(0.45); pluck(o, 0, midi(76), 0.15, 0.4, r, 0.7); pluck(o, 0.1, midi(68), 0.3, 0.45, r, 0.6); thump(o, 0.1, 85, 0.1, 0.45); reverb(o, 0.15); }
      else if (v === 'B') { o = buf(0.5); pluck(o, 0, midi(74), 0.14, 0.4, r, 0.7); pluck(o, 0.11, midi(70), 0.14, 0.4, r, 0.7); pluck(o, 0.22, midi(67), 0.25, 0.45, r, 0.6); thump(o, 0.22, 80, 0.1, 0.4); reverb(o, 0.15); }
      else if (v === 'C') { o = buf(0.5); [76, 72].forEach((m, i) => { pluck(o, i * 0.12, midi(m), 0.25, 0.35, r, 0.7); pluck(o, i * 0.12, midi(m - 12), 0.25, 0.25, r, 0.5); }); thump(o, 0.12, 75, 0.12, 0.5); reverb(o, 0.15); }
      else { o = buf(0.5); pluck(o, 0, midi(79), 0.12, 0.35, r, 0.8); pluck(o, 0.09, midi(71), 0.35, 0.45, r, 0.6); soft(o, 0.09, midi(59), midi(55), 0.3, 0.15, 0.005, 0.2); reverb(o, 0.15); }
      break;
    default: {
      // Siegesmusik (~8 s): Schlagzeug, Bass, Akkorde, Melodie, großer Schluss
      const bpm = v === 'A' ? 132 : 120, bt = 60 / bpm, bars = 4, len = bars * 4 * bt;
      o = buf(len + 2.5);
      const prog = v === 'A' ? [[60, 64, 67], [67, 71, 74], [69, 72, 76], [65, 69, 72]] : [[62, 66, 69], [67, 71, 74], [64, 67, 71], [69, 73, 76]];
      const mel = v === 'A' ? [72, 76, 79, 84, -1, 83, 79, 76, 74, 79, 83, 86, -1, 84, 81, 79, 81, 84, 88, -1, 86, 84, 81, 77, 77, 81, 84, 86, 88, -1, 89, 91] : [74, 78, 81, 86, -1, 81, 78, 74, 79, 83, 86, -1, 83, 79, 76, 79, 76, 79, 83, 88, -1, 86, 83, 79, 81, 85, 88, -1, 90, 88, 85, 81];
      for (let bar = 0; bar < bars; bar++) {
        const ch = prog[bar % 4], b0 = bar * 4 * bt;
        for (let q = 0; q < 4; q++) { const t = b0 + q * bt; kick(o, t, q % 2 === 0 ? 0.7 : 0.4); if (q % 2 === 1) snare(o, t, 0.35, r); hat(o, t + bt / 2, 0.12, r); hat(o, t, 0.08, r); pluck(o, t, midi(ch[0] - 24), bt * 0.9, 0.35, r, 0.4); pluck(o, t + bt / 2, midi(ch[0] - 12), bt * 0.5, 0.18, r, 0.4); }
        for (let q = 0; q < 8; q++) ch.forEach((m) => pluck(o, b0 + q * bt / 2, midi(m), bt * 0.45, 0.07, r, 0.8));
      }
      mel.forEach((m, i) => { if (m > 0) { pluck(o, i * bt / 2, midi(m), bt * 0.9, 0.22, r, 0.9); soft(o, i * bt / 2, midi(m), midi(m), bt * 0.8, 0.06, 0.005, 0.4); } });
      // Schluss: Akkord, Becken, Funkeln
      const fin = v === 'A' ? [60, 64, 67, 72, 76] : [62, 66, 69, 74, 78];
      kick(o, len, 0.9); swoosh(o, len, 1.6, 0.35, 8000, 5000, 0.6, r, (t) => Math.exp(-t * 3));
      fin.forEach((m) => { pluck(o, len, midi(m), 2.2, 0.15, r, 0.9); soft(o, len, midi(m), midi(m), 2.2, 0.06, 0.01, 0.3); });
      pluck(o, len, midi(fin[0] - 24), 2, 0.4, r, 0.4);
      shimmer(o, len, 2, 0.12, 3500, r);
      reverb(o, 0.22, 1.3);
    }
  }
  return norm(o!);
}
