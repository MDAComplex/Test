import * as THREE from 'three';

/**
 * Zusätzliche Outfits und Accessoires (Saison-Pass): Farben der Grundkleidung plus Verzierungen
 * an Kopf, Oberkörper, Beinen und Armen. Kopf: +x = Gesicht, Radius ca. 0,35 (vor der Kopfskalierung).
 * Oberkörper: vorne +x, Schultern bei y ≈ 0,5, Breite z ≈ ±0,36.
 */
export type ExtraOutfit = 'ninja' | 'pirat' | 'samurai' | 'feuerwehr' | 'ritter' | 'taucher' | 'cowboy' | 'bauer' | 'pinguin' | 'roboter';
export type Accessory = 'none' | 'kappe' | 'brille' | 'rucksack' | 'kopfhoerer';

export const EXTRA_OUTFITS: { id: ExtraOutfit; name: string; rarity: number }[] = [
  { id: 'ninja', name: 'Ninja', rarity: 3 }, { id: 'pirat', name: 'Pirat', rarity: 3 }, { id: 'samurai', name: 'Samurai', rarity: 4 },
  { id: 'feuerwehr', name: 'Feuerwehr', rarity: 3 }, { id: 'ritter', name: 'Ritter', rarity: 4 }, { id: 'taucher', name: 'Taucher', rarity: 3 },
  { id: 'cowboy', name: 'Cowboy', rarity: 2 }, { id: 'bauer', name: 'Bauer', rarity: 2 }, { id: 'pinguin', name: 'Pinguin', rarity: 5 }, { id: 'roboter', name: 'Roboter', rarity: 5 },
];
export const ACCESSORIES: { id: Accessory; name: string; rarity: number }[] = [
  { id: 'none', name: 'Keins', rarity: 1 }, { id: 'kappe', name: 'Kappe', rarity: 2 }, { id: 'brille', name: 'Sonnenbrille', rarity: 2 },
  { id: 'rucksack', name: 'Rucksack', rarity: 3 }, { id: 'kopfhoerer', name: 'Kopfhörer', rarity: 3 },
];

export interface OutfitColors { shirt: number; shirtDark: number; pants: number; shoe: number; sole: number; belt: number; forearm?: number; hand?: number; neck?: number }
export interface OutfitSpec {
  colors: OutfitColors;
  /** Haare bzw. Gesicht werden vom Kostüm ersetzt */
  hideHair?: boolean;
  hideFace?: boolean;
}

export const OUTFIT_SPECS: Record<ExtraOutfit, OutfitSpec> = {
  ninja: { colors: { shirt: 0x23242c, shirtDark: 0x17181e, pants: 0x23242c, shoe: 0x15161b, sole: 0x0e0e12, belt: 0xc8343a, forearm: 0x23242c, hand: 0x23242c }, hideHair: true },
  pirat: { colors: { shirt: 0xf1ede4, shirtDark: 0xb63a3a, pants: 0x3b2f2a, shoe: 0x1c1714, sole: 0x0f0c0a, belt: 0x5a3a22 } },
  samurai: { colors: { shirt: 0x8a2433, shirtDark: 0x5e1722, pants: 0x2a2b36, shoe: 0x2b2420, sole: 0x17130f, belt: 0xd9a63a }, hideHair: true },
  feuerwehr: { colors: { shirt: 0xc79a2a, shirtDark: 0x8e6c18, pants: 0xc79a2a, shoe: 0x17171b, sole: 0x0e0e12, belt: 0x2a2a30, forearm: 0xc79a2a, hand: 0x2a2a30 }, hideHair: true },
  ritter: { colors: { shirt: 0xa9b0bb, shirtDark: 0x7d8490, pants: 0x9aa1ac, shoe: 0x6c727c, sole: 0x4a4f57, belt: 0x5a3a22, forearm: 0xa9b0bb, hand: 0x7d8490, neck: 0x7d8490 }, hideHair: true, hideFace: true },
  taucher: { colors: { shirt: 0x1d2230, shirtDark: 0x2d74d6, pants: 0x1d2230, shoe: 0xff7a1a, sole: 0x1d2230, belt: 0x2d74d6, forearm: 0x1d2230, hand: 0x1d2230 } },
  cowboy: { colors: { shirt: 0xb04a3a, shirtDark: 0x7a3326, pants: 0x3d5480, shoe: 0x6a4024, sole: 0x3a2412, belt: 0x6a4024 } },
  bauer: { colors: { shirt: 0xd0503f, shirtDark: 0x8e3127, pants: 0x3c5a8a, shoe: 0x5a3c24, sole: 0x2e1f12, belt: 0x3c5a8a } },
  pinguin: { colors: { shirt: 0x1d2230, shirtDark: 0x1d2230, pants: 0x1d2230, shoe: 0xff9a1e, sole: 0xe57e10, belt: 0x1d2230, forearm: 0x1d2230, hand: 0x1d2230, neck: 0x1d2230 }, hideHair: true, hideFace: true },
  roboter: { colors: { shirt: 0xa7b0bd, shirtDark: 0x6f7886, pants: 0x8a93a1, shoe: 0x4b525e, sole: 0x2c3038, belt: 0x4b525e, forearm: 0xa7b0bd, hand: 0x4b525e, neck: 0x4b525e }, hideHair: true, hideFace: true },
};

