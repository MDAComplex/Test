/**
 * Soundeffekte als berechnete Samples (keine Dateien), moderner Stil:
 * gefiltertes Rauschen (Wischen, Rascheln), weiche Körper, kurzer Hall. Varianten A/B/C zum Auswählen.
 */
export const FX_SR = 44100;
export type FxKind = 'kill' | 'shield' | 'medkit' | 'weapon' | 'hit' | 'mateDown' | 'victory' | 'confetti';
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
/** helles Waffen-Klack ohne tiefen Rumms (Knack + kurzer Metallklang) */
function clack(o: Float32Array, at: number, vol: number, r: () => number, ring = 3400) {
  swoosh(o, at, 0.006, vol, 6000, 4000, 1, r, (t) => 1 - t);
  swoosh(o, at, 0.045, vol * 0.8, ring, ring * 0.9, 7, r, (t) => Math.exp(-t * 5));
  swoosh(o, at, 0.03, vol * 0.35, 1400, 1100, 2, r, (t) => Math.exp(-t * 6));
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

/** moderne Sieges-Musik mit viel Bass: C = Future Bass, D = Bass House */
function victoryBass(v: FxVar, r: () => number): Float32Array {
  const C = v === 'C', bpm = C ? 150 : 124, bt = 60 / bpm, bars = 4, st = 0.6, len = bars * 4 * bt;
  const o = buf(st + len + 2.5), root = C ? 42 : 43; // Fis-Moll / G-Moll
  swoosh(o, 0, st, 0.4, 200, 8000, 1, r, (t) => t * t);
  const prog = C ? [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 9]] : [[0, 3, 7], [0, 3, 7], [-2, 2, 5], [-4, 0, 3]];
  for (let bar = 0; bar < bars; bar++) {
    const ch = prog[bar], b0 = st + bar * 4 * bt;
    if (C) {
      // Future Bass: breite Akkorde, die im Rhythmus "flattern", tiefer Sub, Trap-Drums
      const chord = new Float32Array(o.length);
      supersaw(chord, b0, ch.map((x) => midi(root + 24 + x)), 4 * bt, 0.7, 2800, 0.005, 0.15);
      const gate = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1];
      for (let i = S(b0); i < Math.min(o.length, S(b0 + 4 * bt)); i++) { const st16 = Math.floor((i / FX_SR - b0) / (bt / 4)); const ph = ((i / FX_SR - b0) % (bt / 4)) / (bt / 4); o[i] += chord[i] * (gate[st16 % 16] ? 1 - ph * 0.6 : 0.08); }
      supersaw(o, b0, [midi(root + ch[0] - 12)], 4 * bt, 0.75, 180, 0.005, 0.1);
      thump(o, b0, 46, 0.6, 1); thump(o, b0 + 2.5 * bt, 48, 0.3, 0.8);
      for (const q of [1, 3]) { swoosh(o, b0 + q * bt, 0.22, 0.6, 3000, 1600, 0.6, r, (u) => Math.exp(-u * 4)); thump(o, b0 + q * bt, 200, 0.08, 0.35); }
      for (let h = 0; h < 16; h++) swoosh(o, b0 + h * bt / 4, 0.03, h % 2 ? 0.08 : 0.14, 9500, 8500, 1.5, r, (u) => Math.exp(-u * 7));
    } else {
      // Bass House: Kick auf jedem Schlag, wobbelnder Reese-Bass, Offbeat-Hats, kurze Akkord-Stabs
      for (let q = 0; q < 4; q++) {
        const t = b0 + q * bt; thump(o, t, 50, 0.25, 1);
        swoosh(o, t + bt / 2, 0.06, 0.2, 8000, 7000, 1.2, r, (u) => Math.exp(-u * 5));
        if (q % 2 === 1) swoosh(o, t, 0.12, 0.4, 2200, 1600, 0.7, r, (u) => Math.exp(-u * 5));
        // Bass: zwei verstimmte Sägen, Filter öffnet und schließt (Wobble) im Achtel
        for (const e8 of [0, 1]) {
          const tb = t + e8 * bt / 2 + bt / 8, bass = new Float32Array(S(bt * 0.4));
          supersaw(bass, 0, [midi(root + ch[0] - 12 + (e8 && q === 3 ? 3 : 0))], bt * 0.4, 1, 900 + (q % 2) * 700, 0.003, 0.05);
          let lp = 0; const s0 = S(tb);
          for (let i = 0; i < bass.length && s0 + i < o.length; i++) { const w = 0.15 + 0.85 * Math.abs(Math.sin(i / bass.length * Math.PI * 2)); lp += (Math.tanh(bass[i] * 3) - lp) * w * 0.5; o[s0 + i] += lp * 0.6; }
        }
      }
      for (const off of [0.5, 1.5, 2.75, 3.5]) supersaw(o, b0 + off * bt, ch.map((x) => midi(root + 24 + x)), bt * 0.25, 0.4, 3500, 0.003, 0.06);
    }
  }
  pump(o, st, st + len, bt, C ? 0.35 : 0.55);
  // Hook
  const hook = C ? [14, -1, 12, 10, -1, 12, -1, 7, 10, -1, 12, -1, 15, 14, 12, -1] : [12, -1, -1, 10, 12, -1, 15, -1, 12, -1, 10, -1, 7, -1, 10, -1];
  for (let bar = 0; bar < bars; bar++) hook.forEach((x, i) => { if (x >= 0) { const t = st + bar * 4 * bt + i * bt / 4; pluck(o, t, midi(root + 36 + x), bt * 0.35, 0.18, r, 0.9); supersaw(o, t, [midi(root + 24 + x)], bt * 0.25, 0.2, 4500, 0.003, 0.05); } });
  const end = st + len;
  thump(o, end, 42, 0.8, 1); swoosh(o, end, 2, 0.35, 9000, 6000, 0.6, r, (u) => Math.exp(-u * 2.5));
  supersaw(o, end, [0, 7, 12, 15].map((x) => midi(root + 12 + x)), 2.2, 0.5, 2400, 0.005, 1.5);
  supersaw(o, end, [midi(root - 12)], 2, 0.7, 180, 0.005, 1.4);
  reverb(o, 0.12, 1.3);
  return norm(o);
}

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
    case 'hit':
      // gewählt: C
      o = buf(0.12); swoosh(o, 0, 0.025, 0.9, 4000, 2500, 1, r, (t) => Math.exp(-t * 6)); thump(o, 0, 220, 0.04, 0.6);
      break;
    case 'weapon':
      // Waffe aufnehmen: Griff, Verschluss zurück, hart nach vorn
      // gewählt: A ohne Einrast-Knall (nur Griff und Kratzen)
      // Varianten: Klack behalten, nur den tiefen dumpfen Teil weglassen
      // gewählt: nur der Anfang (Greifen + Kratzen), kein Klack
      // kurz und sauber: ein einziges Kratzen des Verschlusses (kein Rascheln davor)
      // weichere Varianten des Verschluss-Kratzens
      if (v === 'A') { o = buf(0.22); swoosh(o, 0, 0.13, 0.6, 1300, 2300, 2.5, r, (t) => Math.sin(Math.PI * t)); swoosh(o, 0, 0.13, 0.3, 500, 900, 1.2, r, (t) => Math.sin(Math.PI * t)); reverb(o, 0.08); }
      else if (v === 'B') { o = buf(0.22); swoosh(o, 0, 0.15, 0.55, 900, 1700, 1.6, r, (t) => Math.pow(Math.sin(Math.PI * t), 1.5)); rustle(o, 0, 0.12, 0.15, r); reverb(o, 0.08); }
      else if (v === 'C') { o = buf(0.2); scrape(o, 0, 0.12, 0.45, 1400, 2400, r); for (let i = 0; i < o.length; i++) o[i] *= 0.85; let lp = 0; for (let i = 0; i < o.length; i++) { lp += (o[i] - lp) * 0.35; o[i] = lp; } reverb(o, 0.1); }
      else { o = buf(0.24); swoosh(o, 0, 0.16, 0.5, 1100, 2000, 3, r, (t) => Math.sin(Math.PI * t) * (0.75 + 0.25 * Math.sin(t * 40))); swoosh(o, 0.02, 0.14, 0.25, 400, 700, 1, r, (t) => Math.sin(Math.PI * t)); reverb(o, 0.1); }
      return norm(o, 0.42);
      break;
    case 'kill':
      // Basis C (Bass-Schlag, fallender Swoosh, heller Ton), ohne schrilles Pfeifen
      if (v === 'A') { o = buf(0.8); thump(o, 0, 50, 0.4, 1); swoosh(o, 0, 0.3, 0.6, 5000, 300, 1, r, (t) => Math.exp(-t * 3)); pluck(o, 0.03, midi(84), 0.3, 0.35, r, 0.85); pluck(o, 0.12, midi(88), 0.35, 0.28, r, 0.75); reverb(o, 0.22, 1.2); }
      else if (v === 'B') { o = buf(0.8); thump(o, 0, 48, 0.45, 1); swoosh(o, 0, 0.3, 0.6, 4500, 300, 1, r, (t) => Math.exp(-t * 3)); [76, 79, 84].forEach((m) => pluck(o, 0.03, midi(m), 0.4, 0.22, r, 0.7)); reverb(o, 0.22, 1.2); }
      else if (v === 'C') { o = buf(0.8); thump(o, 0, 52, 0.4, 1); swoosh(o, 0, 0.25, 0.6, 5000, 400, 1, r, (t) => Math.exp(-t * 3)); pluck(o, 0.03, midi(79), 0.25, 0.35, r, 0.8); pluck(o, 0.11, midi(84), 0.4, 0.3, r, 0.65); soft(o, 0.11, midi(72), midi(72), 0.35, 0.08, 0.005, 0.3); reverb(o, 0.22, 1.2); }
      else { o = buf(0.8); thump(o, 0, 45, 0.5, 1); swoosh(o, 0, 0.35, 0.6, 4000, 250, 0.9, r, (t) => Math.exp(-t * 3)); pluck(o, 0.03, midi(81), 0.35, 0.33, r, 0.75); pluck(o, 0.03, midi(69), 0.35, 0.2, r, 0.6); reverb(o, 0.25, 1.3); }
      break;
    case 'mateDown':
      // gewählt: Herzschlag (zwei tiefe, gedämpfte Schläge)
      o = buf(0.6); thump(o, 0, 60, 0.18, 0.9); thump(o, 0.17, 52, 0.25, 0.75); swoosh(o, 0, 0.45, 0.2, 400, 150, 0.8, r, (t) => Math.exp(-t * 3)); reverb(o, 0.15);
      break;
    default: {
      if (v === 'C' || v === 'D') return victoryBass(v, r);
      // Siegesmusik, cool und energiegeladen (Moll): A = Festival-Drop, B = Trap/Hip-Hop
      const A = v === 'A', bpm = A ? 128 : 140, bt = 60 / bpm, bars = 4, st = 0.7, len = bars * 4 * bt;
      o = buf(st + len + 2.5);
      // Anlauf: steigendes Rauschen + Snare-Wirbel
      swoosh(o, 0, st, 0.35, 300, 7000, 1, r, (t) => t * t);
      for (let t = 0; t < st; t += st / 12) swoosh(o, t, 0.06, 0.15 + t * 0.4, 2500, 1800, 0.7, r, (u) => Math.exp(-u * 5));
      const root = A ? 45 : 41; // A-Moll / F-Moll
      const prog = A ? [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]] : [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5]];
      const hook = A ? [12, -1, 12, 15, -1, 14, 12, -1, 10, -1, 12, -1, 7, -1, -1, -1] : [12, 12, -1, 15, -1, 12, 10, -1, 12, -1, 15, 17, -1, 15, 12, -1];
      for (let bar = 0; bar < bars; bar++) {
        const ch = prog[bar], b0 = st + bar * 4 * bt;
        if (A) {
          // Festival: Kick auf jedem Schlag, breite Stabs auf den Offbeats, Rollbass
          for (let q = 0; q < 4; q++) { const t = b0 + q * bt; thump(o, t, 50, 0.28, 1); if (q % 2 === 1) { swoosh(o, t, 0.15, 0.4, 3000, 1800, 0.6, r, (u) => Math.exp(-u * 4)); } swoosh(o, t + bt / 2, 0.04, 0.15, 9000, 8000, 1.5, r, (u) => Math.exp(-u * 6));
            supersaw(o, t + bt / 2, ch.map((x) => midi(root + 24 + x)), bt * 0.45, 0.55, 3200, 0.004, 0.08);
            for (let e8 = 0; e8 < 2; e8++) supersaw(o, t + e8 * bt / 2 + bt / 4, [midi(root + ch[0])], bt * 0.22, 0.45, 600, 0.003, 0.05); }
        } else {
          // Trap: 808-Bass lang, Kick/Snare halbe Zeit, schnelle Hi-Hats mit Wirbeln
          supersaw(o, b0, [midi(root + ch[0] - 12)], 4 * bt, 0.6, 300, 0.005, 0.2); thump(o, b0, 44, 1.2, 0.9);
          thump(o, b0 + 2.5 * bt, 50, 0.3, 0.7);
          for (const q of [1, 3]) { swoosh(o, b0 + q * bt, 0.2, 0.5, 2800, 1600, 0.6, r, (u) => Math.exp(-u * 4)); thump(o, b0 + q * bt, 190, 0.08, 0.3); }
          for (let h = 0; h < 16; h++) { const roll = bar === 3 && h > 11; const step = roll ? bt / 8 : bt / 4; for (let k = 0; k < (roll ? 2 : 1); k++) swoosh(o, b0 + h * bt / 4 + k * step, 0.03, 0.14, 9500, 8500, 1.5, r, (u) => Math.exp(-u * 7)); }
          supersaw(o, b0, ch.map((x) => midi(root + 24 + x)), 4 * bt, 0.3, 1800, 0.05, 0.3);
        }
      }
      // E-Gitarre: verzerrte Powerchords (Grundton, Quinte, Oktave), gedämpfte Achtel, am Taktanfang offen klingend
      {
        const g = new Float32Array(o.length);
        for (let bar = 0; bar < bars; bar++) {
          const rt = root + 12 + prog[bar][0], b0 = st + bar * 4 * bt;
          for (let e8 = 0; e8 < 8; e8++) {
            const t = b0 + e8 * bt / 2, open = e8 === 0 || e8 === 3 || e8 === 6, d = open ? bt * 1.2 : bt * 0.22;
            for (const iv of [0, 7, 12]) pluck(g, t + iv * 0.002, midi(rt + iv), d, open ? 0.5 : 0.35, r, open ? 0.55 : 0.3);
          }
        }
        // Schlussakkord offen ausklingen lassen
        for (const iv of [0, 7, 12]) pluck(g, st + len + iv * 0.004, midi(root + 12 + iv), 2, 0.5, r, 0.5);
        // Verzerrung + leichter Tiefpass (Amp-Klang)
        let lp = 0;
        for (let i = 0; i < g.length; i++) { lp += (Math.tanh(g[i] * 6) - lp) * 0.35; o[i] += lp * 0.22; }
      }
      if (A) pump(o, st, st + len, bt, 0.5);
      // Hook-Melodie (heller Lead + Zupfer)
      for (let bar = 0; bar < bars; bar++) hook.forEach((x, i) => { if (x >= 0) { const t = st + bar * 4 * bt + i * bt / 4; supersaw(o, t, [midi(root + 24 + x)], bt * 0.3, 0.3, 4200, 0.003, 0.06); pluck(o, t, midi(root + 36 + x), bt * 0.3, 0.08, r, 0.9); } });
      // Schluss: Schlag, Becken, gehaltener Moll-Akkord mit Bass
      const end = st + len;
      thump(o, end, 45, 0.6, 1); swoosh(o, end, 2, 0.3, 9000, 6000, 0.6, r, (u) => Math.exp(-u * 2.5));
      supersaw(o, end, [0, 7, 12, 15].map((x) => midi(root + 12 + x)), 2.2, 0.5, 2400, 0.005, 1.5);
      supersaw(o, end, [midi(root - 12)], 2.0, 0.5, 300, 0.005, 1.4);
      reverb(o, 0.15, 1.3);
    }
  }
  return norm(o!);
}
