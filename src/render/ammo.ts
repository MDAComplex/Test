import * as THREE from 'three';
import type { AmmoType } from '../weapons';

/** Munitionsmodelle am Boden (Größe wie im Konzeptbild, Unterkante bei y = 0) */
const geo = {
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cone: new THREE.ConeGeometry(1, 1, 14),
  box: new THREE.BoxGeometry(1, 1, 1),
  dome: new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
};
let mats: Record<string, THREE.MeshToonMaterial> | null = null;
function mat(grad: THREE.Texture) {
  if (!mats) {
    const t = (c: number) => new THREE.MeshToonMaterial({ color: c, gradientMap: grad });
    mats = {
      brass: t(0xe0b04a), brassD: t(0xb8862e), copper: t(0xd27a3a), dark: t(0x2b2f38),
      yellow: t(0xffd23f), green: t(0x43c463), olive: t(0x8a6a3a), red: t(0xe2433a), redD: t(0xc0372f),
      blue: t(0x3d8cf0), blueD: t(0x1d4fa8), steel: t(0x8d95a3), fin: t(0x5b6370),
    };
  }
  return mats;
}

export function buildAmmo(type: AmmoType, grad: THREE.Texture): THREE.Group {
  const m = mat(grad);
  const g = new THREE.Group();
  const add = (p: THREE.Object3D, gm: THREE.BufferGeometry, mt: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const o = new THREE.Mesh(gm, mt); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; p.add(o); return o;
  };
  const round = (x: number, len: number, rad: number, tip: THREE.Material, band?: THREE.Material) => {
    add(g, geo.cyl, m.brass, x, len / 2, 0, rad, len, rad);
    add(g, geo.cyl, m.brassD, x, 0.02, 0, rad * 1.08, 0.04, rad * 1.08);
    if (band) add(g, geo.cyl, band, x, len * 0.78, 0, rad * 1.04, len * 0.12, rad * 1.04);
    add(g, geo.cyl, tip, x, len + rad * 0.5, 0, rad * 0.92, rad, rad * 0.92);
    add(g, geo.dome, tip, x, len + rad, 0, rad * 0.92, rad * 1.1, rad * 0.92);
  };
  if (type === 'light') for (let i = 0; i < 4; i++) round(-0.24 + i * 0.16, 0.26, 0.055, m.copper, m.yellow);
  else if (type === 'medium') for (let i = 0; i < 3; i++) round(-0.2 + i * 0.2, 0.42, 0.065, m.olive, m.green);
  else if (type === 'heavy') for (let i = 0; i < 2; i++) round(-0.12 + i * 0.24, 0.62, 0.06, m.blue, m.blueD);
  else if (type === 'shells') {
    for (let i = 0; i < 3; i++) {
      const x = -0.24 + i * 0.24;
      add(g, geo.cyl, m.red, x, 0.18, 0, 0.1, 0.36, 0.1);
      add(g, geo.cyl, m.brass, x, 0.05, 0, 0.105, 0.1, 0.105);
      add(g, geo.cyl, m.redD, x, 0.37, 0, 0.095, 0.02, 0.095);
    }
  } else {
    // liegende Rakete
    const b = new THREE.Group(); b.rotation.z = -Math.PI / 2; b.position.set(-0.45, 0.13, 0); g.add(b);
    add(b, geo.cyl, m.steel, 0, 0.35, 0, 0.11, 0.6, 0.11);
    add(b, geo.cone, m.red, 0, 0.78, 0, 0.11, 0.26, 0.11);
    add(b, geo.cyl, m.dark, 0, 0.04, 0, 0.09, 0.08, 0.09);
    add(b, geo.cyl, m.yellow, 0, 0.55, 0, 0.115, 0.04, 0.115);
    for (let k = 0; k < 4; k++) {
      const f = add(b, geo.box, m.fin, Math.cos(k * Math.PI / 2) * 0.13, 0.12, Math.sin(k * Math.PI / 2) * 0.13, 0.03, 0.18, 0.1);
      f.rotation.y = -k * Math.PI / 2;
    }
    g.scale.setScalar(1.15);
  }
  return g;
}