export const isExtraOutfit = (o: string): o is ExtraOutfit => o in OUTFIT_SPECS;

type Mk = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => THREE.Mesh;
interface Geo { sphere: THREE.BufferGeometry; hemi: THREE.BufferGeometry; box: THREE.BufferGeometry; cyl: THREE.BufferGeometry; ring: THREE.BufferGeometry; cone: THREE.BufferGeometry; capsule: THREE.BufferGeometry }
export interface DecoCtx { mk: Mk; G: Geo; toon: (c: number) => THREE.MeshToonMaterial; man: boolean; skin: THREE.Material }

/** dünner Bügel (Halbkreis) für Kopfhörer */
const ARC = new THREE.TorusGeometry(1, 0.06, 8, 28, Math.PI);

const eyes = (c: DecoCtx, head: THREE.Object3D, x: number, col = 0x1c1c22, s = 1) => {
  for (const z of [0.12, -0.12]) c.mk(head, c.G.sphere, c.toon(col), x, 0.0, z, 0.04 * s, 0.072 * s, 0.045 * s);
};

export function decorateHead(o: ExtraOutfit, c: DecoCtx, head: THREE.Object3D) {
  const { mk, G, toon } = c;
  switch (o) {
    case 'ninja': {
      // Kapuze, Augenschlitz, rotes Stirnband mit Bändern
      mk(head, G.sphere, toon(0x23242c), 0, 0.01, 0, 0.375, 0.385, 0.375);
      mk(head, G.box, c.skin, 0.3, 0.01, 0, 0.1, 0.13, 0.46);
      eyes(c, head, 0.355);
      mk(head, G.cyl, toon(0xc8343a), 0, 0.17, 0, 0.392, 0.075, 0.392);
      for (const z of [0.06, -0.06]) mk(head, G.box, toon(0xc8343a), -0.42, 0.08, z, 0.16, 0.035, 0.05).rotation.set(z > 0 ? 0.3 : -0.3, 0, 0.5);
      break;
    }
    case 'pirat': {
      // Dreispitz mit Goldrand und Augenklappe
      const hat = toon(0x1d1b20), gold = toon(0xe0b13a);
      mk(head, G.cyl, hat, -0.02, 0.3, 0, 0.42, 0.05, 0.42);
      mk(head, G.cyl, gold, -0.02, 0.33, 0, 0.43, 0.012, 0.43);
      mk(head, G.sphere, hat, -0.03, 0.38, 0, 0.27, 0.2, 0.27);
      for (const a of [0, 2.1, -2.1]) { const m = mk(head, G.box, hat, Math.cos(a) * 0.3, 0.37, Math.sin(a) * 0.3, 0.06, 0.14, 0.34); m.rotation.y = -a; }
      mk(head, G.box, toon(0x111114), 0.33, 0.04, 0.12, 0.03, 0.11, 0.1);
      mk(head, G.box, toon(0x111114), 0.12, 0.13, 0, 0.02, 0.02, 0.62).rotation.z = 0.25;
      break;
    }
    case 'samurai': {
      // Helm mit Nackenschutz und goldenem Halbmond
      const red = toon(0x8a2433), dk = toon(0x2a2b36), gold = toon(0xd9a63a);
      mk(head, G.hemi, dk, -0.02, 0.05, 0, 0.4, 0.4, 0.4);
      mk(head, G.cyl, red, -0.06, -0.02, 0, 0.41, 0.07, 0.41);
      for (const z of [0.36, -0.36]) mk(head, G.box, red, -0.05, -0.04, z, 0.26, 0.16, 0.04).rotation.x = z > 0 ? -0.35 : 0.35;
      const moon = mk(head, G.ring, gold, 0.3, 0.4, 0, 0.11, 0.11, 0.06);
      moon.rotation.y = Math.PI / 2;
      mk(head, G.sphere, gold, 0.36, 0.26, 0, 0.05, 0.05, 0.05);
      break;
    }
    case 'feuerwehr': {
      // roter Helm mit Krempe hinten und Schild vorne
      const red = toon(0xd23a2e);
      mk(head, G.hemi, red, -0.02, 0.06, 0, 0.4, 0.42, 0.4);
      mk(head, G.cyl, red, -0.06, 0.06, 0, 0.47, 0.03, 0.44);
      mk(head, G.box, toon(0xf2d34a), 0.36, 0.28, 0, 0.03, 0.16, 0.14);
      mk(head, G.box, red, 0.0, 0.47, 0, 0.42, 0.05, 0.06);
      break;
    }
    case 'ritter': {
      // Topfhelm mit Sehschlitz und Federbusch
      const steel = toon(0xa9b0bb), dark = toon(0x2b2f37);
      mk(head, G.cyl, steel, 0, 0.0, 0, 0.37, 0.72, 0.37);
      mk(head, G.sphere, steel, 0, 0.36, 0, 0.37, 0.14, 0.37);
      mk(head, G.box, dark, 0.36, 0.06, 0, 0.03, 0.05, 0.42);
      mk(head, G.box, dark, 0.36, -0.12, 0, 0.03, 0.18, 0.03);
      for (const z of [-0.12, -0.06, 0, 0.06, 0.12]) mk(head, G.sphere, dark, 0.37, -0.2, z, 0.012, 0.012, 0.012);
      const plume = toon(0x3d6fd6);
      for (let i = 0; i < 4; i++) mk(head, G.sphere, plume, -0.05 - i * 0.09, 0.5 + Math.sin(i) * 0.04 - i * 0.02, 0, 0.08, 0.08, 0.06);
      break;
    }
    case 'taucher': {
      // Taucherbrille mit Schnorchel
      const frame = toon(0x2d74d6), glass = toon(0x9fe0ff);
      mk(head, G.cyl, toon(0x1d2230), 0, 0.05, 0, 0.385, 0.07, 0.385);
      mk(head, G.box, frame, 0.31, 0.04, 0, 0.08, 0.17, 0.42);
      mk(head, G.box, glass, 0.35, 0.04, 0, 0.02, 0.12, 0.36);
      mk(head, G.cyl, toon(0xff7a1a), 0.1, 0.25, -0.36, 0.035, 0.42, 0.035);
      mk(head, G.cyl, toon(0xff7a1a), 0.18, 0.47, -0.36, 0.05, 0.05, 0.05);
      break;
    }
    case 'cowboy': {
      // breiter Hut mit Band
      const hat = toon(0x7a4a26);
      mk(head, G.cyl, hat, -0.02, 0.3, 0, 0.56, 0.03, 0.56);
      mk(head, G.cyl, hat, -0.03, 0.43, 0, 0.27, 0.24, 0.28);
      mk(head, G.cyl, toon(0x2a1a10), -0.03, 0.34, 0, 0.275, 0.05, 0.285);
      for (const z of [0.5, -0.5]) mk(head, G.box, hat, -0.02, 0.34, z * 0.95, 0.4, 0.05, 0.1).rotation.x = z > 0 ? 0.35 : -0.35;
      break;
    }
    case 'bauer': {
      // Strohhut
      const straw = toon(0xe8c56a);
      mk(head, G.cyl, straw, -0.02, 0.3, 0, 0.55, 0.025, 0.55);
      mk(head, G.cyl, straw, -0.03, 0.4, 0, 0.27, 0.2, 0.27);
      mk(head, G.cyl, toon(0xc0463a), -0.03, 0.33, 0, 0.275, 0.04, 0.275);
      break;
    }
    case 'pinguin': {
      // runder Pinguinkopf: weißes Gesicht, orange Schnabel, große Augen
      mk(head, G.sphere, toon(0x1d2230), 0, 0.02, 0, 0.38, 0.39, 0.38);
      mk(head, G.sphere, toon(0xffffff), 0.17, -0.03, 0, 0.24, 0.27, 0.3);
      for (const z of [0.11, -0.11]) {
        mk(head, G.sphere, toon(0xffffff), 0.34, 0.06, z, 0.05, 0.08, 0.07);
        mk(head, G.sphere, toon(0x111114), 0.38, 0.06, z, 0.03, 0.05, 0.04);
      }
      mk(head, G.cone, toon(0xff9a1e), 0.44, -0.07, 0, 0.07, 0.14, 0.09).rotation.z = -Math.PI / 2;
      for (const z of [0.2, -0.2]) mk(head, G.sphere, toon(0xff8fb0), 0.33, -0.08, z, 0.03, 0.03, 0.04);
      break;
    }
    case 'roboter': {
      // Würfelkopf mit Leucht-Visier und Antenne
      const metal = toon(0xa7b0bd), dk = toon(0x2c3038), glow = new THREE.MeshBasicMaterial({ color: 0x5fe8ff });
      mk(head, G.box, metal, 0, 0.0, 0, 0.66, 0.6, 0.66);
      mk(head, G.box, dk, 0.32, 0.03, 0, 0.04, 0.2, 0.5);
      for (const z of [0.12, -0.12]) mk(head, G.box, glow, 0.345, 0.03, z, 0.02, 0.08, 0.12);
      mk(head, G.box, dk, 0.33, -0.17, 0, 0.02, 0.04, 0.24);
      for (const z of [0.34, -0.34]) mk(head, G.cyl, dk, 0, 0, z, 0.1, 0.05, 0.1).rotation.x = Math.PI / 2;
      mk(head, G.cyl, dk, 0, 0.38, 0, 0.02, 0.18, 0.02);
      mk(head, G.sphere, new THREE.MeshBasicMaterial({ color: 0xff5a4e }), 0, 0.49, 0, 0.05, 0.05, 0.05);
      break;
    }
  }
}

