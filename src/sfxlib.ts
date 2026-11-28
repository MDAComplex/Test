/**
 * Soundeffekte als berechnete Samples (keine Dateien). Mehrere Varianten je Ereignis zum Auswählen.
 */
export const FX_SR = 44100;
export type FxKind = 'kill' | 'shield' | 'medkit' | 'weapon' | 'hit' | 'mateDown' | 'victory';
export type FxVar = 'A' | 'B' | 'C';

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function buf(sec: number) { return new Float32Array(Math.ceil(sec * FX_SR)); }
/** Ton mit Hüllkurve; wave: sine | tri | square | saw */
function tone(o: Float32Array, at: number, f0: number, f1: number, dur: number, vol: number, wave: 'sine' | 'tri' | 'square' | 'saw' = 'sine', att = 0.004, rel = 0.6) {
  const s0 = Math.floor(at * FX_SR), n = Math.floor(dur * FX_SR); let ph = 0;
  for (let i = 0; i < n && s0 + i < o.length; i++) {
    const t = i / n, f = f0 * Math.pow(f1 / f0, t); ph += f / FX_SR;
    const x = ph % 1;
    const v = wave === 'sine' ? Math.sin(ph * Math.PI * 2) : wave === 'tri' ? 1 - 4 * Math.abs(x - 0.5) : wave === 'square' ? (x < 0.5 ? 0.7 : -0.7) : (2 * x - 1) * 0.7;
    const e = Math.min(1, i / (att * FX_SR)) * Math.pow(1 - t, 1 / Math.max(0.05, rel) * 0.6 + 0.4);
    o[s0 + i] += v * e * vol;
  }
}
/** Glocke/Ping mit Obertönen */
function ping(o: Float32Array, at: number, f: number, dur: number, vol: number, parts: [number, number][] = [[1, 1], [2.01, 0.3], [3.02, 0.12]], decay = 6) {
  const s0 = Math.floor(at * FX_SR), n = Math.floor(dur * FX_SR);
  for (let i = 0; i < n && s0 + i < o.length; i++) { const t = i / FX_SR; let v = 0; for (const [m, a] of parts) v += Math.sin(t * f * m * Math.PI * 2) * a * Math.exp(-t * decay * (0.6 + m * 0.4)); o[s0 + i] += v * vol * Math.min(1, i / 60); }
}
/** Rauschen gefiltert (Tiefpass k), Hüllkurve kurz */
function noiseHit(o: Float32Array, at: number, dur: number, vol: number, k: number, r: () => number, hp = 0) {
  const s0 = Math.floor(at * FX_SR), n = Math.floor(dur * FX_SR); let lp = 0, h = 0;
  for (let i = 0; i < n && s0 + i < o.length; i++) { lp += ((r() * 2 - 1) - lp) * k; h += (lp - h) * hp; o[s0 + i] += (lp - h) * vol * Math.pow(1 - i / n, 2); }
}
function norm(o: Float32Array, peak = 0.85) { let m = 1e-6; for (const v of o) m = Math.max(m, Math.abs(v)); for (let i = 0; i < o.length; i++) o[i] *= peak / m; return o; }

