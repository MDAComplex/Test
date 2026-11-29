import { WeaponId } from './weapons';
import { renderFx, FX_SR, FxKind, FxVar } from './sfxlib';
import { renderAmbience, renderSpot, renderOneShot, SR as AMB_SR, AmbKind, SpotKind } from './ambience';

/** Kleine Soundeffekte, komplett per Web Audio erzeugt (keine Audiodateien). */
export class Sfx {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private budget = 0;

  unlock() {
    try {
      if (!this.ctx) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.45;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      void this.ctx.resume();
      setTimeout(() => this.prepareFx(), 500);
    } catch { /* kein Ton verfügbar */ }
  }

  /** einmal pro Bild aufrufen: begrenzt gleichzeitige Sounds */
  frame() { this.budget = 7; }

  private ok() {
    if (!this.enabled || !this.ctx || !this.master || this.budget <= 0) return false;
    this.budget--;
    return true;
  }

  private burst(freq: number, q: number, dur: number, vol: number, type: BiquadFilterType = 'bandpass') {
    const c = this.ctx!, t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.4), t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  private tone(freq: number, end: number, dur: number, vol: number, type: OscillatorType = 'sine') {
    const c = this.ctx!, t = c.currentTime;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  shot(id: WeaponId, dist: number) {
    const v = Math.max(0, 1 - dist / 1100);
    if (v < 0.03 || !this.ok()) return;
    switch (id) {
      case 'pistol': this.burst(1900, 0.8, 0.12, 0.5 * v); this.tone(240, 90, 0.08, 0.22 * v); break;
      case 'smg': this.burst(2500, 1.1, 0.07, 0.34 * v); this.tone(300, 120, 0.05, 0.12 * v, 'square'); break;
      case 'shotgun': this.burst(950, 0.6, 0.3, 0.85 * v); this.tone(120, 45, 0.22, 0.45 * v); break;
      case 'rifle': this.burst(1500, 0.9, 0.11, 0.5 * v); this.tone(170, 70, 0.1, 0.28 * v); break;
      case 'sniper': this.burst(700, 0.5, 0.5, 0.95 * v); this.tone(95, 35, 0.4, 0.55 * v); this.burst(3200, 2, 0.6, 0.12 * v, 'highpass'); break;
    }
  }
  // ---------- gewählte Effekte (berechnet, einmal zwischengespeichert) ----------
  private fxBufs = new Map<string, AudioBuffer>();
  private static readonly FX: Record<string, [FxKind, FxVar, number]> = {
    hit: ['hit', 'C', 0.5], kill: ['kill', 'B', 0.7], shield: ['shield', 'A', 0.45], medkit: ['medkit', 'B', 0.55],
    weapon: ['weapon', 'A', 0.6], mateDown: ['mateDown', 'A', 0.7], confetti: ['confetti', 'A', 0.7],
  };
  private fx(name: string) {
    if (!this.ctx || !this.master || !this.enabled) return;
    const def = Sfx.FX[name];
    let b = this.fxBufs.get(name);
    if (!b) { const a = renderFx(def[0], def[1]); b = this.ctx.createBuffer(1, a.length, FX_SR); b.copyToChannel(a, 0); this.fxBufs.set(name, b); }
    const src = this.ctx.createBufferSource(); src.buffer = b;
    const g = this.ctx.createGain(); g.gain.value = def[2];
    src.connect(g).connect(this.master); src.start();
  }
  /** alle Effekte vorab berechnen (kein Ruckeln beim ersten Mal) */
  prepareFx() { for (const k of Object.keys(Sfx.FX)) if (!this.fxBufs.has(k) && this.ctx) { const def = Sfx.FX[k], a = renderFx(def[0], def[1]); const b = this.ctx.createBuffer(1, a.length, FX_SR); b.copyToChannel(a, 0); this.fxBufs.set(k, b); } }
  // Treffer und Abschuss: wieder die ursprünglichen Töne
  hit() { if (this.ok()) this.tone(880, 520, 0.06, 0.12, 'triangle'); }
  mateDown() { this.fx('mateDown'); }
  victory() { this.fx('confetti'); }
  pickupKind(kind: string) { if (!this.ok()) return; this.fx(kind === 'armor' || kind === 'armor25' ? 'shield' : kind === 'medkit' || kind === 'bigmed' ? 'medkit' : kind.startsWith('w:') ? 'weapon' : 'medkit'); }
  hurt() { if (this.ok()) { this.tone(180, 90, 0.15, 0.3, 'sawtooth'); } }
  /** leiser, kurzer Klick in den Menüs */
  click() { if (this.ok()) this.tone(1500, 1150, 0.035, 0.06, 'sine'); }
  /** Pass-Boxen: Rütteln und Aufspringen mit Glitzern */
  ui(k: string) {
    if (!this.ok()) return;
    if (k === 'boxShake') { for (let i = 0; i < 6; i++) setTimeout(() => this.tone(260 + i * 30, 220, 0.05, 0.08, 'triangle'), i * 170); }
    else if (k === 'boxOpen') { [660, 880, 1100, 1320, 1760].forEach((f, i) => setTimeout(() => this.tone(f, f * 1.01, 0.32, 0.09, 'sine'), i * 55)); this.tone(180, 90, 0.25, 0.12, 'triangle'); }
    else if (k === 'click') this.click();
  }
  pickup() { if (this.ok()) { this.tone(620, 980, 0.12, 0.2, 'triangle'); } }
  crate() { if (this.ok()) { this.burst(500, 0.7, 0.25, 0.4, 'lowpass'); this.tone(520, 1040, 0.25, 0.18, 'triangle'); } }
  jump() { if (this.ok()) this.burst(500, 0.4, 0.8, 0.35, 'lowpass'); }
  punch(hit: boolean) { if (this.ok()) { this.burst(hit ? 700 : 1400, 1, hit ? 0.12 : 0.08, hit ? 0.5 : 0.18, hit ? 'lowpass' : 'bandpass'); if (hit) this.tone(140, 60, 0.1, 0.3); } }
  step() { if (this.ok()) this.burst(380 + Math.random() * 120, 1.2, 0.06, 0.07, 'lowpass'); }
  zoneWarn() { if (this.ok()) this.tone(520, 380, 0.18, 0.12, 'square'); }
  incoming() { if (this.ok()) { this.tone(700, 1050, 0.25, 0.15, 'triangle'); setTimeout(() => this.ctx && this.enabled && this.tone(1050, 1400, 0.25, 0.15, 'triangle'), 180); } }
  reload() { if (this.ok()) { this.burst(2200, 3, 0.05, 0.12, 'bandpass'); setTimeout(() => this.ctx && this.enabled && this.burst(1600, 3, 0.06, 0.14, 'bandpass'), 220); } }
  private hum: { o: OscillatorNode; g: GainNode } | null = null;
  /** Brummen des Flugzeugs (0 = aus) */
  planeHum(level: number) {
    if (!this.ctx || !this.master) return;
    const c = this.ctx;
    if (!this.hum && level > 0 && this.enabled) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 62;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 260;
      const g = c.createGain();
      g.gain.value = 0;
      o.connect(f).connect(g).connect(this.master);
      o.start();
      this.hum = { o, g };
    }
    if (this.hum) {
      this.hum.g.gain.setTargetAtTime(this.enabled ? level * 0.12 : 0, c.currentTime, 0.2);
      if (level <= 0) {
        const h = this.hum;
        this.hum = null;
        setTimeout(() => { try { h.o.stop(); } catch { /* schon gestoppt */ } }, 800);
      }
    }
  }
  private windN: { src: AudioBufferSourceNode; f: BiquadFilterNode; g: GainNode; lfo: OscillatorNode } | null = null;
  /** Fahrtwind: level 0..1, bright 0..1 (Freifall hell und laut, am Schirm dumpf und leise) */
  wind(level: number, bright: number) {
    if (!this.ctx || !this.master) return;
    const c = this.ctx;
    if (!this.windN && level > 0 && this.enabled) {
      const src = c.createBufferSource();
      src.buffer = this.noise; src.loop = true;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7; f.frequency.value = 500;
      const g = c.createGain(); g.gain.value = 0;
      // langsames Schwanken für Böen
      const lfo = c.createOscillator(); lfo.frequency.value = 0.6;
      const lg = c.createGain(); lg.gain.value = 180;
      lfo.connect(lg).connect(f.frequency);
      src.connect(f).connect(g).connect(this.master);
      src.start(); lfo.start();
      this.windN = { src, f, g, lfo };
    }
    if (this.windN) {
      const t = c.currentTime;
      // Freifall dezenter (vorher 0.55)
      this.windN.g.gain.setTargetAtTime(this.enabled ? level * 0.22 : 0, t, 0.15);
      this.windN.f.frequency.setTargetAtTime(320 + bright * 900, t, 0.2);
      if (level <= 0) {
        const w = this.windN;
        this.windN = null;
        setTimeout(() => { try { w.src.stop(); w.lfo.stop(); } catch { /* schon gestoppt */ } }, 900);
      }
    }
  }
  /** Rauschen beim Absprung (weißer Blitz) */
  dropWhoosh() {
    if (!this.ctx || !this.master || !this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9;
    f.frequency.setValueAtTime(250, t); f.frequency.exponentialRampToValueAtTime(2400, t + 0.6);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, 0, 1);
  }
  /** Fallschirm geht auf: dumpfer Schlag plus flatternder Stoff */
  chuteOpen() {
    if (!this.ctx || !this.master || !this.enabled) return;
    this.burst(260, 0.6, 0.45, 0.9, 'lowpass');
    this.tone(110, 45, 0.35, 0.4);
    for (let i = 0; i < 5; i++) setTimeout(() => this.ctx && this.enabled && this.burst(1300 - i * 120, 2.5, 0.05, 0.22 - i * 0.03, 'bandpass'), 60 + i * 55);
  }
  /** kurzes Ticken für den Countdown */
  tick(urgent: boolean) { if (this.ok()) this.tone(urgent ? 1200 : 900, urgent ? 1100 : 850, 0.05, urgent ? 0.14 : 0.08, 'square'); }
  /** Bestätigung beim Setzen des Landepunkts */
  ping() { if (this.ok()) { this.tone(780, 1180, 0.12, 0.16, 'triangle'); } }
  private music: { nodes: AudioScheduledSourceNode[]; gain: GainNode; timer: number } | null = null;
  /** ruhige, sich wiederholende Hintergrundmusik fürs Menü */
  menuMusic(on: boolean) {
    if (!this.ctx || !this.master) return;
    if (on && this.enabled && !this.music) {
      const c = this.ctx;
      const gain = c.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.07, c.currentTime, 1.5);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      gain.connect(lp).connect(this.master);
      // Akkordfolge: C – Am – F – G, jeweils 3 s
      const chords = [[261.6, 329.6, 392], [220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7]];
      const nodes: AudioScheduledSourceNode[] = [];
      let i = 0;
      const play = () => {
        const t = c.currentTime;
        for (const f of chords[i % chords.length]) {
          const o = c.createOscillator();
          o.type = 'triangle';
          o.frequency.value = f / 2;
          const g = c.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.5, t + 0.6);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
          o.connect(g).connect(gain);
          o.start(t);
          o.stop(t + 3.3);
        }
        // kleine Melodienote obendrauf
        const m = c.createOscillator();
        m.type = 'sine';
        m.frequency.value = chords[i % chords.length][2] * (i % 2 ? 2 : 1.5);
        const mg = c.createGain();
        mg.gain.setValueAtTime(0.0001, t + 1);
        mg.gain.exponentialRampToValueAtTime(0.25, t + 1.1);
        mg.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
        m.connect(mg).connect(gain);
        m.start(t + 1);
        m.stop(t + 2.5);
        i++;
      };
      play();
      const timer = window.setInterval(play, 3000);
      this.music = { nodes, gain, timer };
    } else if ((!on || !this.enabled) && this.music) {
      const mu = this.music;
      this.music = null;
      window.clearInterval(mu.timer);
      mu.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
      setTimeout(() => mu.gain.disconnect(), 1500);
    }
  }
  // ---------- Biom-Atmosphären (leise Schleifen, weich ein- und ausgeblendet) ----------
  private ambBufs = new Map<string, AudioBuffer>();
  private ambNodes = new Map<string, { src: AudioBufferSourceNode; g: GainNode }>();
  private ambQueued = false;
  /** Klang -> Lautstärke (alles leise) */
  static readonly AMB_GAIN: Partial<Record<AmbKind, number>> = { forest: 0.12, beach: 0.11, snow3: 0.08, desert3: 0.09, desert: 0.08, grove5: 0.1, grove6: 0.09, grove8: 0.1 };
  private ambWant: AmbKind | null = null;
  private ambSince = 0;
  private ambCur: AmbKind | null = null;
  /** Klänge im Hintergrund nacheinander berechnen (kein Ruckeln) */
  prepareAmbience() {
    if (this.ambQueued || !this.ctx) return;
    this.ambQueued = true;
    const list = Object.keys(Sfx.AMB_GAIN) as AmbKind[];
    const next = () => {
      const k = list.shift();
      if (!k || !this.ctx) return;
      const a = renderAmbience(k), buf = this.ctx.createBuffer(2, a.L.length, AMB_SR);
      buf.copyToChannel(a.L, 0); buf.copyToChannel(a.R, 1);
      this.ambBufs.set(k, buf);
      setTimeout(next, 400);
    };
    setTimeout(next, 1500);
  }
  /** gewünschter Klang an der Spielerposition (oder null): wechselt erst nach kurzer Zeit, langsam übergeblendet */
  ambience(want: AmbKind | null) {
    if (!this.ctx || !this.master) return;
    this.prepareAmbience();
    if (!this.enabled) want = null;
    const now = this.ctx.currentTime;
    if (want !== this.ambWant) { this.ambWant = want; this.ambSince = now; }
    // erst wechseln, wenn man ~1,5 s im neuen Bereich ist (kein Hin und Her an Grenzen), Stille sofort beim Menü
    const target = now - this.ambSince > 1.5 || want === null && !this.ambCur ? this.ambWant : this.ambCur;
    if (target && !this.ambBufs.has(target)) return;
    if (target === this.ambCur && (!target || this.ambNodes.has(target))) return;
    this.ambCur = target;
    for (const [k, n] of this.ambNodes) {
      if (k === target) continue;
      n.g.gain.setTargetAtTime(0, now, 1.0);
      this.ambNodes.delete(k);
      setTimeout(() => { try { n.src.stop(); } catch { /* schon gestoppt */ } n.g.disconnect(); }, 7000);
    }
    if (target) {
      const buf = this.ambBufs.get(target)!;
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const g = this.ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(Sfx.AMB_GAIN[target] ?? 0.15, now, 1.0);
      src.connect(g).connect(this.master);
      src.start(now, Math.random() * buf.duration);
      this.ambNodes.set(target, { src, g });
    }
  }
  // ---------- Geräusche aus Objekten (Fluss, Wasserfall, Brunnen, Feuer) ----------
  private spotN = new Map<SpotKind, { g: GainNode; pan: StereoPannerNode }>();
  private oneBufs = new Map<string, AudioBuffer>();
  private oneLast = new Map<string, number>();
  /** Hörweite und Lautstärke je Geräusch (Weltabstand) */
  static readonly SPOT: Record<SpotKind, { range: number; gain: number }> = { stream: { range: 450, gain: 0.06 }, falls: { range: 1100, gain: 0.15 }, fountain: { range: 500, gain: 0.06 }, fire: { range: 340, gain: 0.08 }, surf: { range: 600, gain: 0.05 } };
  spots(list: { k: SpotKind; d: number; dx: number }[]) {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const best = new Map<SpotKind, { d: number; dx: number }>();
    for (const s of list) { const b = best.get(s.k); if (!b || s.d < b.d) best.set(s.k, s); }
    for (const k of Object.keys(Sfx.SPOT) as SpotKind[]) {
      const cfg = Sfx.SPOT[k], s = best.get(k);
      const vol = this.enabled && s ? cfg.gain * Math.pow(Math.max(0, 1 - s.d / cfg.range), 2) : 0;
      let n = this.spotN.get(k);
      if (!n && vol > 0.001) {
        const a = renderSpot(k), buf = this.ctx.createBuffer(1, a.length, AMB_SR); buf.copyToChannel(a, 0);
        const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        const g = this.ctx.createGain(); g.gain.value = 0;
        const pan = this.ctx.createStereoPanner();
        src.connect(g).connect(pan).connect(this.master); src.start(now, Math.random() * buf.duration);
        n = { g, pan }; this.spotN.set(k, n);
      }
      if (n) { n.g.gain.setTargetAtTime(vol, now, 0.3); if (s) n.pan.pan.setTargetAtTime(Math.max(-0.7, Math.min(0.7, s.dx / 600)), now, 0.3); }
    }
  }
  /** gelegentlicher Klang an einem Ort (z. B. Tempelglocke alle ~22 s), nur in Hörweite */
  spotOnce(kind: 'gong' | 'clack', d: number, dx: number, every: number) {
    if (!this.ctx || !this.master || !this.enabled) return;
    const range = kind === 'gong' ? 1800 : 450, now = this.ctx.currentTime;
    if (d > range || now - (this.oneLast.get(kind) ?? -99) < every) return;
    this.oneLast.set(kind, now);
    let buf = this.oneBufs.get(kind);
    if (!buf) { const a = renderOneShot(kind); buf = this.ctx.createBuffer(1, a.length, AMB_SR); buf.copyToChannel(a, 0); this.oneBufs.set(kind, buf); }
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = (kind === 'gong' ? 0.12 : 0.06) * Math.pow(1 - d / range, 2);
    const pan = this.ctx.createStereoPanner(); pan.pan.value = Math.max(-0.7, Math.min(0.7, dx / 600));
    src.connect(g).connect(pan).connect(this.master); src.start(now);
  }
  kill() { if (this.ok()) { this.tone(660, 660, 0.08, 0.2, 'square'); setTimeout(() => this.ctx && this.enabled && this.tone(990, 990, 0.12, 0.2, 'square'), 90); } }
}