export function decorateTorso(o: ExtraOutfit, c: DecoCtx, torso: THREE.Object3D) {
  const { mk, G, toon } = c;
  const w = c.man ? 1 : 0.9;
  switch (o) {
    case 'ninja':
      mk(torso, G.box, toon(0x17181e), 0.2, 0.36, 0.06, 0.04, 0.36, 0.06).rotation.x = 0.6;
      break;
    case 'pirat': {
      // offene Weste, rote Schärpe, goldene Knöpfe
      const vest = toon(0x5a2a2a);
      for (const z of [0.17, -0.17]) mk(torso, G.box, vest, 0.08, 0.32, z * w, 0.38, 0.5, 0.12);
      mk(torso, G.cyl, toon(0xb63a3a), 0, 0.06, 0, 0.26 * w, 0.1, 0.36 * w);
      for (const y of [0.42, 0.3]) for (const z of [0.1, -0.1]) mk(torso, G.sphere, toon(0xe0b13a), 0.23, y, z * w, 0.02, 0.02, 0.02);
      break;
    }
    case 'samurai': {
      // Brustpanzer aus Lamellen mit Goldschnüren
      const red = toon(0x8a2433), gold = toon(0xd9a63a);
      for (let i = 0; i < 4; i++) mk(torso, G.box, red, 0.2, 0.42 - i * 0.1, 0, 0.08, 0.085, 0.4 * w);
      for (let i = 0; i < 4; i++) mk(torso, G.box, gold, 0.245, 0.42 - i * 0.1, 0, 0.01, 0.012, 0.38 * w);
      break;
    }
    case 'feuerwehr': {
      // Reflexstreifen und Verschluss
      const refl = toon(0xe9ecef), yel = toon(0xf2d34a);
      mk(torso, G.cyl, refl, 0, 0.18, 0, 0.255 * w, 0.05, 0.37 * w);
      mk(torso, G.cyl, yel, 0, 0.12, 0, 0.255 * w, 0.025, 0.37 * w);
      mk(torso, G.box, toon(0x8e6c18), 0.24, 0.32, 0, 0.02, 0.5, 0.04);
      break;
    }
    case 'ritter': {
      // Wappenrock mit goldenem Kreuz
      const blue = toon(0x2f5fc0), gold = toon(0xe0b13a);
      mk(torso, G.box, blue, 0.2, 0.25, 0, 0.1, 0.6, 0.36 * w);
      mk(torso, G.box, gold, 0.255, 0.32, 0, 0.01, 0.26, 0.05);
      mk(torso, G.box, gold, 0.255, 0.36, 0, 0.01, 0.05, 0.2);
      for (const z of [0.32, -0.32]) mk(torso, G.sphere, toon(0x8d949f), 0, 0.55, z * w, 0.13, 0.1, 0.13);
      break;
    }
    case 'taucher': {
      // Sauerstoffflasche auf dem Rücken, blaue Streifen
      const tank = toon(0xf2d34a);
      mk(torso, G.capsule, tank, -0.3, 0.36, 0.08, 0.08, 0.18, 0.08);
      mk(torso, G.capsule, tank, -0.3, 0.36, -0.08, 0.08, 0.18, 0.08);
      for (const z of [0.15, -0.15]) mk(torso, G.box, toon(0x2d74d6), 0.22, 0.3, z * w, 0.03, 0.5, 0.04);
      break;
    }
    case 'cowboy': {
      // Lederweste und rotes Halstuch
      const vest = toon(0x6a4024);
      for (const z of [0.16, -0.16]) mk(torso, G.box, vest, 0.08, 0.32, z * w, 0.38, 0.48, 0.13);
      mk(torso, G.cone, toon(0xc8343a), 0.17, 0.55, 0, 0.12, 0.14, 0.14).rotation.z = Math.PI;
      mk(torso, G.ring, toon(0xc8343a), 0, 0.6, 0, 0.13, 0.13, 0.13).rotation.x = Math.PI / 2;
      break;
    }
    case 'bauer': {
      // Latzhose: Latz vorne und Träger
      const denim = toon(0x3c5a8a);
      mk(torso, G.box, denim, 0.2, 0.25, 0, 0.08, 0.36, 0.26 * w);
      for (const z of [0.12, -0.12]) { mk(torso, G.box, denim, 0.1, 0.48, z * w, 0.4, 0.04, 0.05); mk(torso, G.sphere, toon(0xe0b13a), 0.245, 0.4, z * w, 0.02, 0.02, 0.02); }
      break;
    }
    case 'pinguin':
      // weißer Bauch
      mk(torso, G.sphere, toon(0xffffff), 0.13, 0.3, 0, 0.14, 0.3, 0.27 * w);
      break;
    case 'roboter': {
      // Brustplatte mit Lämpchen
      const dk = toon(0x2c3038);
      mk(torso, G.box, dk, 0.22, 0.35, 0, 0.06, 0.26, 0.28 * w);
      const cols = [0x5fe8ff, 0x7dff8a, 0xff5a4e];
      cols.forEach((col, i) => mk(torso, G.sphere, new THREE.MeshBasicMaterial({ color: col }), 0.255, 0.4, (i - 1) * 0.08, 0.025, 0.025, 0.025));
      mk(torso, G.box, toon(0x5fe8ff), 0.255, 0.28, 0, 0.01, 0.03, 0.18);
      break;
    }
  }
}

