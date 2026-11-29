import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** Pass-Boxen: 3D-Box je Seltenheit, kleine Vorschaubilder und die Öffnen-Animation */
export const BOX_RARITY = [
  { name: 'Gewöhnlich', body: 0x7d8796, trim: 0xc9d1dc, glow: 0xdfe8f5 },
  { name: 'Selten', body: 0x2f6fd6, trim: 0x9fd0ff, glow: 0x6fb8ff },
  { name: 'Episch', body: 0x7a3fd1, trim: 0xd6a8ff, glow: 0xc07bff },
  { name: 'Legendär', body: 0xe0a11a, trim: 0xfff0a8, glow: 0xffd24a },
];
/** Seltenheit der Sache (1..5) -> Box (0..3) */
export const boxOf = (rarity: number) => Math.max(0, Math.min(3, rarity - 2 + (rarity <= 1 ? 1 : 0)));

const rb = new RoundedBoxGeometry(1, 1, 1, 5, 0.12);
const starGeo = (() => {
  const s = new THREE.Shape();
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 0.09 : 0.2; if (k) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  return new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false });
})();
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();

interface BoxModel { group: THREE.Group; lid: THREE.Group; beam: THREE.Mesh; halo: THREE.Sprite; mats: THREE.Material[] }
function buildBox(i: number, grad: THREE.Texture): BoxModel {
  const R = BOX_RARITY[i], g = new THREE.Group();
  const toon = (c: number) => new THREE.MeshToonMaterial({ color: c, gradientMap: grad });
  const bm = toon(R.body), tm = toon(R.trim), em = new THREE.MeshBasicMaterial({ color: R.glow });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, p: THREE.Object3D = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); p.add(o); return o; };
  add(rb, bm, 0, 0.42, 0, 1.3, 0.84, 1.0);
  for (const x of [-0.6, 0.6]) add(rb, tm, x, 0.42, 0, 0.14, 0.88, 1.04);
  add(rb, em, 0, 0.83, 0, 1.32, 0.05, 1.02);
  add(new THREE.CircleGeometry(0.26, 32), tm, 0, 0.45, 0.505, 1, 1, 1);
  const st = new THREE.Mesh(starGeo, em); st.position.set(0, 0.45, 0.51); st.rotation.z = Math.PI; g.add(st);
  const lid = new THREE.Group(); lid.position.set(0, 0.86, -0.5); g.add(lid);
  add(rb, bm, 0, 0.17, 0.5, 1.34, 0.34, 1.04, lid);
  for (const x of [-0.6, 0.6]) add(rb, tm, x, 0.17, 0.5, 0.15, 0.38, 1.08, lid);
  add(rb, tm, 0, 0.36, 0.5, 0.5, 0.06, 0.5, lid);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 2.6, 24, 1, true), new THREE.MeshBasicMaterial({ color: R.glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.y = 2.1; g.add(beam);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: R.glow, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.position.y = 1.1; g.add(halo);
  return { group: g, lid, beam, halo, mats: [bm, tm, em, beam.material as THREE.Material, halo.material] };
}

let thumbR: THREE.WebGLRenderer | null = null;
const thumbCache = new Map<number, string>();
let gradient: THREE.DataTexture | null = null;
const grad = () => {
  if (!gradient) { gradient = new THREE.DataTexture(new Uint8Array([120, 190, 255]), 3, 1, THREE.RedFormat); gradient.minFilter = gradient.magFilter = THREE.NearestFilter; gradient.needsUpdate = true; }
  return gradient;
};
const lights = (s: THREE.Scene) => { s.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.8)); const d = new THREE.DirectionalLight(0xfff3dc, 2.4); d.position.set(3, 6, 5); s.add(d); };

/** kleines Bild einer Box (für die Pass-Leiste) */
export function boxThumb(i: number): string {
  const hit = thumbCache.get(i);
  if (hit) return hit;
  try {
    if (!thumbR) { thumbR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); thumbR.setSize(160, 160, false); }
    const sc = new THREE.Scene(); lights(sc);
    const m = buildBox(i, grad()); sc.add(m.group);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50); cam.position.set(2.2, 2.3, 4.4); cam.lookAt(0, 0.6, 0);
    thumbR.render(sc, cam);
    const url = thumbR.domElement.toDataURL('image/png');
    m.mats.forEach((x) => x.dispose());
    thumbCache.set(i, url);
    return url;
  } catch { return ''; }
}

