import type { Accessory } from '../render/outfits';
import * as THREE from 'three';
import { ChuteDesign, WHITE_CHUTE } from '../chute';
import { buildCharacter, buildChute, animateRig, makeToon, CharKind, ChuteKind, Outfit, HairStyle } from '../render/character';
import { animateEmote, EmoteId } from '../render/emotes';
import { buildGun } from '../render/guns';
import type { WeaponId } from '../weapons';
import type { WrapId } from '../wraps';

export interface PreviewExtra { emote?: EmoteId | null; gun?: { id: WeaponId; tier: number; wrap: WrapId } | null; hair?: HairStyle; hairColor?: number; accessory?: Accessory }

/** kleine 3D-Vorschau der eigenen Figur im Spind (eigener Renderer, nur solange offen) */
export class Preview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  private holder = new THREE.Group();
  private gradient: THREE.DataTexture;
  private toon: (c: number) => THREE.MeshToonMaterial;
  private disposables: { dispose(): void }[] = [];
  private rig: ReturnType<typeof buildCharacter> | null = null;
  private chute: THREE.Group | null = null;
  private showChute = false;
  private raf = 0;
  private t = 0;

  constructor(private canvas: HTMLCanvasElement, private lobby = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.gradient = new THREE.DataTexture(new Uint8Array([120, 190, 255]), 3, 1, THREE.RedFormat);
    this.gradient.minFilter = this.gradient.magFilter = THREE.NearestFilter;
    this.gradient.needsUpdate = true;
    this.toon = makeToon(this.gradient);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x6f8f55, 1.8));
    const sun = new THREE.DirectionalLight(0xfff3dc, 2.4);
    sun.position.set(3, 6, 4);
    this.scene.add(sun, this.holder);
    const pod = this.makePodium(true);
    this.scene.add(pod, this.friends);
    // Spind: Figur mit Finger oder Maus drehen
    if (!lobby) {
      let down = false, lx = 0;
      canvas.style.touchAction = 'none';
      canvas.style.cursor = 'grab';
      canvas.addEventListener('pointerdown', (e) => { down = true; lx = e.clientX; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; });
      canvas.addEventListener('pointermove', (e) => { if (!down) return; this.yawVel = (e.clientX - lx) * 0.012; this.yaw += this.yawVel; lx = e.clientX; });
      const up = () => { down = false; canvas.style.cursor = 'grab'; };
      canvas.addEventListener('pointerup', up);
      canvas.addEventListener('pointercancel', up);
    }
  }

  /** leuchtendes Podest unter den Füßen (kein Schatten): flache Scheibe, goldener Rand, weicher Schein */
  private makePodium(main: boolean) {
    const pod = new THREE.Group();
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.76, 0.1, 64), new THREE.MeshToonMaterial({ color: 0x24324f, gradientMap: this.gradient }));
    top.position.y = -0.05;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.022, 10, 72), new THREE.MeshBasicMaterial({ color: 0xffd76a }));
    rim.rotation.x = Math.PI / 2;
    const glowTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 34, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,214,100,0)'); gr.addColorStop(0.62, 'rgba(255,214,100,0.55)'); gr.addColorStop(1, 'rgba(255,214,100,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      return new THREE.CanvasTexture(c);
    })();
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.3), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.005;
    pod.add(top, rim, glow);
    if (main) this.podGlow = glow;
    else { (rim.material as THREE.MeshBasicMaterial).color.setHex(0xcfd8e8); (glow.material as THREE.MeshBasicMaterial).opacity = 0.45; }
    return pod;
  }

  /** Gruppe in der Lobby: Freunde leicht versetzt knapp hinter dir (links, rechts, dann weiter außen) */
  private friends = new THREE.Group();
  private friendRigs: ReturnType<typeof buildCharacter>[] = [];
  setFriends(list: { kind: CharKind; color: number; outfit?: Outfit }[]) {
    for (const r of this.friendRigs) r.mats.forEach((m) => m.dispose());
    this.friendRigs = [];
    this.friends.clear();
    // Kamera schaut aus +x: "hinten" = -x, seitlich = z
    const spots = [[-0.6, -1.5], [-0.6, 1.5], [-1.2, -2.95]];
    list.slice(0, 3).forEach((f, i) => {
      const g = new THREE.Group();
      const rig = buildCharacter({ kind: f.kind, shirt: f.color, seed: 21 + i * 7, gradient: this.gradient, toon: this.toon, outfit: f.outfit ?? 'none' });
      rig.body.rotation.y = (spots[i][1] > 0 ? -1 : 1) * 0.18;
      g.add(rig.body, this.makePodium(false));
      g.position.set(spots[i][0], 0, spots[i][1]);
      this.friends.add(g);
      this.friendRigs.push(rig);
    });
    this.resize();
  }
  /** Drehung durch Ziehen (mit sanftem Auslaufen) */
  private yaw = 0;
  private podGlow: THREE.Mesh | null = null;
  private yawVel = 0;
  private chuteKind: ChuteKind = 'round';

  private extra: PreviewExtra = {};
  set(kind: CharKind, color: number, chute: ChuteKind, showChute: boolean, outfit: Outfit = 'none', design: ChuteDesign = WHITE_CHUTE, extra: PreviewExtra = {}) {
    this.extra = extra;
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.holder.clear();
    this.rig = buildCharacter({ kind, shirt: color, seed: 11, gradient: this.gradient, toon: this.toon, outfit, hair: extra.hair, hairColor: extra.hairColor, accessory: extra.accessory });
    this.holder.add(this.rig.body);
    this.disposables.push(...this.rig.mats);
    const c = buildChute(chute, design, this.gradient, new THREE.LineBasicMaterial({ color: 0x4a4a4a }));
    this.rig.body.add(c.chute);
    this.chute = c.chute;
    this.chute.visible = showChute;
    this.disposables.push(...c.disposables);
    this.showChute = showChute;
    this.chuteKind = chute;
    if (extra.gun) this.rig.gunKick.add(buildGun(extra.gun.id, extra.gun.tier, this.gradient, extra.gun.wrap));
    this.resize();
  }

  private resize() {
    const w = this.canvas.clientWidth || 260, h = this.canvas.clientHeight || 300;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // mit Fallschirm weiter weg, damit alles ins Bild passt
    const far = this.showChute ? 15 : this.lobby ? 13 : 8.6;
    if (this.lobby) {
      // Lobby: Gruppe frontal, leicht erhöht; etwas über der Bildmitte (unten sind Menüs)
      this.camera.position.set(far, 2.3, 0);
      this.camera.lookAt(0, 0.85, 0);
    } else {
      if (this.showChute && this.chuteKind === 'wing') {
        // Gleitschirm von schräg oben: Form und Muster gut sichtbar
        this.camera.position.set(far * 0.42, 11.5, far * 0.36);
        this.camera.lookAt(0, 2.6, 0);
      } else {
        this.camera.position.set(far * 0.75, this.showChute ? 4.2 : 1.9, far * 0.65);
        this.camera.lookAt(0, this.showChute ? 2.9 : 1.15, 0);
      }
    }
    this.camera.updateProjectionMatrix();
  }

  start() {
    const loop = () => {
      this.t += 1 / 60;
      // Lobby: steht ruhig, kaum Bewegung; Spind: schaut nach vorne (leicht schräg), drehbar per Ziehen
      // Podest-Schein atmet ganz leicht
      if (this.podGlow) (this.podGlow.material as THREE.MeshBasicMaterial).opacity = 0.8 + Math.sin(this.t * 1.2) * 0.2;
      if (this.lobby) this.holder.rotation.y = Math.sin(this.t * 0.25) * 0.08 - 0.12;
      else {
        this.yawVel *= 0.92;
        this.yaw += this.yawVel * 0.5;
        this.holder.rotation.y = -0.55 + this.yaw;
      }
      if (this.canvas.clientWidth && (this.canvas.width !== Math.round(this.canvas.clientWidth * this.renderer.getPixelRatio()))) this.resize();
      if (this.rig) {
        this.rig.head.rotation.set(0, 0, 0);
        if (this.extra.emote && !this.showChute) animateEmote(this.rig, this.extra.emote, this.t);
        else {
          animateRig(this.rig, { phase: this.t * 4, amp: 0, aim: 0, twoHanded: !!this.extra.gun && this.extra.gun.id !== 'pistol', weapon: this.extra.gun?.id ?? 'fists', reload: 0, time: this.t, falling: this.showChute });
          this.friendRigs.forEach((fr, i) => {
            animateRig(fr, { phase: 0, amp: 0, aim: 0, twoHanded: false, weapon: 'fists', reload: 0, time: this.t + i, falling: false });
            const b = Math.sin(this.t * 1.6 + i * 1.3);
            fr.torso.scale.set(1 + b * 0.008, 1 + b * 0.014, 1 + b * 0.008);
          });
          if (!this.showChute) {
            // ruhiges Atmen und ab und zu ein kleiner Blick zur Seite
            const br = Math.sin(this.t * 1.7);
            this.rig.torso.scale.set(1 + br * 0.008, 1 + br * 0.014, 1 + br * 0.008);
            this.rig.head.rotation.y = Math.sin(this.t * 0.31) * Math.max(0, Math.sin(this.t * 0.13)) * 0.22;
            this.rig.head.rotation.z = Math.sin(this.t * 1.7 + 0.6) * 0.012;
          }
        }
      }
      this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(loop);
    };
    cancelAnimationFrame(this.raf);
    loop();
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  dispose() {
    this.stop();
    this.disposables.forEach((d) => d.dispose());
    this.renderer.dispose();
  }
}