export function decorateLeg(o: ExtraOutfit, c: DecoCtx, hip: THREE.Object3D, knee: THREE.Object3D) {
  const { mk, G, toon } = c;
  switch (o) {
    case 'pirat': case 'cowboy':
      mk(knee, G.cyl, toon(o === 'pirat' ? 0x1c1714 : 0x6a4024), 0.02, -0.3, 0, 0.13, 0.17, 0.13); // Stiefelschaft
      break;
    case 'ritter':
      mk(knee, G.sphere, toon(0x8d949f), 0.12, 0, 0, 0.08, 0.08, 0.1); // Kniekachel
      break;
    case 'samurai':
      mk(hip, G.cyl, toon(0x2a2b36), 0, -0.2, 0, 0.17, 0.3, 0.17); // weite Hakama
      break;
    case 'feuerwehr':
      mk(knee, G.cyl, toon(0xe9ecef), 0, -0.12, 0, 0.125, 0.04, 0.125);
      break;
    case 'taucher':
      mk(knee, G.box, toon(0xff7a1a), 0.22, -0.45, 0, 0.32, 0.03, 0.18); // Flossen
      break;
    case 'bauer':
      mk(knee, G.cyl, toon(0x5a3c24), 0.02, -0.3, 0, 0.125, 0.15, 0.125); // Gummistiefel
      break;
  }
  void hip;
}