/**
 * Öffnen-Animation: Box fällt sanft herein, wackelt mit wachsendem Leuchten, springt mit Lichtstrahl auf,
 * dann erscheint die Belohnung als Karte. Antippen beschleunigt.
 */
export class BoxOpener {
  el: HTMLElement;
  private r: THREE.WebGLRenderer | null = null;
  private raf = 0;
  constructor(private onSound: (k: 'shake' | 'open') => void = () => {}) {
    const d = document.createElement('div');
    d.className = 'boxopen hidden';
    d.innerHTML = `<canvas class="bo-cv"></canvas><div class="bo-card"><div class="bo-img"></div><small class="bo-type"></small><b class="bo-name"></b><span class="bo-r"></span><button class="btn bo-ok">SUPER!</button></div><div class="bo-hint">Tippen zum Öffnen</div>`;
    this.el = d;
  }

  open(boxIdx: number, reward: { name: string; type: string; rarity: string; color: string; img?: string; css?: string; frame?: string }, done: () => void) {
    const d = this.el, cv = d.querySelector('.bo-cv') as HTMLCanvasElement;
    d.classList.remove('hidden', 'revealed');
    d.style.setProperty('--glow', '#' + BOX_RARITY[boxIdx].glow.toString(16).padStart(6, '0'));
    if (!this.r) this.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    const r = this.r;
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const sc = new THREE.Scene(); lights(sc);
    const m = buildBox(boxIdx, grad()); sc.add(m.group);
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    const card = d.querySelector('.bo-card') as HTMLElement;
    const img = card.querySelector('.bo-img') as HTMLElement;
    img.innerHTML = reward.img ? `<img alt="" src="${reward.img}"${reward.frame ? ` style="border:${reward.frame};border-radius:50%"` : ''}>` : '';
    img.style.background = reward.css ?? '';
    card.querySelector('.bo-type')!.textContent = reward.type;
    card.querySelector('.bo-name')!.textContent = reward.name;
    const rr = card.querySelector('.bo-r') as HTMLElement;
    rr.textContent = reward.rarity; rr.style.background = reward.color;
    let t = 0, last = performance.now(), opened = false, soundShake = false;
    const SHAKE = 1.6, POP = 2.3;
    const skip = () => { if (t < SHAKE) t = SHAKE; };
    cv.onclick = skip;
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
      const w = cv.clientWidth || 400, h = cv.clientHeight || 400;
      if (cv.width !== Math.round(w * r.getPixelRatio())) { r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
      cam.position.set(0, 2.2, 5.6); cam.lookAt(0, 0.85, 0);
      const g = m.group;
      // hereinfallen (weich), dann wackeln mit steigender Stärke, dann aufspringen
      const fall = Math.min(1, t / 0.45), ease = 1 - Math.pow(1 - fall, 3);
      g.position.y = (1 - ease) * 3;
      g.rotation.y = -0.45 + Math.sin(t * 0.8) * 0.05;
      if (t > 0.5 && t < SHAKE) {
        if (!soundShake) { soundShake = true; this.onSound('shake'); }
        const k = (t - 0.5) / (SHAKE - 0.5);
        g.rotation.z = Math.sin(t * 38) * 0.06 * k;
        g.scale.setScalar(1 + k * 0.05);
        (m.halo.material as THREE.SpriteMaterial).opacity = k * 0.5; m.halo.scale.setScalar(1.6 + k);
      } else g.rotation.z = 0;
      if (t >= SHAKE) {
        if (!opened) { opened = true; this.onSound('open'); }
        const k = Math.min(1, (t - SHAKE) / 0.35), e = 1 - Math.pow(1 - k, 3);
        m.lid.rotation.x = -e * 1.9;
        (m.beam.material as THREE.MeshBasicMaterial).opacity = 0.4 * e;
        (m.halo.material as THREE.SpriteMaterial).opacity = 0.5 + 0.5 * e; m.halo.scale.setScalar(2.6 + e * 1.2);
      }
      if (t >= POP && !d.classList.contains('revealed')) d.classList.add('revealed');
      r.render(sc, cam);
      this.raf = requestAnimationFrame(loop);
    };
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(loop);
    const ok = card.querySelector('.bo-ok') as HTMLButtonElement;
    ok.onclick = () => {
      cancelAnimationFrame(this.raf);
      m.mats.forEach((x) => x.dispose());
      d.classList.add('hidden');
      done();
    };
  }
}