export function renderFx(kind: FxKind, v: FxVar): Float32Array {
  const r = rng(kind.length * 101 + v.charCodeAt(0));
  let o: Float32Array;
  switch (kind) {
    case 'kill':
      if (v === 'A') { o = buf(0.6); tone(o, 0, midi(76), midi(76), 0.09, 0.5, 'square'); tone(o, 0.09, midi(83), midi(83), 0.25, 0.5, 'square'); ping(o, 0.09, midi(95), 0.4, 0.15); }
      else if (v === 'B') { o = buf(0.8); noiseHit(o, 0, 0.12, 0.5, 0.3, r); tone(o, 0, 140, 50, 0.25, 0.6); ping(o, 0.05, midi(88), 0.7, 0.35, [[1, 1], [2.4, 0.4], [3.9, 0.2]], 4); }
      else { o = buf(0.7); [72, 76, 79, 84].forEach((m, i) => ping(o, i * 0.055, midi(m), 0.5, 0.3, [[1, 1], [2, 0.25]], 7)); tone(o, 0, 90, 45, 0.2, 0.4); }
      break;
    case 'shield':
      if (v === 'A') { o = buf(0.7); tone(o, 0, midi(64), midi(76), 0.35, 0.35, 'tri', 0.01); ping(o, 0.3, midi(88), 0.4, 0.3); noiseHit(o, 0, 0.35, 0.08, 0.7, r, 0.3); }
      else if (v === 'B') { o = buf(0.8); for (let i = 0; i < 6; i++) ping(o, i * 0.05, midi(72 + i * 3), 0.4, 0.15, [[1, 1], [2, 0.2]], 8); tone(o, 0, 300, 900, 0.4, 0.12, 'sine', 0.05); }
      else { o = buf(0.7); tone(o, 0, 200, 600, 0.25, 0.3, 'saw', 0.02); tone(o, 0.22, midi(79), midi(79), 0.4, 0.25, 'tri'); ping(o, 0.22, midi(91), 0.45, 0.2); }
      break;
    case 'medkit':
      if (v === 'A') { o = buf(0.7); ping(o, 0, midi(72), 0.5, 0.35, [[1, 1], [2, 0.2]], 5); ping(o, 0.12, midi(79), 0.55, 0.35, [[1, 1], [2, 0.2]], 5); }
      else if (v === 'B') { o = buf(0.6); noiseHit(o, 0, 0.06, 0.3, 0.8, r, 0.4); tone(o, 0.05, midi(67), midi(74), 0.3, 0.3, 'tri', 0.02); ping(o, 0.3, midi(86), 0.3, 0.2); }
      else { o = buf(0.8); [60, 64, 67, 72].forEach((m, i) => tone(o, i * 0.07, midi(m), midi(m), 0.35, 0.18, 'sine', 0.01)); }
      break;
    case 'weapon':
      if (v === 'A') { o = buf(0.5); noiseHit(o, 0, 0.05, 0.6, 0.6, r, 0.2); noiseHit(o, 0.11, 0.07, 0.7, 0.5, r, 0.15); tone(o, 0.11, 900, 600, 0.06, 0.3, 'square'); }
      else if (v === 'B') { o = buf(0.6); noiseHit(o, 0, 0.18, 0.4, 0.35, r); tone(o, 0, 180, 120, 0.15, 0.4); noiseHit(o, 0.2, 0.05, 0.6, 0.7, r, 0.3); }
      else { o = buf(0.6); noiseHit(o, 0, 0.04, 0.5, 0.7, r, 0.3); ping(o, 0.04, 2400, 0.25, 0.18, [[1, 1], [1.5, 0.5], [2.7, 0.3]], 14); noiseHit(o, 0.15, 0.05, 0.5, 0.6, r, 0.2); }
      break;
    case 'hit':
      if (v === 'A') { o = buf(0.2); tone(o, 0, 1800, 1700, 0.06, 0.4, 'square', 0.001); }
      else if (v === 'B') { o = buf(0.25); noiseHit(o, 0, 0.05, 0.6, 0.5, r, 0.2); tone(o, 0, 600, 300, 0.07, 0.4, 'tri', 0.001); }
      else { o = buf(0.25); ping(o, 0, 2600, 0.15, 0.35, [[1, 1], [1.5, 0.4]], 30); noiseHit(o, 0, 0.03, 0.3, 0.8, r, 0.3); }
      break;
    case 'mateDown':
      if (v === 'A') { o = buf(0.9); tone(o, 0, midi(72), midi(72), 0.18, 0.35, 'tri'); tone(o, 0.2, midi(67), midi(67), 0.18, 0.35, 'tri'); tone(o, 0.4, midi(63), midi(63), 0.35, 0.35, 'tri'); }
      else if (v === 'B') { o = buf(1); for (let k = 0; k < 2; k++) { tone(o, k * 0.32, 880, 880, 0.12, 0.25, 'square'); tone(o, k * 0.32 + 0.14, 660, 660, 0.12, 0.25, 'square'); } }
      else { o = buf(1.1); tone(o, 0, 120, 60, 0.35, 0.5); ping(o, 0, midi(64), 1, 0.25, [[1, 1], [1.19, 0.6], [2, 0.2]], 3); }
      break;
    default: // victory
      if (v === 'A') { o = buf(2.2); [[72, 0], [76, 0.12], [79, 0.24], [84, 0.36]].forEach(([m, t]) => tone(o, t, midi(m), midi(m), 0.3, 0.22, 'square', 0.005)); [[72, 76, 79, 84]].forEach((ch) => ch.forEach((m) => tone(o, 0.5, midi(m), midi(m), 1.5, 0.12, 'tri', 0.02))); ping(o, 0.5, midi(96), 1.4, 0.12); }
      else if (v === 'B') { o = buf(2.5); const mel = [67, 72, 76, 79, 76, 79, 84]; mel.forEach((m, i) => ping(o, i * 0.16, midi(m), 0.7, 0.3, [[1, 1], [2, 0.3], [3, 0.1]], 3)); [60, 64, 67, 72].forEach((m) => tone(o, 1.12, midi(m), midi(m), 1.3, 0.1, 'tri', 0.05)); for (let i = 0; i < 12; i++) ping(o, 1.1 + r() * 1.0, midi(96 + Math.floor(r() * 8)), 0.3, 0.05); }
      else { o = buf(2.6); [[60, 64, 67], [65, 69, 72], [67, 71, 74], [72, 76, 79]].forEach((ch, k) => ch.forEach((m) => tone(o, k * 0.3, midi(m), midi(m), k === 3 ? 1.6 : 0.32, 0.14, 'saw', 0.01))); tone(o, 0.9, midi(84), midi(84), 1.5, 0.12, 'square', 0.01); }
  }
  return norm(o!);
}