export function decorateArm(o: ExtraOutfit, c: DecoCtx, shoulder: THREE.Object3D, elbow: THREE.Object3D) {
  const { mk, G, toon } = c;
  switch (o) {
    case 'samurai':
      mk(shoulder, G.box, toon(0x8a2433), 0, -0.05, 0, 0.24, 0.16, 0.2); // Schulterpanzer
      break;
    case 'ritter':
      mk(shoulder, G.sphere, toon(0x8d949f), 0, -0.02, 0, 0.14, 0.12, 0.14);
      break;
    case 'feuerwehr':
      mk(elbow, G.cyl, toon(0xe9ecef), 0, -0.1, 0, 0.1, 0.04, 0.1);
      break;
    case 'pinguin':
      mk(shoulder, G.capsule, toon(0x1d2230), 0, -0.25, 0, 0.09, 0.2, 0.04); // Flossen-Flügel
      break;
  }
  void elbow;
}

/** Accessoires: Kappe/Brille/Kopfhörer am Kopf, Rucksack am Rücken */
export function decorateAccessory(a: Accessory, c: DecoCtx, head: THREE.Object3D, torso: THREE.Object3D, headFree: boolean) {
  const { mk, G, toon } = c;
  if (a === 'rucksack') {
    const bag = toon(0x2f8a5a);
    mk(torso, G.box, bag, -0.3, 0.32, 0, 0.18, 0.38, 0.32);
    mk(torso, G.box, toon(0x236a44), -0.4, 0.24, 0, 0.04, 0.16, 0.24);
    for (const z of [0.12, -0.12]) mk(torso, G.box, toon(0x1d1d22), 0.0, 0.42, z, 0.48, 0.035, 0.04);
    return;
  }
  if (!headFree) return;
  if (a === 'kappe') {
    const cap = toon(0xd23a2e);
    mk(head, G.hemi, cap, -0.02, 0.06, 0, 0.415, 0.41, 0.415).rotation.z = 0.12;
    mk(head, G.cyl, cap, 0.3, 0.2, 0, 0.22, 0.025, 0.28).rotation.z = -0.15;
    mk(head, G.sphere, toon(0xffffff), -0.04, 0.46, 0, 0.04, 0.03, 0.04);
  } else if (a === 'brille') {
    const fr = toon(0x111114), gl = toon(0x203048);
    for (const z of [0.12, -0.12]) mk(head, G.box, gl, 0.33, 0.02, z, 0.03, 0.11, 0.15);
    mk(head, G.box, fr, 0.34, 0.06, 0, 0.02, 0.025, 0.42);
    for (const z of [0.25, -0.25]) mk(head, G.box, fr, 0.18, 0.05, z * 1.05, 0.3, 0.02, 0.02);
  } else if (a === 'kopfhoerer') {
    const band = toon(0x1d1d22), pad = toon(0xff5a8a);
    const arc = mk(head, ARC, band, 0, 0.02, 0, 0.42, 0.42, 0.42);
    arc.rotation.y = Math.PI / 2;
    for (const z of [0.36, -0.36]) mk(head, G.cyl, pad, 0, 0, z, 0.12, 0.08, 0.12).rotation.x = Math.PI / 2;
  }
}
