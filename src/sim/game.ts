import { WORLD, FIGHTER_COUNT, FIGHTER_R, PLAYER_SPEED, BOT_SPEED, PLANE_Z, FALL_SPEED, PLANE_TIME } from '../config';
import { WEAPONS, WeaponId, WeaponDef, parseWeapon, wKind, weaponScore, rollRarity, CHEST_RARITY, CRATE_RARITY, RARITY_NAMES, AMMO, AMMO_TYPES, AmmoType, ammoOf, GunId, AMMO_OF } from '../weapons';
import { MapData, LootKind, Obs, House, isLand, ISLAND, clampToLand, landRadius } from '../mapgen';
import { botNames, BODY_COLORS, PLAYER_COLOR } from '../names';
import { recordResult } from '../storage';
import { Nav } from './nav';
import type { ChuteDesign } from '../chute';
import type { WrapId } from '../wraps';
import type { HairStyle, Outfit } from '../render/character';
import type { Accessory } from '../render/outfits';

/** Bots tragen ab und zu ein Outfit, damit man die neuen Skins im Spiel sieht */
const BOT_OUTFIT = () => {
  const r = Math.random();
  return r < 0.1 ? 'astronaut' : r < 0.2 ? 'skeleton' : r < 0.3 ? 'office' : r < 0.4 ? 'jogger' : 'none';
};

// ---------- Typen ----------

export interface Rect { x: number; y: number; w: number; h: number }
export interface Obstacle {
  id: number;
  kind: Obs['kind'];
  x: number; y: number; r: number; w: number; h: number;
  /** nur 'box': Farbe und Höhe */
  c?: number; tall?: number;
  /** unsichtbar (Modell aus den Requisiten), goldene Truhe */
  hide?: boolean; gold?: boolean;
  rect: Rect;
  circle: boolean;
  /** blockiert Schüsse und Sicht */
  blocks: boolean;
  stamp: number;
  /** nur Kisten */
  opened: boolean;
  taken: boolean;
  progress: number;
  /** zuletzt hat der Spieler am Öffnen mitgewirkt */
  playerNear?: boolean;
}
export interface Loot { id: number; kind: LootKind; x: number; y: number; taken: boolean; from?: { x: number; y: number }; /** Munitionsmenge (sonst eine Packung) */ amount?: number; /** Karten-Munition: Sorte darf noch an Spieler in der Nähe angepasst werden */ fresh?: boolean; /** Haus, in dem der Gegenstand liegt (-1 draußen), wird beim ersten Bedarf berechnet */ house?: number }
/** Munitionssorte eines Gegenstands (oder null) */
export const ammoKind = (k: LootKind): AmmoType | null => (k.startsWith('a:') ? (k.slice(2) as AmmoType) : null);
export interface Bullet {
  id: number;
  x: number; y: number; vx: number; vy: number;
  owner: Fighter; dmg: number; traveled: number; range: number; weapon: string; wid: WeaponId;
  /** von einer goldenen (legendären) Waffe: eigener Schuss-Look */
  gold?: boolean;
  /** genaue Reichweite; danach streut die Kugel stärker */
  eff: number; strayed: boolean;
  dead: boolean;
}
export interface Circle { x: number; y: number; r: number }
export interface Airdrop { id: number; x: number; y: number; z: number; obstacle: Obstacle | null }
export interface Bush { x: number; y: number; r: number }
export interface GameResult { win: boolean; place: number; kills: number; time: number; teams: number }
interface Target { x: number; y: number; taken: boolean }

export type GameEvent =
  | { type: 'shot'; f: Fighter; x: number; y: number; angle: number; wid: WeaponId }
  | { type: 'punch'; f: Fighter; hit: boolean }
  | { type: 'hit'; x: number; y: number; color: number; big: boolean; byPlayer: boolean; by?: Fighter | null }
  | { type: 'kill'; f: Fighter; killer: string; victim: string; weapon: string; mine: boolean; me: boolean; by?: Fighter | null }
  | { type: 'loot'; loot: Loot }
  | { type: 'take'; loot: Loot }
  | { type: 'crate'; o: Obstacle; byPlayer: boolean }
  | { type: 'airdrop'; d: Airdrop }
  | { type: 'airdropLand'; d: Airdrop }
  | { type: 'explode'; x: number; y: number; r: number }
  | { type: 'damage'; f: Fighter; amount: number; byPlayer: boolean; toPlayer: boolean; shield: boolean; fromX: number | null; fromY: number | null; by?: Fighter | null }
  | { type: 'heal'; f: Fighter }
  | { type: 'weapon'; f: Fighter }
  | { type: 'toast'; text: string; color: string }
  | { type: 'pickup'; f: Fighter; kind: LootKind }
  | { type: 'jump'; f: Fighter }
  | { type: 'chute'; f: Fighter }
  | { type: 'land'; f: Fighter }
  | { type: 'gameover'; result: GameResult }
  | { type: 'down'; f: Fighter; by: Fighter | null }
  | { type: 'revive'; f: Fighter }
  | { type: 'playerOut' };

export type Phase = 'plane' | 'fall' | 'ground';
/** Position im Freifall bei Fortschritt u (0..1); Spieler und Bots folgen derselben Bahn zu ihrem Punkt */
export function freefallPos(f: { landX: number; landY: number; id: number }, u: number) {
  const side = f.id % 2 ? 1 : -1;
  // vorwärts und abwärts gemeinsam (aus Sicht der Kamera: gleichmäßig von unten zur Bildmitte),
  // schnell herein, zum Ende hin ruhiger; dazu ein Bogen zur Seite und leichtes Pendeln
  // Anfang wie bisher, aber am Ende nicht bis zum Stillstand abbremsen (sonst „hängt“ man kurz vor dem Schirm)
  const e = 0.3 * u + 0.7 * (1 - Math.pow(1 - u, 2));
  // Bogen und Pendeln nur am Anfang; zum Ende laufen Auslenkung UND Seitwärtsbewegung gegen null,
  // damit die Figur beim Öffnen des Schirms gerade und mittig ist
  const settle = (1 - u) * (1 - u);
  const arc = Math.sin(u * Math.PI) * (1 - u) * 1.6 * FREE_ARC * side;
  const sway = Math.sin(u * Math.PI * 3) * 22 * settle;
  const bob = Math.sin(u * Math.PI * 2) * 25 * settle;
  return { x: f.landX + arc + sway, y: f.landY + (1 - e) * FREE_BACK, z: DROP_Z + (CHUTE_Z - DROP_Z) * e + bob };
}

/** Höhe, auf der sich der Fallschirm öffnet (darüber: Freifall ohne Lenken) */
export const CHUTE_Z = 230;
/** Absprunghöhe: höher als früher, damit der Freifall länger und realistischer wirkt */
export const DROP_Z = 1250;
/** Dauer des Freifalls (s): die Figur fliegt von hinter der Kamera in einem Bogen nach vorne zum Landepunkt */
export const FREEFALL_TIME = 4.5;
/** Startabstand hinter dem Landepunkt (im Bild unten, nah an der Kamera) und seitlicher Bogen */
export const FREE_BACK = 760;
const FREE_ARC = 110;
const CHUTE_SPEED = CHUTE_Z / 4.2;
export type Mode = 'solo' | 'duo' | 'squad';
export const TEAM_SIZE: Record<Mode, number> = { solo: 1, duo: 2, squad: 4 };
export const MODE_COUNT: Record<Mode, number> = { solo: 100, duo: 100, squad: 100 };

export class Fighter {
  id: number;
  name: string;
  isPlayer: boolean;
  color: number;
  x = 0; y = 0; z = PLANE_Z;
  phase: Phase = 'plane';
  hp = 100; armor = 0; medkits = 0; bigmeds = 0;
  /** Munitionsvorrat je Sorte */
  bag: Record<AmmoType, number> = { light: 0, medium: 0, shells: 0, heavy: 0, rockets: 0 };
  /** Vorrat der Sorte, die die aktuelle Waffe braucht */
  get ammo() { const t = ammoOf(this.weapon.id); return t ? this.bag[t] : 0; }
  set ammo(v: number) { const t = ammoOf(this.weapon.id); if (t) this.bag[t] = Math.max(0, v); }
  /** Waffe leer und kein Vorrat mehr */
  get dry() { return this.weapon.id !== 'fists' && this.mag <= 0 && this.ammo <= 0 && !this.reloading; }
  healAmt = 0; healTotal = 0;
  weapon: WeaponDef = WEAPONS.fists;
  mag = 0;
  lastShot = -99999;
  reloading = false; reloadUntil = 0;
  healUntil = 0;
  aim = 0; aimError = 0;
  target: Fighter | null = null; targetSince = 0; nextScan = 0;
  alive = true; kills = 0; diedAt = 0;
  inBush = false; hidden = false;
  lastFiredAt = -99999;
  lastAttacker: Fighter | null = null; lastHitAt = -99999;
  moving = false;
  /** Spielstil der Bots */
  style: 'normal' | 'aggro' | 'careful' = 'normal';
  /** Persönlichkeit: Jäger sucht Kämpfe, Camper hält Häuser, Looter sammelt erst alles, Ratte versteckt sich bis zu den Top 5 */
  persona: 'hunter' | 'camper' | 'looter' | 'rat' | 'normal' = 'normal';
  /** Zonen-Rotation: wie früh (ms) der Bot zur nächsten Zone aufbricht, und sein Zielpunkt darin */
  rotEarly = 0; rotX = 0; rotY = 0; rotKey = -1;
  /** Haus halten: Platz innen an der Tür */
  holdX = 0; holdY = 0; holdAim = 0; holdHouse = -1;
  /** kurzes Stehenbleiben beim Ausweichen */
  stopUntil = 0;
  /** an der Deckung rauslehnen: wann und zu welcher Seite */
  peekUntil = 0; peekNext = 0; peekSide = 1;
  /** Rückzug nach starkem Schaden, danach Rache am Angreifer */
  retreatUntil = 0; revengeUntil = 0;
  /** zuletzt gesehener Gegner (auch wenn er sich hinter einer Wand versteckt) */
  memory: { who: Fighter; x: number; y: number; t: number } | null = null;
  flinchUntil = 0;
  lastTrigger = -99999;
  spinStart = 0;
  coverX = 0; coverY = 0; coverUntil = 0;
  campX = 0; campY = 0; campUntil = 0;
  killedBy: Fighter | null = null;
  /** Team-Nummer (Solo: jeder sein eigenes Team) */
  team = 0;
  /** niedergeschlagen: kriecht, kann nicht schießen, wartet auf Wiederbelebung */
  downed = false;
  downHp = 100;
  downedBy: Fighter | null = null;
  reviveT = 0;
  leader: Fighter | null = null;
  /** Bot-Können: 0.65 schwach, 1 normal, 1.35 stark */
  skill = 1;
  strafeUntil = 0;
  /** Bot hebt gerade etwas auf (braucht wie der Spieler Zeit) */
  pickLoot: Loot | null = null;
  pickT = 0;
  /** Landegruppe im Team: 0 = beim Anführer/Spieler, sonst eigene Gruppe in der Nähe */
  dropGroup = 0;
  /** zuletzt selbst getroffener Gegner */
  foe: Fighter | null = null; foeAt = -99999;
  /** Aussehen: Figur und Fallschirm */
  look: { char: 'man' | 'woman' | 'jackal' | 'luchador'; chute: 'round' | 'wing'; outfit?: Outfit; design?: ChuteDesign; wrap?: WrapId; hair?: HairStyle; hairColor?: number; accessory?: Accessory; trail?: string } = { char: 'man', chute: 'round', outfit: 'none' };
  vx = 0;
  vy = 0;
  aiming = false;
  // Bots
  moveX = 0; moveY = 0; nextThink = 0;
  wanderX = 0; wanderY = 0; wanderUntil = 0;
  strafe = 1; lastX = 0; lastY = 0; avoidUntil = 0; avoidAngle = 0;
  lootTarget: Target | null = null; lootUntil = 0;
  jumpAt = 0; landX = 0; landY = 0;
  /** Weg über das Laufraster */
  path: { x: number; y: number }[] | null = null; pathI = 0; pathAt = 0; pathGX = 0; pathGY = 0;
  /** an der Tür kurz reinschauen, bevor es ins Haus geht */
  peekedHouse = -1; doorWaitUntil = 0;
  /** Umschauen: Blickrichtung und wie lange */
  lookAngle = 0; lookUntil = 0;
  /** gesehene Häuser (von innen durchsucht) */
  visited = new Set<number>();
  /** Suche nach einem verlorenen Gegner */
  searchX = 0; searchY = 0; searchUntil = 0; searchStep = 0;
  /** Feuerstöße: Schüsse bis zur nächsten kurzen Pause */
  burstLeft = 0; burstPause = 0;
  /** ab welcher Entfernung (Anteil der Reichweite) der Bot das Feuer eröffnet: je Bot verschieden und wechselt mit der Situation */
  engageBase = 0.8; engageNow = 0.8; engageUntil = 0;
  /** ein Vorhaben eine Weile durchziehen statt ständig umzuentscheiden */
  commitX = 0; commitY = 0; commitUntil = 0;
  /** Zwischenstation (Deckung) auf dem Weg in die Zone */
  wpX = 0; wpY = 0; wpUntil = 0;
  /** Position für das Rundenende */
  endX = 0; endY = 0; endKey = -1;

  constructor(id: number, name: string, isPlayer: boolean, color: number) {
    this.id = id;
    this.name = name;
    this.isPlayer = isPlayer;
    this.color = color;
  }
}

export const PHASES = [
  { wait: 55000, shrink: 35000, r: 2400, dps: 2 },
  { wait: 40000, shrink: 30000, r: 1500, dps: 3 },
  { wait: 32000, shrink: 25000, r: 900, dps: 5 },
  { wait: 25000, shrink: 20000, r: 480, dps: 7 },
  { wait: 18000, shrink: 15000, r: 220, dps: 10 },
  { wait: 10000, shrink: 12000, r: 0, dps: 14 },
];

const CELL = 160;
const GRID = Math.ceil(WORLD / CELL);
const PICKUP_R = 40;
const CRATE_REACH = 30;
const CRATE_TIME = 1800;
/** Aufhebe-Zeiten in ms */
export const PICK_TIME: Record<string, number> = { ammo: 350, weapon: 600, armor: 900, armor25: 700, medkit: 900, bigmed: 1250, crate: CRATE_TIME };
/** Öffnungszeiten der Behälter in ms */
export const OPEN_TIME: Record<string, number> = { crate: CRATE_TIME, chest: 2200, airdrop: 3200 };
export const isContainer = (o: { kind: string }) => o.kind === 'crate' || o.kind === 'chest' || o.kind === 'airdrop';
// drei Versorgungspakete pro Match
const AIRDROP_TIMES = [80000, 150000, 220000, 290000];
const AIRDROP_Z = 900;
export const pickTime = (k: LootKind) => (k.startsWith('w:') ? PICK_TIME.weapon : k.startsWith('a:') ? PICK_TIME.ammo : PICK_TIME[k]);

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const wrap = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
const rotateTo = (cur: number, target: number, k: number) => cur + wrap(target - cur) * k;
const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;

/** Liang-Barsky: Eintritts-Parameter t (0..1) der Strecke in das Rechteck oder null. */
export function segRect(x1: number, y1: number, x2: number, y2: number, r: Rect): number | null {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - r.x, r.x + r.w - x1, y1 - r.y, r.y + r.h - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0;
}

export const lootLabel = (k: LootKind) =>
  k.startsWith('a:') ? AMMO[k.slice(2) as AmmoType].name : k === 'armor' ? 'Großes Schild' : k === 'armor25' ? 'Kleines Schild' : k === 'medkit' ? 'Kleines Medikit' : k === 'bigmed' ? 'Großes Medikit' : `${parseWeapon(k).name} (${RARITY_NAMES[parseWeapon(k).tier]})`;

// ---------- Spiel ----------

const NAV_CACHE = new WeakMap<MapData, Nav>();
/** Bildausschnitt der Spieler-Kamera relativ zur Figur (Welt-Einheiten): Bots sehen genau so viel */
export const inView = (dx: number, dy: number, k = 1) => dy > -335 * k && dy < 215 * k && Math.abs(dx) < (400 + Math.max(0, -dy) * 0.4) * k;

export class Game {
  map: MapData;
  houses: House[];
  time = 0;
  fighters: Fighter[] = [];
  player: Fighter;
  obstacles: Obstacle[] = [];
  /** nur Kisten, Truhen und Versorgungspakete (schneller als alle Hindernisse durchzugehen) */
  private containers: Obstacle[] = [];
  grid: Obstacle[][];
  queryStamp = 0;
  loot: Loot[] = [];
  bullets: Bullet[] = [];
  bushes: Bush[] = [];
  zoneCur: Circle;
  zoneNext: Circle;
  zoneFrom: Circle;
  phase = 0;
  phaseStart = PLANE_TIME;
  zoneState: 'wait' | 'shrink' | 'done' = 'wait';
  /** Laufraster für die Wegsuche der Bots */
  nav: Nav;
  /** Wegsuchen pro Bild begrenzen, damit das Spiel flüssig bleibt */
  private navBudget = 0;
  private dt = 0.016;
  private riverBox: { x0: number; x1: number; y0: number; y1: number } | null = null;
  events: GameEvent[] = [];
  /** zuletzt gehörte Schüsse (für Bots: hinlaufen oder meiden) */
  private shotsHeard: { x: number; y: number; t: number; by: Fighter }[] = [];
  /** laufende Kämpfe (wer trifft wen), für Dritt-Parteien */
  private fights: { x: number; y: number; t: number; a: Fighter; v: Fighter }[] = [];
  airdrops: Airdrop[] = [];
  private nextAirdrop = 0;
  over = false;
  result: GameResult | null = null;
  input = { mx: 0, my: 0, aim: null as number | null, firing: false, autoWeapon: false, fpp: false, jump: false, heal: false, reload: false, pickup: false, swap: false };
  /** Zähler für Aufgaben und Erfahrungspunkte */
  stats = { chests: 0, airdrops: 0, shields: 0, heals: 0, damage: 0, weaponKills: {} as Record<string, number> };
  /** Kamera folgt nach dem Tod diesem Kämpfer */
  spectate: Fighter | null = null;
  nearbyWeapon: Loot | null = null;
  /** Was der Spieler gerade aufhebt (Ring-Fortschritt) */
  pick: { loot: Loot; t: number; total: number } | null = null;
  nextPickup = 0;
  private nextAmmoFit = 0;
  nextZoneTick = 0;
  private ids = 1;

  /** Online-Mitspieler (gesteuert über das Netzwerk statt von der KI) */
  remote: { f: Fighter; input: Game['input']; pick: Game['pick']; nearbyWeapon: Loot | null; dropPick: { x: number; y: number } | null } | null = null;
  /** Online-Gast: Spiel wird nicht selbst gerechnet, sondern vom Gastgeber übernommen */
  remoteView = false;
  /** gewählter Landepunkt des Spielers (in der Auswahlphase) */
  dropPick: { x: number; y: number } | null = null;
  private dropPickAt = 0;
  /** gemeinsame Ausweich-Landeplätze der Mitspieler (pro Gruppe) */
  private mateNear: { from: { x: number; y: number }; spots: Record<number, { x: number; y: number }> } | null = null;
  mode: Mode;
  constructor(map: MapData, playerColor = PLAYER_COLOR, mode: Mode = 'solo', look?: Fighter['look'], party: { name: string; color: number; look: Fighter['look'] }[] = [], online?: { name: string; color: number; look: Fighter['look'] }) {
    this.mode = mode;
    this.map = map;
    this.houses = map.houses;
    this.grid = Array.from({ length: GRID * GRID }, () => []);
    for (const o of map.obstacles) this.addObstacle(o);
    for (const l of map.loot) { const sl = this.spawnLoot(l.x, l.y, l.kind, false); if (l.kind.startsWith('a:')) sl.fresh = true; }

    // Laufraster (pro Karte nur einmal berechnet)
    let nav = NAV_CACHE.get(map);
    if (!nav) { nav = new Nav(WORLD, 30, (x, y) => this.isFree(x, y, 19) && !this.wet(x, y, 14)); NAV_CACHE.set(map, nav); }
    this.nav = nav;

    this.player = this.addFighter('Du', true, playerColor);
    if (look) this.player.look = { ...look };
    const size = TEAM_SIZE[mode], count = mode === 'solo' ? FIGHTER_COUNT : MODE_COUNT[mode];
    const names = botNames(count - 1);
    for (let i = 0; i < count - 1; i++) {
      const f = this.addFighter(names[i], false, BODY_COLORS[i % BODY_COLORS.length]);
      f.team = Math.floor((i + 1) / size);
      const cr = Math.random();
      f.look = { char: cr < 0.06 ? 'jackal' : cr < 0.12 ? 'luchador' : cr < 0.56 ? 'man' : 'woman', chute: Math.random() < 0.5 ? 'round' : 'wing', outfit: BOT_OUTFIT(), trail: Math.random() < 0.25 ? ['weiss', 'rot', 'blau', 'gruen', 'pink'][Math.floor(Math.random() * 5)] : 'none' };
      f.strafe = Math.random() < 0.5 ? 1 : -1;
      const st = Math.random();
      f.style = st < 0.3 ? 'aggro' : st < 0.6 ? 'careful' : 'normal';
      const pr = Math.random();
      // dezent: die meisten spielen normal, die Persönlichkeit färbt nur leicht ab
      f.persona = pr < 0.15 ? 'hunter' : pr < 0.27 ? 'camper' : pr < 0.45 ? 'looter' : pr < 0.53 ? 'rat' : 'normal';
      if (f.persona === 'hunter' && Math.random() < 0.6) f.style = 'aggro';
      else if (f.persona === 'rat' && Math.random() < 0.6) f.style = 'careful';
      // manche brechen früh zur Zone auf, andere (vor allem Looter) spät
      f.rotEarly = -6000 + Math.random() * 22000 + (f.persona === 'looter' ? -7000 : f.persona === 'rat' ? 6000 : 0);
      const sk = Math.random();
      f.skill = sk < 0.3 ? 0.65 : sk < 0.85 ? 1 : 1.35;
      // manche eröffnen früh das Feuer, andere warten lieber, bis man näher ist
      f.engageBase = 0.5 + Math.random() * 0.5 + (f.style === 'aggro' ? 0.08 : f.style === 'careful' ? -0.05 : 0);
      f.leader = this.fighters.find((x) => x.team === f.team && x !== f) ?? null;
    }
    // eingeladene Freunde werden die Mitspieler des Spielers (Name, Farbe, Aussehen); ein Online-Freund steuert den ersten selbst
    const mateList = this.fighters.filter((f) => !f.isPlayer && f.team === this.player.team);
    if (mode !== 'solo' && online && mateList[0]) {
      const m = mateList.shift()!;
      m.name = online.name; m.color = online.color; m.look = { ...online.look }; m.isPlayer = true;
      this.remote = { f: m, input: { mx: 0, my: 0, aim: null, firing: false, autoWeapon: true, fpp: false, jump: false, heal: false, reload: false, pickup: false, swap: false }, pick: null, nearbyWeapon: null, dropPick: null };
    }
    if (mode !== 'solo') mateList.forEach((m, i) => {
      const fr = party[i];
      if (!fr) return;
      m.name = fr.name; m.color = fr.color; m.look = { ...fr.look };
    });
    this.planTeamDrops();
    for (const f of this.fighters) { f.x = WORLD / 2; f.y = WORLD / 2; }

    this.zoneCur = { x: ISLAND.x, y: ISLAND.y, r: ISLAND.r * 1.12 };
    this.zoneFrom = { ...this.zoneCur };
    this.zoneNext = this.computeNext(this.zoneCur, PHASES[0].r);
  }

  private addFighter(name: string, isPlayer: boolean, color: number) {
    const f = new Fighter(this.ids++, name, isPlayer, color);
    f.aim = Math.random() * Math.PI * 2;
    this.fighters.push(f);
    return f;
  }

  private addObstacle(o: Obs): Obstacle | null {
    if (o.kind === 'bush') {
      this.bushes.push({ x: o.x, y: o.y, r: o.r });
      return null;
    }
    const circle = o.kind === 'rock' || o.kind === 'tree' || o.kind === 'barrel' || o.kind === 'water';
    let rect: Rect;
    if (circle) {
      const s = o.r * 0.82;
      rect = { x: o.x - s, y: o.y - s, w: s * 2, h: s * 2 };
    } else {
      rect = { x: o.x - o.w / 2, y: o.y - o.h / 2, w: o.w, h: o.h };
    }
    const blocks = o.kind !== 'water' && o.kind !== 'fence';
    const ob: Obstacle = { id: this.ids++, kind: o.kind, x: o.x, y: o.y, r: o.r, w: o.w, h: o.h, c: o.c, tall: o.tall, hide: o.hide, gold: o.gold, rect, circle, blocks, stamp: 0, opened: false, taken: false, progress: 0 };
    this.obstacles.push(ob);
    if (isContainer(ob)) this.containers.push(ob);
    const c0 = clamp(Math.floor(rect.x / CELL), 0, GRID - 1), c1 = clamp(Math.floor((rect.x + rect.w) / CELL), 0, GRID - 1);
    const r0 = clamp(Math.floor(rect.y / CELL), 0, GRID - 1), r1 = clamp(Math.floor((rect.y + rect.h) / CELL), 0, GRID - 1);
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) this.grid[cy * GRID + cx].push(ob);
    return ob;
  }

  query(x0: number, y0: number, x1: number, y1: number, cb: (o: Obstacle) => boolean | void): boolean {
    const stamp = ++this.queryStamp;
    const c0 = clamp(Math.floor(x0 / CELL), 0, GRID - 1), c1 = clamp(Math.floor(x1 / CELL), 0, GRID - 1);
    const r0 = clamp(Math.floor(y0 / CELL), 0, GRID - 1), r1 = clamp(Math.floor(y1 / CELL), 0, GRID - 1);
    for (let cy = r0; cy <= r1; cy++) {
      for (let cx = c0; cx <= c1; cx++) {
        for (const o of this.grid[cy * GRID + cx]) {
          if (o.stamp === stamp) continue;
          o.stamp = stamp;
          if (cb(o) === true) return true;
        }
      }
    }
    return false;
  }

  hasLOS(x1: number, y1: number, x2: number, y2: number) {
    return !this.query(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2), (o) => o.blocks && segRect(x1, y1, x2, y2, o.rect) !== null);
  }

  /** Entfernung, bis ein Strahl auf ein Hindernis trifft (für Effekte) */
  rayLength(x: number, y: number, angle: number, range: number) {
    const x2 = x + Math.cos(angle) * range, y2 = y + Math.sin(angle) * range;
    let best = 1;
    this.query(Math.min(x, x2), Math.min(y, y2), Math.max(x, x2), Math.max(y, y2), (o) => {
      if (!o.blocks) return;
      const t = segRect(x, y, x2, y2, o.rect);
      if (t !== null && t < best) best = t;
    });
    return best * range;
  }

  /** Punkt aufs Land ziehen (Richtung Inselmitte), falls er im Meer liegt */
  landPoint(x: number, y: number, pad = 150) {
    for (let i = 0; i < 80 && !isLand(x, y, pad); i++) { x += (ISLAND.x - x) * 0.05; y += (ISLAND.y - y) * 0.05; }
    return { x, y };
  }

  /** an der Küste: niemand läuft ins Meer */
  private keepOnLand(f: Fighter) {
    const c = clampToLand(f.x, f.y, 70);
    if (c) { f.x = c.x; f.y = c.y; }
  }

  isFree(x: number, y: number, pad = 28) {
    if (!isLand(x, y, 90)) return false;
    return !this.query(x - pad, y - pad, x + pad, y + pad, (o) =>
      x > o.rect.x - pad && x < o.rect.x + o.rect.w + pad && y > o.rect.y - pad && y < o.rect.y + o.rect.h + pad,
    );
  }

  findFreeNear(x: number, y: number) {
    x = clamp(x, 100, WORLD - 100);
    y = clamp(y, 100, WORLD - 100);
    for (let r = 0; r < 600; r += 20) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (this.isFree(px, py)) return { x: px, y: py };
        if (r === 0) break;
      }
    }
    return { x, y };
  }

  /**
   * Landepunkte der Teams: wie echte Spieler landen manche alle zusammen, manche zu zweit,
   * manche allein in der Nähe. Mitspieler des Spielers entscheiden, ob sie zu ihm kommen.
   */
  private planTeamDrops() {
    const teams = new Map<number, Fighter[]>();
    for (const f of this.fighters) { if (!teams.has(f.team)) teams.set(f.team, []); teams.get(f.team)!.push(f); }
    for (const members of teams.values()) {
      const bots = members.filter((m) => !m.isPlayer);
      if (!bots.length) continue;
      const withPlayer = bots.length < members.length;
      const duo = this.mode === 'duo';
      // Muster: alle zusammen, zu zweit aufgeteilt, oder einzelne ziehen allein los
      const roll = Math.random();
      const pattern = duo ? (roll < 0.72 ? 'all' : 'split') : roll < 0.52 ? 'all' : roll < 0.84 ? 'pairs' : 'split';
      bots.forEach((b, i) => {
        // Gruppe: 0 = beim Anführer bzw. Spieler, 1 = zweite Gruppe in der Nähe, 2+ = allein
        const idx = withPlayer ? i + 1 : i;
        b.dropGroup = pattern === 'all' ? 0 : pattern === 'pairs' ? (idx < 2 ? 0 : 1) : idx === 0 ? 0 : idx === 1 && Math.random() < 0.5 ? 0 : 1 + i;
      });
      if (withPlayer) continue; // Mitspieler des Spielers warten auf dessen Wahl (updateDrop)
      const lead = bots[0];
      this.planBotDrop(lead);
      const near: Record<number, { x: number; y: number }> = {};
      for (const b of bots.slice(1)) {
        if (b.dropGroup === 0) { b.landX = lead.landX + (Math.random() - 0.5) * 240; b.landY = lead.landY + (Math.random() - 0.5) * 240; continue; }
        if (!near[b.dropGroup]) near[b.dropGroup] = this.nearbyDrop(lead.landX, lead.landY);
        const n = near[b.dropGroup];
        b.landX = n.x + (Math.random() - 0.5) * 200; b.landY = n.y + (Math.random() - 0.5) * 200;
      }
    }
  }

  /** Landepunkt bei einem anderen Haus in der Nähe (500 bis 1200 entfernt) */
  private nearbyDrop(x: number, y: number) {
    const cand = this.houses.filter((h) => { const d = Math.hypot(h.x - x, h.y - y); return d > 500 && d < 1200; });
    const h = cand.length ? cand[Math.floor(Math.random() * cand.length)] : null;
    const a = Math.random() * Math.PI * 2;
    const p = h ? { x: h.x + Math.cos(a) * (h.s / 2 + 90), y: h.y + Math.sin(a) * (h.s / 2 + 90) } : { x: x + Math.cos(a) * 800, y: y + Math.sin(a) * 800 };
    const lp = this.landPoint(clamp(p.x, 100, WORLD - 100), clamp(p.y, 100, WORLD - 100), 250);
    return this.findFreeNear(lp.x, lp.y);
  }

  /** Bots wählen ihren Landepunkt: beliebte Orte, sonst bei einem Haus (Loot) oder irgendwo auf der Insel */
  private planBotDrop(f: Fighter) {
    let x: number, y: number;
    const pois = this.map.pois, r = Math.random();
    if (r < 0.34 && pois.length) {
      // beliebte Orte: große Orte ziehen mehr Spieler an (dort gibt es früh Kämpfe)
      const ws = pois.map((p) => (p.big ? 3 : 1));
      let v = Math.random() * ws.reduce((a, b) => a + b, 0), k = 0;
      while (k < pois.length - 1 && (v -= ws[k]) > 0) k++;
      const p = pois[k], a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * p.r * 0.8;
      x = p.x + Math.cos(a) * d;
      y = p.y + Math.sin(a) * d;
    } else if (r < 0.82 && this.houses.length) {
      const h = this.houses[Math.floor(Math.random() * this.houses.length)];
      const a = Math.random() * Math.PI * 2;
      x = h.x + Math.cos(a) * (h.s / 2 + 80 + Math.random() * 120);
      y = h.y + Math.sin(a) * (h.s / 2 + 80 + Math.random() * 120);
    } else {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * landRadius(a) * 0.85;
      x = ISLAND.x + Math.cos(a) * d;
      y = ISLAND.y + Math.sin(a) * d;
    }
    const lp = this.landPoint(x, y, 250);
    const spot = this.findFreeNear(lp.x, lp.y);
    f.landX = spot.x;
    f.landY = spot.y;
  }

  /** Spieler wählt seinen Landepunkt (nur in der Auswahlphase) */
  chooseDrop(x: number, y: number) {
    if (this.time >= PLANE_TIME || this.player.phase !== 'plane') return;
    // Punkt im Meer: aufs nächste Land (Richtung Inselmitte) ziehen
    this.dropPick = this.landPoint(x, y, 220);
    this.dropPickAt = this.time;
  }

  /** Sekunden bis zum Absprung */
  dropLeft() {
    return Math.max(0, (PLANE_TIME - this.time) / 1000);
  }

  spawnLoot(x: number, y: number, kind: LootKind, announce = true, from?: { x: number; y: number }) {
    // nie ins Wasser fallen lassen (z. B. Beute eines Spielers, der am Ufer besiegt wurde)
    const dry = this.dryPoint(clamp(x, 40, WORLD - 40), clamp(y, 40, WORLD - 40));
    const l: Loot = { id: this.ids++, kind, x: dry.x, y: dry.y, taken: false, from };
    this.loot.push(l);
    if (announce) this.events.push({ type: 'loot', loot: l });
    return l;
  }

  computeNext(cur: Circle, r: number): Circle {
    const a = Math.random() * Math.PI * 2;
    const d = Math.random() * Math.max(0, cur.r - r) * 0.85;
    // neue Mitte liegt immer auf der Insel (nicht zu nah an der Küste)
    let x = cur.x + Math.cos(a) * d, y = cur.y + Math.sin(a) * d;
    for (let i = 0; i < 40 && !isLand(x, y, Math.min(600, r * 0.5 + 150)); i++) { x += (ISLAND.x - x) * 0.08; y += (ISLAND.y - y) * 0.08; }
    return { x, y, r };
  }

  aliveCount() {
    let n = 0;
    for (const f of this.fighters) if (f.alive) n++;
    return n;
  }

  ally(a: Fighter, b: Fighter) { return a.team === b.team; }

  /** Teams, in denen noch jemand lebt */
  aliveTeams() {
    const t = new Set<number>();
    for (const f of this.fighters) if (f.alive) t.add(f.team);
    return t;
  }

  teamCount() {
    return new Set(this.fighters.map((f) => f.team)).size;
  }

  teammates(f: Fighter) { return this.fighters.filter((x) => x !== f && x.team === f.team); }

  /** steht im Team noch jemand (nicht niedergeschlagen)? */
  private teamStanding(f: Fighter) {
    return this.fighters.some((x) => x !== f && x.team === f.team && x.alive && !x.downed);
  }

  // ---------- Hauptschleife ----------

  update(dtMs: number) {
    if (this.remoteView) { this.updateView(dtMs); return; }
    const dt = Math.min(dtMs, 50) / 1000;
    this.time += Math.min(dtMs, 50);
    this.navBudget = 4;
    this.dt = dt;
    const now = this.time;

    this.updateZone(now);
    this.updateDrop(now, dt);

    if (this.player.alive) this.handlePlayer(this.player, now, dt);
    this.input.jump = this.input.heal = this.input.reload = this.input.pickup = this.input.swap = false;
    const r = this.remote;
    if (r && r.f.alive) this.asRemote(() => this.handlePlayer(r.f, now, dt));
    if (r) r.input.jump = r.input.heal = r.input.reload = r.input.pickup = r.input.swap = false;
    if (this.spectate && !this.spectate.alive) this.spectate = this.nextSpectate(this.spectate);

    for (const f of this.fighters) {
      if (!f.alive || f.phase === 'plane') continue;
      if (!f.isPlayer) {
        if (now >= f.nextThink) this.think(f, now);
        f.aiming = !!f.target;
        this.drive(f, f.moveX, f.moveY, this.speedOf(f), dt);
      }
      if (f.phase === 'ground' && !f.downed) this.updateCombat(f, now);
    }
    this.updateBullets(dt);
    this.updateContainers(dt);
    if (now >= this.nextPickup) {
      this.nextPickup = now + 100;
      this.updatePickups();
    }
    if (now >= this.nextAmmoFit) {
      this.nextAmmoFit = now + 500;
      this.fitAmmo();
    }
    if (now >= this.nextZoneTick) {
      this.nextZoneTick = now + 500;
      this.zoneDamage();
    }
    this.updateCover(now);
    this.updateAirdrops(now, dt);
    if (this.mode !== 'solo') this.updateDowned(dt);
  }

  private updateDrop(now: number, dt: number) {
    const end = now >= PLANE_TIME;
    const p = this.player;
    // Auswahlphase: Mitspieler-Bots schließen sich nach kurzer Zeit dem Punkt des Spielers an
    if (!end && this.dropPick && this.mode !== 'solo') {
      // Mitspieler entscheiden selbst: zu dir, oder zu zweit/allein ein Haus weiter
      const pick = this.dropPick;
      if (!this.mateNear || Math.hypot(this.mateNear.from.x - pick.x, this.mateNear.from.y - pick.y) > 300) this.mateNear = { from: { ...pick }, spots: {} };
      for (const m of this.teammates(p)) {
        if (m.phase !== 'plane' || now < this.dropPickAt + 700 + (m.id % 3) * 600) continue;
        if (m.dropGroup === 0) {
          const k = m.id % 3;
          m.landX = pick.x + (k - 1) * 110;
          m.landY = pick.y + (k === 1 ? 90 : -60);
        } else {
          const sp = this.mateNear.spots[m.dropGroup] ??= this.nearbyDrop(pick.x, pick.y);
          m.landX = sp.x + ((m.id % 2) - 0.5) * 120; m.landY = sp.y + 50;
        }
      }
    }
    if (this.mode !== 'solo' && !this.dropPick) {
      // Spieler hat noch nichts gewählt: Mitspieler haben schon eigene Pläne
      const ms = this.teammates(p).filter((m) => m.phase === 'plane');
      if (ms.length && !ms[0].landX) {
        this.planBotDrop(ms[0]);
        const spots: Record<number, { x: number; y: number }> = {};
        for (const m of ms.slice(1)) {
          if (m.dropGroup === 0) { m.landX = ms[0].landX + (Math.random() - 0.5) * 220; m.landY = ms[0].landY + (Math.random() - 0.5) * 220; }
          else { const sp = spots[m.dropGroup] ??= this.nearbyDrop(ms[0].landX, ms[0].landY); m.landX = sp.x; m.landY = sp.y; }
        }
      }
    }
    if (end && p.phase === 'plane' && !this.dropPick) {
      // nichts gewählt: im Team zu einem Mitspieler, sonst zufällig
      const mate = this.mode !== 'solo' ? this.teammates(p)[0] : null;
      if (mate) this.dropPick = { x: mate.landX + 90, y: mate.landY + 70 };
      else { this.planBotDrop(p); this.dropPick = { x: p.landX, y: p.landY }; }
    }
    for (const f of this.fighters) {
      if (!f.alive) continue;
      if (f.phase === 'plane') {
        if (!end) continue;
        const spot = f === this.player ? this.dropPick! : this.remote && f === this.remote.f && this.remote.dropPick ? this.remote.dropPick : { x: f.landX, y: f.landY };
        f.landX = spot.x; f.landY = spot.y;
        f.phase = 'fall';
        // alle springen gleich (Spieler und Bots), damit es später auch online identisch läuft;
        // Start etwas hinter dem Punkt, weil man im Freifall nach vorne treibt
        f.z = DROP_Z;
        f.jumpAt = now;
        f.landX = clamp(spot.x, 60, WORLD - 60);
        f.landY = clamp(spot.y, 60, WORLD - 60);
        f.x = f.landX;
        f.y = f.landY + FREE_BACK;
        f.vx = f.vy = 0;
        this.events.push({ type: 'jump', f });
      } else if (f.phase === 'fall') {
        const free = f.z > CHUTE_Z;
        if (free) {
          // feste Bahn (für alle gleich): nach vorne gleiten, weicher Bogen zur Seite, leichtes Pendeln,
          // endet genau über dem Landepunkt auf Schirmhöhe
          const u = Math.min(1, (now - f.jumpAt) / 1000 / FREEFALL_TIME);
          const pos = freefallPos(f, u);
          if (dt > 0) { f.vx = (pos.x - f.x) / dt; f.vy = (pos.y - f.y) / dt; }
          f.x = pos.x; f.y = pos.y; f.z = pos.z;
          if (u >= 1) f.z = CHUTE_Z - 0.01;
        } else f.z -= CHUTE_SPEED * dt;
        if (free && f.z <= CHUTE_Z) this.events.push({ type: 'chute', f });
        // tief über einem Haus: vom Dach seitlich abrutschen, damit niemand ins Haus fällt
        if (f.z < 120) this.pushOutOfHouse(f);
        if (f.z <= 0) {
          f.z = 0;
          f.phase = 'ground';
          this.pushOutOfHouse(f);
          const q = this.findFreeNear(f.x, f.y);
          f.x = q.x;
          f.y = q.y;
          f.lastX = f.x;
          f.lastY = f.y;
          this.events.push({ type: 'land', f });
        }
      }
    }
  }

  /** schiebt einen Fallschirmspringer zur nächsten Außenkante, wenn er über einem Haus ist */
  private pushOutOfHouse(f: Fighter) {
    const m = 40;
    for (const h of this.houses) {
      const hs = h.s / 2 + m;
      const dx = f.x - h.x, dy = f.y - h.y;
      if (Math.abs(dx) >= hs || Math.abs(dy) >= hs) continue;
      if (hs - Math.abs(dx) < hs - Math.abs(dy)) f.x = h.x + Math.sign(dx || 1) * hs;
      else f.y = h.y + Math.sign(dy || 1) * hs;
    }
  }

  private move(f: Fighter, vx: number, vy: number, dt: number) {
    f.x += vx * dt;
    f.y += vy * dt;
    if (f.phase === 'ground') {
      for (let i = 0; i < 2; i++) this.resolve(f);
    }
    f.x = clamp(f.x, FIGHTER_R + 2, WORLD - FIGHTER_R - 2);
    f.y = clamp(f.y, FIGHTER_R + 2, WORLD - FIGHTER_R - 2);
  }

  private resolve(f: Fighter) {
    const R = FIGHTER_R;
    // Hindernisse sind in allen Rasterzellen ihres Rechtecks eingetragen: ein kleiner Rand reicht
    this.query(f.x - R - 45, f.y - R - 45, f.x + R + 45, f.y + R + 45, (o) => {
      if (o.circle) {
        const dx = f.x - o.x, dy = f.y - o.y, d = Math.hypot(dx, dy), m = R + o.r;
        if (d < m && d > 0.001) {
          f.x = o.x + (dx / d) * m;
          f.y = o.y + (dy / d) * m;
        }
      } else {
        const r = o.rect;
        const cx = clamp(f.x, r.x, r.x + r.w), cy = clamp(f.y, r.y, r.y + r.h);
        const dx = f.x - cx, dy = f.y - cy, d = Math.hypot(dx, dy);
        if (d < R) {
          if (d > 0.001) {
            f.x = cx + (dx / d) * R;
            f.y = cy + (dy / d) * R;
          } else {
            // Mittelpunkt im Rechteck: zur nächsten Kante schieben
            const l = f.x - r.x, rr = r.x + r.w - f.x, t = f.y - r.y, b = r.y + r.h - f.y;
            const m = Math.min(l, rr, t, b);
            if (m === l) f.x = r.x - R;
            else if (m === rr) f.x = r.x + r.w + R;
            else if (m === t) f.y = r.y - R;
            else f.y = r.y + r.h + R;
          }
        }
      }
    });
    this.keepOutOfRiver(f);
    this.keepOnLand(f);
  }

  /** liegt der Punkt im Fluss (nicht auf einer Brücke) oder in einem Teich? */
  private wet(x: number, y: number, pad = 0) {
    if (!isLand(x, y, 40 - pad)) return true;
    const rv = this.map.river, pts = rv.pts;
    if (!this.onBridge(x, y)) {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1;
        const t = clamp(((x - a.x) * vx + (y - a.y) * vy) / l2, 0, 1);
        if (Math.hypot(x - a.x - vx * t, y - a.y - vy * t) < rv.width / 2 + pad) return true;
      }
    }
    return this.map.ponds.some((pd) => Math.hypot(pd.x - x, pd.y - y) < pd.r + pad);
  }

  /** Punkt an Land: liegt er im Wasser, wird der nächste trockene Punkt gesucht */
  private dryPoint(x: number, y: number) {
    if (!this.wet(x, y, 12)) return { x, y };
    for (let r = 20; r < 700; r += 20) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
        const px = clamp(x + Math.cos(a) * r, 60, WORLD - 60), py = clamp(y + Math.sin(a) * r, 60, WORLD - 60);
        if (!this.wet(px, py, 20)) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  /** Brücke, auf deren Deck der Punkt liegt (zwischen den Geländern), sonst null */
  onBridge(x: number, y: number) {
    const rv = this.map.river, half = (rv.width + 150) / 2;
    for (const b of rv.bridges) {
      const ca = Math.cos(b.angle), sa = Math.sin(b.angle), dx = x - b.x, dy = y - b.y;
      const along = dx * ca + dy * sa, across = -dx * sa + dy * ca;
      if (Math.abs(along) < 60 && Math.abs(across) < half) return b;
    }
    return null;
  }

  /** exakte Wasserprüfung entlang der Flusslinie: wer im Fluss steht (und nicht auf einer Brücke), wird ans Ufer geschoben */
  private keepOutOfRiver(f: Fighter) {
    const rv = this.map.river, pts = rv.pts;
    // weit weg vom Fluss: nichts zu tun
    const bb = this.riverBox ??= (() => { const m = rv.width + 60; return { x0: Math.min(...pts.map((p) => p.x)) - m, x1: Math.max(...pts.map((p) => p.x)) + m, y0: Math.min(...pts.map((p) => p.y)) - m, y1: Math.max(...pts.map((p) => p.y)) + m }; })();
    if (f.x < bb.x0 || f.x > bb.x1 || f.y < bb.y0 || f.y > bb.y1) return;
    const half = rv.width / 2 + FIGHTER_R * 0.5;
    let best = Infinity, nx = 0, ny = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1;
      const t = clamp(((f.x - a.x) * vx + (f.y - a.y) * vy) / l2, 0, 1);
      const px = a.x + vx * t, py = a.y + vy * t;
      const d = Math.hypot(f.x - px, f.y - py);
      if (d < best) { best = d; nx = px; ny = py; }
    }
    if (best >= half || this.onBridge(f.x, f.y)) return;
    let dx = f.x - nx, dy = f.y - ny;
    if (best < 0.001) { dx = 1; dy = 0; best = 1; }
    f.x = nx + (dx / best) * half;
    f.y = ny + (dy / best) * half;
  }

  // ---------- Online: Hilfen für den Abgleich ----------
  private netT = new Map<number, { x: number; y: number; z: number; aim: number }>();
  private fmap: Map<number, Fighter> | null = null;
  fighterMap() { return (this.fmap ??= new Map(this.fighters.map((f) => [f.id, f]))); }
  netContainers() { return this.containers; }
  netTarget(f: Fighter) {
    let t = this.netT.get(f.id);
    if (!t) { t = { x: f.x, y: f.y, z: f.z, aim: f.aim }; this.netT.set(f.id, t); }
    return t;
  }
  /** Gast: gelandetes Versorgungspaket als Kiste mit der Nummer des Gastgebers anlegen */
  netAddAirdrop(id: number, x: number, y: number) {
    const o = this.addObstacle({ kind: 'airdrop', x, y, r: 28, w: 56, h: 56 });
    if (o) o.id = id;
    return o;
  }
  /** Gast: zwischen den Paketen weich zu den Zielpositionen gleiten, Kugeln und Pakete weiterbewegen */
  private updateView(dtMs: number) {
    const dt = Math.min(dtMs, 100) / 1000;
    this.time += Math.min(dtMs, 100);
    const k = 1 - Math.exp(-dt * 14);
    for (const f of this.fighters) {
      const t = this.netT.get(f.id);
      if (!t) continue;
      if (Math.hypot(t.x - f.x, t.y - f.y) > 400) { f.x = t.x; f.y = t.y; }
      else { f.x += (t.x - f.x) * k; f.y += (t.y - f.y) * k; }
      f.z += (t.z - f.z) * k;
      f.aim += wrap(t.aim - f.aim) * Math.min(1, k * 1.5);
      if (f.isPlayer || Math.abs(t.x - f.x) + Math.abs(t.y - f.y) > 1) { f.moveX = Math.sign(t.x - f.x) * Math.min(1, Math.abs(t.x - f.x) / 20); f.moveY = Math.sign(t.y - f.y) * Math.min(1, Math.abs(t.y - f.y) / 20); }
    }
    for (const b of this.bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
    for (const d of this.airdrops) if (!d.obstacle) d.z = Math.max(0, d.z - 75 * dt);
    const p = this.player;
    if (!p.alive && (!this.spectate || !this.spectate.alive)) this.spectate = this.teammates(p).find((x) => x.alive) ?? this.nextSpectate(p);
  }

  /** kurz die Steuerung des Online-Mitspielers einsetzen (Eingaben, Aufheben, Waffe in der Nähe) */
  private asRemote(fn: () => void) {
    const r = this.remote!;
    const keep = { input: this.input, pick: this.pick, near: this.nearbyWeapon };
    this.input = r.input; this.pick = r.pick; this.nearbyWeapon = r.nearbyWeapon;
    try { fn(); } finally {
      r.pick = this.pick; r.nearbyWeapon = this.nearbyWeapon;
      this.input = keep.input; this.pick = keep.pick; this.nearbyWeapon = keep.near;
    }
  }

  private handlePlayer(f: Fighter, now: number, dt: number) {
    let mx = this.input.mx, my = this.input.my;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    if (f.phase === 'plane') return;
    // langsamer nur, solange geschossen wird (Zielen ohne Schießen gibt es nicht)
    f.aiming = f.phase === 'ground' && (this.input.firing || now - f.lastShot < 250);
    this.drive(f, mx, my, this.speedOf(f), dt);
    f.moveX = mx;
    f.moveY = my;
    if (f.downed && (mx || my)) f.aim = rotateTo(f.aim, Math.atan2(my, mx), 0.15);
    if (f.phase !== 'ground' || f.downed) return;
    if (this.input.reload) this.startReload(f, now);
    if (this.input.pickup && this.nearbyWeapon && !this.nearbyWeapon.taken && (!this.pick || this.pick.loot !== this.nearbyWeapon)) {
      this.pick = { loot: this.nearbyWeapon, t: 0, total: PICK_TIME.weapon };
    }
    this.updatePlayerPick(f, dt);
  }

  /** nach dem Tod: Mörder zuschauen, sonst irgendeinem Überlebenden */
  nextSpectate(dead: Fighter | null): Fighter | null {
    if (dead?.killedBy && dead.killedBy.alive) return dead.killedBy;
    return this.fighters.find((x) => x.alive && x.phase === 'ground') ?? null;
  }

  // ---------- Bewegung ----------

  /** Laufgeschwindigkeit: Waffe, Zielen und Heilen machen langsamer */
  speedOf(f: Fighter) {
    if (f.phase === 'fall') return f.z > CHUTE_Z ? 0 : f.isPlayer ? 150 : 140;
    if (f.downed) return 48;
    const base = f.isPlayer ? PLAYER_SPEED : BOT_SPEED;
    return base * f.weapon.moveMul * (f.aiming ? 0.7 : 1) * (f.healUntil ? 0.5 : 1);
  }

  /** Weiches Beschleunigen/Abbremsen statt sofortiger Richtungswechsel */
  private drive(f: Fighter, dx: number, dy: number, speed: number, dt: number) {
    // Freifall: Bewegung kommt allein aus updateDrop (Gleiten und Pendeln)
    if (f.phase === 'fall' && f.z > CHUTE_Z) return;
    const active = dx !== 0 || dy !== 0;
    // scharfer Richtungswechsel kostet bis zu 10 % Tempo
    const cur = Math.hypot(f.vx, f.vy), want = Math.hypot(dx, dy);
    if (active && cur > 30 && want > 0) {
      const dot = (f.vx * dx + f.vy * dy) / (cur * want);
      // nur ein kleiner Tempoverlust bei Kehrtwenden (max. 5 %)
      speed *= 1 - 0.05 * (1 - dot) / 2;
    }
    const tx = dx * speed, ty = dy * speed;
    const rate = f.phase === 'fall' ? 2.5 : active ? 8 : 11;
    const k = 1 - Math.exp(-dt * rate);
    f.vx += (tx - f.vx) * k;
    f.vy += (ty - f.vy) * k;
    if (!active && Math.hypot(f.vx, f.vy) < 4) { f.vx = 0; f.vy = 0; }
    const ox = f.x, oy = f.y;
    this.move(f, f.vx, f.vy, dt);
    // an Wänden nicht weiter "anschieben"
    if (dt > 0 && f.phase === 'ground') {
      f.vx = lerpN(f.vx, (f.x - ox) / dt, 0.5);
      f.vy = lerpN(f.vy, (f.y - oy) / dt, 0.5);
    }
    f.moving = f.phase === 'ground' && Math.hypot(f.vx, f.vy) > 25;
  }

  /** Spieler zielt selbst; optionale Zielhilfe für Touch */
  private playerAim(f: Fighter, now: number) {
    const a = this.input.aim;
    if (a !== null && this.input.fpp) {
      // Ich-Perspektive: Figur schaut immer in Blickrichtung
      f.aim = a;
    } else if (a !== null && this.input.firing) {
      // nur beim Schießen zum Ziel drehen (sofort, damit der Schuss sitzt)
      f.aim = a;
    } else if (now - f.lastShot < 300) {
      // kurz nach dem Schuss in Schussrichtung bleiben
    } else if (f.moveX || f.moveY) {
      // sonst immer in Laufrichtung (WASD / linker Stick) schauen
      f.aim = rotateTo(f.aim, Math.atan2(f.moveY, f.moveX), 0.25);
    }
    if (this.input.firing && !f.healUntil) this.tryFire(f, now);
    else if (f.mag < f.weapon.mag && f.ammo > 0 && now - f.lastShot > 1500) this.startReload(f, now);
  }

  // ---------- Kampf ----------

  private updateCombat(f: Fighter, now: number) {
    if (f.reloading && now >= f.reloadUntil) {
      const take = Math.min(f.weapon.mag - f.mag, f.ammo);
      f.mag += take;
      f.ammo -= take;
      f.reloading = false;
    }
    if (f.healUntil && now >= f.healUntil) {
      f.healUntil = 0;
      f.hp = Math.min(100, f.hp + f.healAmt);
      this.events.push({ type: 'heal', f });
    }
    if (f.isPlayer) {
      if (this.remote && f === this.remote.f) this.asRemote(() => this.playerAim(f, now));
      else this.playerAim(f, now);
      return;
    }
    if (now >= f.nextScan) {
      f.nextScan = now + 140 + Math.random() * 80;
      const t = this.findTarget(f, now);
      if (t !== f.target) {
        const since = f.targetSince;
        f.target = t;
        // findTarget kann eine Reaktionszeit (in der Zukunft) gesetzt haben
        f.targetSince = since > now ? since : now;
      }
    }
    if (f.target && (!f.target.alive || f.target.phase !== 'ground')) f.target = null;
    if (f.target) f.memory = { who: f.target, x: f.target.x, y: f.target.y, t: now };
    else if (f.memory && (!f.memory.who.alive || now - f.memory.t > 6000)) f.memory = null;

    // Raketenwerfer: Gegner, der sich gerade hinter Deckung versteckt hat, wird herausgesprengt
    if (!f.target && f.weapon.splash && f.memory && now - f.memory.t < 2500 && f.mag > 0 && !f.reloading) {
      const m = f.memory, d = Math.hypot(m.x - f.x, m.y - f.y);
      if (d > f.weapon.splash + 40 && d < f.weapon.range) {
        f.aim = rotateTo(f.aim, Math.atan2(m.y - f.y, m.x - f.x), 0.35);
        if (Math.abs(wrap(Math.atan2(m.y - f.y, m.x - f.x) - f.aim)) < 0.08) this.tryFire(f, now);
        return;
      }
    }

    // Bots drehen sich mit begrenzter Geschwindigkeit (wie ein Mensch mit der Maus)
    const maxTurn = (8 + 4 * f.skill) * this.dt;
    const turn = (to: number, k: number) => { const s = wrap(to - f.aim) * k; f.aim += clamp(s, -maxTurn, maxTurn); };
    if (f.target) {
      turn(Math.atan2(f.target.y - f.y, f.target.x - f.x) + f.aimError, 0.35);
    } else if (now < f.lookUntil) {
      // umschauen oder zu einem Geräusch drehen
      turn(f.lookAngle, 0.12);
    } else if (f.moveX || f.moveY) {
      turn(Math.atan2(f.moveY, f.moveX), 0.2);
    }

    // Scharfschützen warten auf einen ruhigen Moment, statt sofort abzudrücken
    const settle = (f.weapon.id === 'sniper' ? 950 : 650) / f.skill;
    const canFire = f.target && !f.healUntil && now - f.targetSince > settle;
    if (canFire) this.tryFire(f, now);
    // nachladen, wenn niemand zu sehen ist (schwache Bots vergessen es manchmal eine Weile)
    else if (!f.target && f.mag < f.weapon.mag && f.ammo > 0 && now - f.lastShot > (f.skill < 1 && f.id % 3 === 0 ? 4000 : 1500)) this.startReload(f, now);
  }

  private findTarget(f: Fighter, now: number): Fighter | null {
    let best: Fighter | null = null;
    // volle Waffenreichweite von Anfang an (nur ganz leicht zurückhaltender in den ersten Sekunden am Boden)
    const ramp = clamp(0.9 + ((now - PLANE_TIME) / 60000) * 0.1, 0.9, 1);
    const styleK = f.style === 'aggro' ? 1.05 : f.style === 'careful' ? 0.95 : 1;
    // ohne Waffe nur Gegner direkt in der Nähe angreifen, sonst zuerst Waffe suchen
    let bestD = f.weapon.id === 'fists' ? 95 : f.weapon.range * (f.isPlayer ? 1 : ramp * styleK);
    if (!f.isPlayer && f.weapon.id !== 'fists') {
      const attacked = now - f.lastHitAt < 3000;
      // Feuer-Entfernung: wechselt alle paar Sekunden leicht; wer schon kämpft oder beschossen wird, nutzt die volle Reichweite
      if (now > f.engageUntil) { f.engageNow = Math.min(1, f.engageBase * (0.8 + Math.random() * 0.4)); f.engageUntil = now + 5000 + Math.random() * 6000; }
      if (!attacked && !f.target) bestD *= f.engageNow;
      // Ratte: bis zu den Top 5 nur kämpfen, wenn sie angegriffen wird oder jemand ganz nah ist
      if (f.persona === 'rat' && !attacked && this.aliveCount() > 5) bestD *= 0.6;
      // Looter: erst ausrüsten, vorher nur in der Nähe kämpfen
      else if (f.persona === 'looter' && !attacked && !this.geared(f, now)) bestD *= 0.85;
      else if (f.persona === 'hunter') bestD *= 1.06;
    }
    let heard: Fighter | null = null, heardD = Infinity;
    // im Team: Gegner, gegen die Mitspieler gerade kämpfen (oder die einen Mitspieler umgehauen haben), zählen näher
    const focus = new Set<Fighter>();
    if (this.mode !== 'solo' && !f.isPlayer) for (const m of this.teammates(f)) {
      if (!m.alive) continue;
      const fo = m.downed ? m.downedBy : this.foeOf(m);
      if (fo && fo.alive) focus.add(fo);
    }
    for (const o of this.fighters) {
      if (o === f || !o.alive || o.phase !== 'ground' || this.ally(o, f)) continue;
      const raw = Math.hypot(o.x - f.x, o.y - f.y);
      // Niedergeschlagene werden erledigt, wenn kein stehender Gegner näher ist
      const d = raw * (o.downed ? 1.25 : 1) * (focus.has(o) ? 0.72 : 1);
      if (f.isPlayer) {
        if (d >= bestD || (o.inBush && d > 140 && now - o.lastFiredAt > 900) || !this.hasLOS(f.x, f.y, o.x, o.y)) continue;
        best = o; bestD = d; continue;
      }
      // Wahrnehmung der Bots: genau wie dein Bildschirm (rundum, auch hinter sich),
      // aber nicht unter fremde Dächer und nicht in Büsche hinein
      if (!this.sees(f, o, now)) {
        // außerhalb des Bildschirms: nur Schüsse sind zu hören
        if (now - o.lastFiredAt < 1200 && raw < 750 && raw < heardD) { heardD = raw; heard = o; }
        continue;
      }
      if (d >= bestD) continue;
      // sichtbar, aber hinter einem Hindernis: Position bekannt (wie für dich), schießen geht erst mit freier Linie
      if (!this.hasLOS(f.x, f.y, o.x, o.y)) {
        if (!f.memory || f.memory.who === o || now - f.memory.t > 1500) f.memory = { who: o, x: o.x, y: o.y, t: now };
        continue;
      }
      best = o;
      bestD = d;
    }
    if (!f.isPlayer && heard && !best && now > f.lookUntil - 300) {
      // Geräusch: kurz hinschauen, die Stelle grob merken
      f.lookAngle = Math.atan2(heard.y - f.y, heard.x - f.x) + (Math.random() - 0.5) * 0.4;
      f.lookUntil = now + 900 + Math.random() * 500;
      if (!f.memory || now - f.memory.t > 1500) f.memory = { who: heard, x: heard.x + (Math.random() - 0.5) * 120, y: heard.y + (Math.random() - 0.5) * 120, t: now };
    }
    if (!f.isPlayer && best && best !== f.target) {
      // Reaktionszeit wie bei einem Menschen, wenn jemand neu auftaucht
      const known = f.memory?.who === best && now - f.memory.t < 3000;
      if (!known) f.targetSince = now + (80 + Math.random() * 220) / f.skill;
    }
    return best;
  }

  private tryFire(f: Fighter, now: number) {
    // Bots mit leerer Waffe ohne Vorrat schlagen mit den Fäusten zu
    const w = f.dry && !f.isPlayer ? WEAPONS.fists : f.weapon;
    if (w.id === 'fists') {
      if (now - f.lastShot < w.rate) return;
      f.lastShot = now;
      f.lastFiredAt = now;
      // Gegner direkt vor einem treffen
      let hit: Fighter | null = null, bd = w.range + FIGHTER_R;
      for (const o of this.fighters) {
        if (o === f || !o.alive || o.phase !== 'ground' || this.ally(o, f)) continue;
        const d = Math.hypot(o.x - f.x, o.y - f.y);
        const diff = Math.abs(wrap(Math.atan2(o.y - f.y, o.x - f.x) - f.aim));
        if (d < bd && diff < 1.0) { bd = d; hit = o; }
      }
      this.events.push({ type: 'punch', f, hit: !!hit });
      if (hit) {
        this.events.push({ type: 'hit', x: hit.x, y: hit.y, color: hit.color, big: true, byPlayer: f === this.player, by: f });
        this.damage(hit, f.isPlayer ? w.damage : w.damage * 0.85, f, false, w.name);
      }
      return;
    }
    if (w.id === 'minigun') {
      // Läufe müssen erst hochdrehen
      if (now - f.lastTrigger > 250) f.spinStart = now;
      f.lastTrigger = now;
      if (now - f.spinStart < 450) return;
    } else {
      f.lastTrigger = now;
    }
    if (f.reloading || now - f.lastShot < w.rate) return;
    if (f.mag <= 0) {
      this.startReload(f, now);
      return;
    }
    // Bots schießen mit Automatikwaffen kurze Feuerstöße mit kleinen Pausen
    const auto = w.id === 'smg' || w.id === 'rifle' || w.id === 'minigun';
    if (!f.isPlayer && auto) {
      if (now < f.burstPause) return;
      if (f.burstLeft <= 0) f.burstLeft = w.id === 'minigun' ? 12 + Math.floor(Math.random() * 10) : 4 + Math.floor(Math.random() * 5);
      if (--f.burstLeft <= 0) f.burstPause = now + 160 + Math.random() * 240;
    }
    f.mag--;
    f.lastShot = now;
    f.lastFiredAt = now;
    const extra = f.isPlayer ? 0 : 0.12;
    // Raketen starten in der Körpermitte, damit sie an einer Wand direkt vor einem sicher explodieren
    const mo = w.splash ? 4 : 20;
    const sx = f.x + Math.cos(f.aim) * mo, sy = f.y + Math.sin(f.aim) * mo;
    for (let i = 0; i < w.pellets; i++) {
      const a = f.aim + (Math.random() - 0.5) * 2 * (w.spread + extra);
      this.bullets.push({
        id: this.ids++, x: sx, y: sy, vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed,
        owner: f, gold: w.tier === 5, dmg: f.isPlayer ? w.damage : w.damage * 0.85, traveled: 0, range: w.range * (w.splash ? 1 : 1.6), weapon: w.name, wid: w.id, dead: false, eff: w.range, strayed: false,
      });
    }
    if (!f.isPlayer) {
      // Bots: ungenauer auf Distanz, direkt nach dem Erfassen und nach eigenen Treffern
      const d = f.target ? Math.hypot(f.target.x - f.x, f.target.y - f.y) : w.range;
      const warm = Math.max(0, 1 - (now - f.targetSince) / 1400) * 0.3;
      const flinch = now < f.flinchUntil ? 0.35 : 0;
      // im Laufen ungenauer als im Stehen
      const run = Math.min(1, Math.hypot(f.vx, f.vy) / BOT_SPEED) * 0.13;
      f.aimError = ((Math.random() - 0.5) * 2 * (0.12 + (d / w.range) * 0.3 + warm + flinch + run)) / f.skill;
    }
    this.shotsHeard.push({ x: f.x, y: f.y, t: now, by: f });
    if (this.shotsHeard.length > 40) this.shotsHeard.shift();
    this.events.push({ type: 'shot', f, x: f.x + Math.cos(f.aim) * (w.length + 14), y: f.y + Math.sin(f.aim) * (w.length + 14), angle: f.aim, wid: w.id });
    if (f.mag === 0) this.startReload(f, now);
  }

  startReload(f: Fighter, now: number) {
    if (f.weapon.id === 'fists') return;
    if (f.reloading || f.ammo <= 0 || f.mag >= f.weapon.mag) return;
    f.reloading = true;
    f.reloadUntil = now + f.weapon.reload;
  }

  startHeal(f: Fighter, now: number) {
    if (f.healUntil || f.hp >= 100 || (f.medkits <= 0 && f.bigmeds <= 0)) return;
    // großes Medikit bei viel Schaden, sonst kleines
    const big = f.bigmeds > 0 && (f.hp <= 45 || f.medkits <= 0);
    if (big) { f.bigmeds--; f.healAmt = 70; f.healTotal = 3000; }
    else { f.medkits--; f.healAmt = 30; f.healTotal = 1600; }
    f.healUntil = now + f.healTotal;
  }

  private updateBullets(dt: number) {
    for (const b of this.bullets) {
      const dx = b.vx * dt, dy = b.vy * dt;
      const nx = b.x + dx, ny = b.y + dy;
      const seg2 = dx * dx + dy * dy || 1;
      let hitT = 1;
      let hitF: Fighter | null = null;
      let hitO = false;
      for (const f of this.fighters) {
        if (!f.alive || f === b.owner || f.phase !== 'ground' || this.ally(f, b.owner)) continue;
        const t = clamp(((f.x - b.x) * dx + (f.y - b.y) * dy) / seg2, 0, 1);
        const cx = b.x + dx * t - f.x, cy = b.y + dy * t - f.y;
        if (cx * cx + cy * cy <= (FIGHTER_R + 4) ** 2 && t < hitT) {
          hitT = t;
          hitF = f;
        }
      }
      this.query(Math.min(b.x, nx), Math.min(b.y, ny), Math.max(b.x, nx), Math.max(b.y, ny), (o) => {
        if (!o.blocks) return;
        const t = segRect(b.x, b.y, nx, ny, o.rect);
        if (t !== null && t < hitT) {
          hitT = t;
          hitO = true;
          hitF = null;
        }
      });
      const hx = b.x + dx * hitT, hy = b.y + dy * hitT;
      const splash = WEAPONS[b.wid].splash;
      if (splash && (hitF || hitO || b.traveled + Math.sqrt(seg2) >= b.range)) {
        this.explode(hitF || hitO ? hx : nx, hitF || hitO ? hy : ny, splash, b);
        b.dead = true;
        continue;
      }
      if (hitF) {
        const f = hitF as Fighter;
        // Bots untereinander etwas weniger Schaden: Runden bleiben länger spannend
        if (!f.isPlayer && !b.owner.isPlayer) b.dmg *= 0.6;
        this.events.push({ type: 'hit', x: hx, y: hy, color: f.color, big: true, byPlayer: b.owner === this.player, by: b.owner });
        this.damage(f, b.dmg, b.owner, false, b.weapon);
        b.dead = true;
      } else if (hitO) {
        this.events.push({ type: 'hit', x: hx, y: hy, color: 0xd8d0c0, big: false, byPlayer: b.owner === this.player, by: b.owner });
        b.dead = true;
      } else {
        b.x = nx;
        b.y = ny;
        b.traveled += Math.sqrt(seg2);
        if (b.traveled >= b.range) b.dead = true;
        else if (!b.strayed && b.traveled > b.eff) {
          // jenseits der genauen Reichweite: Kugel weicht ab und verliert Wucht
          b.strayed = true;
          const w = WEAPONS[b.wid];
          const a = Math.atan2(b.vy, b.vx) + (Math.random() - 0.5) * 2 * (w.spread * 2 + 0.12);
          const sp = Math.hypot(b.vx, b.vy);
          b.vx = Math.cos(a) * sp;
          b.vy = Math.sin(a) * sp;
          b.dmg *= 0.6;
        }
      }
    }
    this.bullets = this.bullets.filter((b) => !b.dead);
  }

  private explode(x: number, y: number, r: number, b: Bullet) {
    this.events.push({ type: 'explode', x, y, r });
    for (const f of this.fighters) {
      if (!f.alive || f.phase !== 'ground' || (f !== b.owner && this.ally(f, b.owner))) continue;
      const d = Math.hypot(f.x - x, f.y - y);
      if (d > r + FIGHTER_R) continue;
      // hinter dünner Deckung trifft die Druckwelle noch, wenn man nah dran ist
      if (!this.hasLOS(x, y, f.x, f.y) && d > r * 0.55) continue;
      const k = Math.max(0.25, 1 - d / (r + FIGHTER_R));
      // auch der Schütze selbst bekommt vollen Schaden, wenn er im Explosionsradius steht
      this.damage(f, b.dmg * k, b.owner, false, b.weapon);
    }
  }

  // ---------- Versorgungspakete ----------

  private updateAirdrops(now: number, dt: number) {
    if (this.nextAirdrop < AIRDROP_TIMES.length && now >= AIRDROP_TIMES[this.nextAirdrop]) {
      this.nextAirdrop++;
      const c = this.zoneNext.r > 0 ? this.zoneNext : this.zoneCur;
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * c.r * 0.7;
      const p = this.findFreeNear(c.x + Math.cos(a) * d, c.y + Math.sin(a) * d);
      const drop: Airdrop = { id: this.ids++, x: p.x, y: p.y, z: AIRDROP_Z, obstacle: null };
      this.airdrops.push(drop);
      this.events.push({ type: 'airdrop', d: drop });
      this.events.push({ type: 'toast', text: 'Versorgungspaket im Anflug!', color: '#ffa726' });
    }
    for (const d of this.airdrops) {
      if (d.obstacle) continue;
      d.z -= 75 * dt;
      if (d.z <= 0) {
        d.z = 0;
        d.obstacle = this.addObstacle({ kind: 'airdrop', x: d.x, y: d.y, r: 28, w: 56, h: 56 });
        // niemand soll im Paket stecken
        for (const f of this.fighters) if (f.alive && f.phase === 'ground') this.resolve(f);
        this.events.push({ type: 'airdropLand', d });
      }
    }
  }

  damage(f: Fighter, amount: number, attacker: Fighter | null, ignoreArmor: boolean, weapon: string) {
    if (!f.alive) return;
    // wen greift wer an (Mitspieler helfen gezielt beim selben Gegner)
    if (attacker && attacker !== f) { attacker.foe = f; attacker.foeAt = this.time; }
    if (f.downed) {
      f.downHp -= amount;
      this.events.push({ type: 'damage', f, amount: Math.round(amount), byPlayer: attacker === this.player, toPlayer: f === this.player, shield: false, fromX: attacker ? attacker.x : null, fromY: attacker ? attacker.y : null, by: attacker });
      if (f.downHp <= 0) this.kill(f, attacker ?? f.downedBy, weapon);
      return;
    }
    let dmg = amount;
    const shield = !ignoreArmor && f.armor > 0;
    if (shield) {
      const a = Math.min(f.armor, dmg * 0.6);
      f.armor -= a;
      dmg -= a;
    }
    f.hp -= dmg;
    if (attacker === this.player && f !== this.player) this.stats.damage += amount;
    if (attacker && attacker !== f) {
      this.fights.push({ x: (f.x + attacker.x) / 2, y: (f.y + attacker.y) / 2, t: this.time, a: attacker, v: f });
      if (this.fights.length > 40) this.fights.shift();
    }
    if (attacker) {
      f.lastAttacker = attacker;
      f.lastHitAt = this.time;
      if (!f.isPlayer) f.flinchUntil = this.time + 600;
    }
    this.events.push({
      type: 'damage', f, amount: Math.round(f === this.player ? dmg : amount), byPlayer: attacker === this.player, toPlayer: f === this.player, shield,
      fromX: attacker ? attacker.x : null, fromY: attacker ? attacker.y : null, by: attacker,
    });
    if (f.hp <= 0) {
      if (this.mode !== 'solo' && this.teamStanding(f)) this.knockDown(f, attacker);
      else this.kill(f, attacker, weapon);
    }
  }

  private kill(f: Fighter, attacker: Fighter | null, weapon: string) {
    f.alive = false;
    f.hp = 0;
    f.target = null;
    f.diedAt = this.time;
    const self = attacker === f;
    f.killedBy = attacker;
    if (attacker && !self) attacker.kills++;
    if (attacker === this.player && !self) this.stats.weaponKills[weapon] = (this.stats.weaponKills[weapon] ?? 0) + 1;
    const drops: LootKind[] = [];
    if (f.weapon.id !== 'fists') drops.push(wKind(f.weapon.id, f.weapon.tier));
    // die ganze Munition fällt heraus, je Sorte ein Stapel
    const amounts = new Map<number, number>();
    for (const t of AMMO_TYPES) if (f.bag[t] > 0) { amounts.set(drops.length, f.bag[t]); drops.push(`a:${t}`); f.bag[t] = 0; }
    if (f.armor >= 50) drops.push('armor');
    else if (f.armor >= 20) drops.push('armor25');
    const off = Math.random() * Math.PI;
    drops.forEach((k, i) => {
      const a = off + (i / drops.length) * Math.PI * 2;
      const r = drops.length > 4 ? 40 : 32;
      const l = this.spawnLoot(f.x + Math.cos(a) * r, f.y + Math.sin(a) * r, k);
      if (amounts.has(i)) l.amount = amounts.get(i);
    });
    f.downed = false;
    const alive = this.aliveCount();
    this.events.push({
      type: 'kill', f,
      killer: self ? 'Selbst' : attacker ? attacker.name : 'Zone',
      victim: f.name,
      weapon: attacker ? weapon : 'Zone',
      mine: attacker === this.player && !self,
      me: f === this.player,
      by: attacker,
    });
    this.checkTeams();
    if (this.over) return;
    if (f === this.player && this.aliveTeams().has(this.player.team)) {
      // Spieler ist raus, das Team kämpft weiter: automatisch zuschauen
      this.spectate = this.teammates(f).find((x) => x.alive) ?? null;
      this.events.push({ type: 'playerOut' });
    }
    void alive;
  }

  /** Team ausgelöscht, wenn niemand mehr steht; Sieg, wenn nur noch ein Team lebt */
  private checkTeams() {
    if (this.mode !== 'solo') {
      for (const team of this.aliveTeams()) {
        const members = this.fighters.filter((x) => x.team === team && x.alive);
        if (members.length && members.every((x) => x.downed)) {
          for (const m of members) this.kill(m, m.downedBy, 'Niedergeschlagen');
          return;
        }
      }
    }
    if (this.over) return;
    const teams = this.aliveTeams();
    const mine = this.player.team;
    if (!teams.has(mine)) this.endGame(false, teams.size + 1);
    else if (teams.size === 1) this.endGame(true, 1);
  }

  private knockDown(f: Fighter, by: Fighter | null) {
    f.downed = true;
    f.hp = 0;
    f.downHp = 100;
    f.downedBy = by;
    f.reviveT = 0;
    f.target = null;
    f.reloading = false;
    f.healUntil = 0;
    this.events.push({ type: 'down', f, by });
    this.checkTeams();
  }

  /** Niedergeschlagene bluten aus; Teamkameraden in der Nähe beleben wieder */
  private updateDowned(dt: number) {
    for (const f of this.fighters) {
      if (!f.alive || !f.downed) continue;
      // nach ca. 30 Sekunden ausgeblutet
      f.downHp -= dt * 100 / 30;
      if (f.downHp <= 0) { this.kill(f, f.downedBy, 'Verblutet'); continue; }
      const helper = this.fighters.find((x) => x !== f && x.alive && !x.downed && x.phase === 'ground' && this.ally(x, f) && Math.hypot(x.x - f.x, x.y - f.y) < 55);
      if (helper) {
        f.reviveT += dt;
        if (f.reviveT >= 3.5) {
          f.downed = false;
          f.hp = 30;
          f.reviveT = 0;
          this.events.push({ type: 'revive', f });
        }
      } else {
        f.reviveT = Math.max(0, f.reviveT - dt * 2);
      }
    }
  }

  private endGame(win: boolean, place: number) {
    if (this.over) return;
    this.over = true;
    this.result = { win, place, kills: this.player.kills, time: this.time, teams: this.teamCount() };
    recordResult(place, this.player.kills, win);
    this.events.push({ type: 'gameover', result: this.result });
  }

  // ---------- Bots ----------

  /** gut ausgerüstet: brauchbare Waffe und etwas Schild (oder die Runde läuft schon lange) */
  private geared(f: Fighter, now: number) {
    return (weaponScore(f.weapon) >= 3 && f.armor >= 25) || now > PLANE_TIME + 120000;
  }

  /** Zone aus Sicht eines Bots: je nach Persönlichkeit früher oder später zur nächsten Zone */
  private botSafe(f: Fighter, now: number): Circle {
    if (this.zoneState === 'shrink') return this.zoneNext;
    if (this.zoneState === 'wait' && PHASES[this.phase].wait - (now - this.phaseStart) < 12000 + f.rotEarly) return this.zoneNext;
    return this.zoneCur;
  }

  /** Zielpunkt der Rotation in der nächsten Zone (pro Bot und Phase fest, damit nicht alle zur Mitte laufen) */
  private rotPoint(f: Fighter, c: Circle) {
    const key = this.phase * 10 + (c === this.zoneNext ? 1 : 0);
    if (f.rotKey !== key) {
      f.rotKey = key;
      // manche bleiben am Rand der neuen Zone (auf der Seite, von der sie kommen), die meisten gehen weiter rein
      const edge = (f.style === 'careful' || f.persona === 'hunter') && Math.random() < 0.4;
      const a = edge ? Math.atan2(f.y - c.y, f.x - c.x) + (Math.random() - 0.5) * 1.1 : Math.random() * Math.PI * 2;
      const rr = edge ? c.r * (0.72 + Math.random() * 0.13) : Math.sqrt(Math.random()) * c.r * 0.55;
      const rp = this.landPoint(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr, 200);
      f.rotX = rp.x;
      f.rotY = rp.y;
    }
    return { x: f.rotX, y: f.rotY };
  }

  /** Dritt-Partei: frischer Kampf in Hörweite, an dem der Bot nicht beteiligt ist */
  private thirdParty(f: Fighter, now: number) {
    if (f.weapon.id === 'fists') return null;
    const top5 = this.aliveCount() <= 5;
    // Third-Partying: fast alle machen mit, wenn sie fit und bewaffnet sind (Jäger aus größerer Entfernung)
    const fit = f.hp > 55;
    const range = !fit ? 0
      : f.persona === 'hunter' ? 1100
      : f.persona === 'rat' ? (top5 ? 800 : 0)
      : f.persona === 'looter' ? (this.geared(f, now) ? 800 : 500)
      : f.skill >= 1 ? 850 : 600;
    if (!range) return null;
    for (let i = this.fights.length - 1; i >= 0; i--) {
      const h = this.fights[i];
      if (now - h.t > 4000) break;
      if (h.a === f || h.v === f || this.ally(h.a, f) || this.ally(h.v, f)) continue;
      const d = Math.hypot(h.x - f.x, h.y - f.y);
      if (d > 120 && d < range) return h;
    }
    return null;
  }

  /** nächste Heilung (Medikit) in der Nähe */
  private nearestHeal(f: Fighter) {
    let best: Loot | null = null, bd = 800;
    for (const l of this.loot) {
      if (l.taken || (l.kind !== 'medkit' && l.kind !== 'bigmed')) continue;
      const d = Math.hypot(l.x - f.x, l.y - f.y);
      if (d < bd) { bd = d; best = l; }
    }
    return best;
  }

  /** Versorgungspaket in Reichweite, das sich lohnt */
  private airdropGoal(f: Fighter) {
    if (f.persona === 'rat' && this.aliveCount() > 5) return null;
    const range = f.persona === 'hunter' ? 1600 : f.persona === 'looter' ? 1400 : f.persona === 'camper' ? 600 : f.weapon.id === 'fists' ? 500 : 1150;
    let best: { x: number; y: number } | null = null, bd = range;
    for (const d of this.airdrops) {
      if (d.obstacle && d.obstacle.opened) continue;
      const dist = Math.hypot(d.x - f.x, d.y - f.y);
      if (dist < bd) { bd = dist; best = { x: d.x, y: d.y }; }
    }
    return best;
  }

  /** Haus halten: Platz innen an der Tür, Blick nach draußen */
  private holdSpot(f: Fighter, hi: number) {
    const h = this.houses[hi];
    if (f.holdHouse !== hi && h.doors.length) {
      const d = h.doors[f.id % h.doors.length];
      f.holdHouse = hi;
      f.holdX = d.x - d.nx * 75;
      f.holdY = d.y - d.ny * 75;
      f.holdAim = Math.atan2(d.ny, d.nx);
    }
    return f.holdHouse === hi ? { x: f.holdX, y: f.holdY } : null;
  }

  safeCircle(now: number): Circle {
    if (this.zoneState === 'shrink') return this.zoneNext;
    if (this.zoneState === 'wait' && PHASES[this.phase].wait - (now - this.phaseStart) < 12000) return this.zoneNext;
    return this.zoneCur;
  }

  private think(f: Fighter, now: number) {
    f.nextThink = now + 220 + Math.random() * 120;
    if (f.phase === 'fall') {
      // im Freifall folgt jeder seiner festen Bahn, gelenkt wird erst am Schirm
      if (f.z > CHUTE_Z) { f.moveX = f.moveY = 0; return; }
      const lead = this.mode !== 'solo' ? (f.team === this.player.team ? this.player : f.leader) : null;
      // nur wer mit dem Anführer landen will, steuert zu ihm; die anderen bleiben bei ihrem eigenen Platz
      if (lead && lead.alive && lead.phase !== 'ground' && f.dropGroup === 0) { f.landX = lead.x + ((f.id % 3) - 1) * 90; f.landY = lead.y + ((f.id % 2) ? 70 : -70); }
      const dx = f.landX - f.x, dy = f.landY - f.y, d = Math.hypot(dx, dy);
      f.moveX = d > 20 ? dx / d : 0;
      f.moveY = d > 20 ? dy / d : 0;
      return;
    }
    const safe = this.botSafe(f, now);
    const dSafe = Math.hypot(safe.x - f.x, safe.y - f.y) || 1;
    // gierige Looter sammeln in den ersten Zonen noch im Sturm weiter (manche erwischt es dabei)
    const greedy = f.persona === 'looter' && this.phase < 2 && f.hp > 70 && !!f.lootTarget;
    const outside = dSafe > Math.max(40, safe.r * 0.8) && !greedy;
    const inHouse = this.houseAt(f.x, f.y);
    if (inHouse >= 0) f.visited.add(inHouse);
    const t = f.target;
    let dx = 0, dy = 0;
    let goal: { x: number; y: number } | null = null;
    let sg: { x: number; y: number } | null = null;
    if (this.mode !== 'solo') {
      const mates = this.teammates(f).filter((x) => x.alive && x.phase === 'ground');
      if (f.downed) {
        // zum nächsten stehenden Teamkameraden kriechen
        const m = mates.filter((x) => !x.downed).sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y))[0];
        f.moveX = m ? Math.sign(m.x - f.x) * Math.min(1, Math.abs(m.x - f.x) / 60) : 0;
        f.moveY = m ? Math.sign(m.y - f.y) * Math.min(1, Math.abs(m.y - f.y) / 60) : 0;
        if (f.moveX || f.moveY) f.aim = rotateTo(f.aim, Math.atan2(f.moveY, f.moveX), 0.3);
        return;
      }
      // niedergeschlagenen Teamkameraden wiederbeleben, wenn kein Gegner in Sicht
      const hurt = mates.find((x) => x.downed && Math.hypot(x.x - f.x, x.y - f.y) < 900);
      if (hurt) {
        // nur EINER belebt wieder (der nächste Bot), die anderen sichern mit Abstand und Feuerschutz
        const standing = mates.filter((x) => !x.downed && !x.isPlayer);
        standing.push(f);
        const reviver = standing.sort((a, b) => Math.hypot(a.x - hurt.x, a.y - hurt.y) - Math.hypot(b.x - hurt.x, b.y - hurt.y))[0];
        const threat = hurt.downedBy && hurt.downedBy.alive ? hurt.downedBy : t;
        // erst wiederbeleben, wenn gerade keiner auf einen schießt und kein Gegner nah ist
        if (reviver === f && (!t || Math.hypot(t.x - f.x, t.y - f.y) > 600) && now - f.lastHitAt > 1500) {
          this.goTo(f, hurt.x, hurt.y, now, 30);
          return;
        }
        if (!t) {
          // Sicherungsposition: verteilt um den Verletzten, Richtung Gefahr, nicht alle auf einem Fleck
          const base = threat ? Math.atan2(threat.y - hurt.y, threat.x - hurt.x) : (f.id * 2.4) % (Math.PI * 2);
          const slot = ((f.id % 3) - 1) * 0.9;
          const gx = hurt.x + Math.cos(base + slot) * 200, gy = hurt.y + Math.sin(base + slot) * 200;
          const d = Math.hypot(gx - f.x, gy - f.y);
          this.goTo(f, gx, gy, now, 25);
          if (threat) f.aim = rotateTo(f.aim, Math.atan2(threat.y - f.y, threat.x - f.x), 0.25);
          else if (d <= 25) f.aim = rotateTo(f.aim, base + slot, 0.2);
          return;
        }
        // mit Ziel: normal kämpfen (Feuerschutz), aber den Verletzten nicht zu weit zurücklassen
      }
    }

    if (f.lootTarget && (f.lootTarget.taken || now > f.lootUntil)) f.lootTarget = null;

    const alive = this.aliveCount();
    const tD = t ? Math.hypot(t.x - f.x, t.y - f.y) : 0;
    // Rückzug: stark angeschlagen und unter Beschuss -> echt fliehen, dann Heilung suchen und zurückkommen
    if (t && f.hp < (f.style === 'aggro' ? 25 : 40) && t.hp > f.hp + 10 && now > f.retreatUntil + 4000 && f.skill >= 0.8) {
      f.retreatUntil = now + 2600;
      f.revengeUntil = now + 20000;
      const c = this.findCover(f, t);
      if (c) { f.coverX = c.x; f.coverY = c.y; f.coverUntil = now + 2600; }
    }
    // unter Beschuss und angeschlagen: Deckung hinter einem Hindernis suchen; Vorsichtige spielen generell aus der Deckung
    const needCover = (f.hp < 65 && now - f.lastHitAt < 1500) || (f.reloading && f.skill >= 1) || (f.mag === 0 && f.weapon.id !== 'fists')
      || (f.style === 'careful' && tD > 220 && f.skill >= 1);
    if (t && f.style !== 'aggro' && needCover && now > f.coverUntil && (f.skill >= 1 || Math.random() < 0.4)) {
      const c = this.findCover(f, t);
      if (c) { f.coverX = c.x; f.coverY = c.y; f.coverUntil = now + 3200; }
    }
    // Mitspieler, die denselben Gegner angreifen (für Flankieren)
    const flankMate = t && this.mode !== 'solo'
      ? this.teammates(f).find((m) => m.alive && !m.isPlayer && !m.downed && m.target === t && m.id < f.id) ?? null : null;
    if (now < f.coverUntil && !outside) {
      dx = f.coverX - f.x;
      dy = f.coverY - f.y;
      const atCover = Math.hypot(dx, dy) < 22;
      if (atCover) { dx = 0; dy = 0; } else goal = { x: f.coverX, y: f.coverY };
      // in Deckung nachladen, bevor das Magazin ganz leer ist
      if (atCover && now >= f.peekUntil && f.mag < f.weapon.mag * 0.6) this.startReload(f, now);
      // Peeken: kurz zur Seite raus, schießen, zurück; starke Bots wechseln dabei die Seite
      const m = f.memory;
      if (atCover && m && !f.reloading && f.mag > 0 && f.hp > 30 && now > f.retreatUntil) {
        if (now > f.peekNext) {
          if (f.skill >= 1.3) f.peekSide *= -1;
          else if (Math.random() < 0.25) f.peekSide *= -1;
          f.peekUntil = now + 550 + Math.random() * 450;
          f.peekNext = f.peekUntil + 700 + Math.random() * 900;
          f.coverUntil = Math.max(f.coverUntil, f.peekNext + 200);
        }
        if (now < f.peekUntil) {
          const ang = Math.atan2(m.y - f.y, m.x - f.x) + (Math.PI / 2) * f.peekSide;
          dx = Math.cos(ang); dy = Math.sin(ang); goal = null;
        }
      }
    } else if (now < f.retreatUntil && t) {
      // Flucht weg vom Angreifer
      const ang = Math.atan2(t.y - f.y, t.x - f.x);
      dx = -Math.cos(ang) + Math.cos(ang + Math.PI / 2) * f.strafe * 0.4;
      dy = -Math.sin(ang) + Math.sin(ang + Math.PI / 2) * f.strafe * 0.4;
    } else if (t) {
      const ang = Math.atan2(t.y - f.y, t.x - f.x);
      const d = tD;
      const fleeHp = f.style === 'careful' ? 45 : f.style === 'aggro' ? 15 : 30;
      const unarmedVsGun = f.weapon.id === 'fists' && t.weapon.id !== 'fists' && d > 70;
      if ((f.hp < fleeHp && t.hp > f.hp + 15) || unarmedVsGun) {
        dx = -Math.cos(ang);
        dy = -Math.sin(ang);
      } else if (t.reloading && f.skill >= 1 && f.weapon.id !== 'fists' && d < f.weapon.range && d > 70) {
        // Gegner lädt nach: gute Bots stürmen direkt drauf zu
        dx = Math.cos(ang); dy = Math.sin(ang);
      } else if (flankMate) {
        // Flankieren: einer bindet von vorne, dieser läuft seitlich herum
        const base = Math.atan2(flankMate.y - t.y, flankMate.x - t.x) + (f.id % 2 ? 1.35 : -1.35);
        const pref = Math.max(120, f.weapon.range * 0.5);
        const gx = t.x + Math.cos(base) * pref, gy = t.y + Math.sin(base) * pref;
        dx = gx - f.x; dy = gy - f.y;
        if (Math.hypot(dx, dy) < 40) { dx = Math.cos(ang + Math.PI / 2) * f.strafe; dy = Math.sin(ang + Math.PI / 2) * f.strafe; }
      } else {
        // Wunschentfernung je Waffe: Schrotflinte nah ran, Scharfschütze weit weg
        const PREF: Record<WeaponId, number> = { fists: 20, shotgun: 105, smg: 165, pistol: 195, rifle: 275, minigun: 240, rocket: 300, sniper: 470 };
        let pref = Math.min(PREF[f.weapon.id], f.weapon.range * 0.85) * (f.style === 'aggro' ? 0.8 : f.style === 'careful' ? 1.15 : 1);
        // Taktik: angeschlagene Gegner bedrängen, mit größerer Reichweite auf Abstand halten
        if (t.hp + t.armor < 45 && f.hp > 55) pref = Math.min(pref, 140);
        else if (f.skill >= 1 && t.weapon.range < f.weapon.range * 0.8) pref = Math.max(pref, f.weapon.range * 0.7);
        const radial = d > pref + 50 ? 1 : d < pref - 50 ? -0.8 : 0;
        // Ausweichen: ruhiger als früher, seltener die Seite wechseln, ab und zu kurz stehen bleiben
        if (now > f.strafeUntil) {
          if (Math.random() < 0.55) f.strafe *= -1;
          f.strafeUntil = now + 500 + Math.random() * 900 / f.skill;
          if (f.skill >= 1 && Math.random() < 0.2) f.stopUntil = now + 200 + Math.random() * 250;
        }
        // wichtige Schüsse (Scharfschütze, Rakete): gute Bots bleiben dafür kurz stehen
        const bigShot = (f.weapon.id === 'sniper' || f.weapon.id === 'rocket') && f.skill >= 1 && f.mag > 0 && now - f.lastShot > f.weapon.rate - 350;
        if (now < f.stopUntil || bigShot) { dx = 0; dy = 0; }
        else {
          dx = Math.cos(ang) * radial + Math.cos(ang + Math.PI / 2) * f.strafe * 0.75;
          dy = Math.sin(ang) * radial + Math.sin(ang + Math.PI / 2) * f.strafe * 0.75;
        }
      }
      if (outside) {
        dx += ((safe.x - f.x) / dSafe) * 1.5;
        dy += ((safe.y - f.y) / dSafe) * 1.5;
      }
    } else if (outside) {
      // Rotation: früh/spät je nach Bot, zu einem eigenen Punkt in der Zone (über Brücken, siehe unten)
      goal = this.rotPoint(f, safe);
      // weite Wege: über Deckung (Häuser, Felsen, Bäume) statt quer übers offene Feld
      const wp = this.rotWaypoint(f, goal, now);
      if (wp) goal = wp;
      dx = goal.x - f.x;
      dy = goal.y - f.y;
    } else if (f.lastAttacker && f.lastAttacker.alive && now - f.lastHitAt < 2500 && now > f.retreatUntil) {
      goal = { x: f.lastAttacker.x, y: f.lastAttacker.y };
      dx = goal.x - f.x;
      dy = goal.y - f.y;
    } else if ((sg = this.supportGoal(f, now))) {
      // Mitspieler kämpft: hingehen und seitlich versetzt unterstützen
      goal = sg;
      dx = goal.x - f.x; dy = goal.y - f.y;
      if (Math.hypot(dx, dy) < 30) { dx = 0; dy = 0; goal = null; }
    } else if ((sg = this.searchGoal(f, now))) {
      // Gegner aus den Augen verloren: zur letzten Stelle, dann die Umgebung absuchen
      goal = sg;
      dx = goal.x - f.x; dy = goal.y - f.y;
    } else if (f.pickLoot && !f.pickLoot.taken && Math.hypot(f.pickLoot.x - f.x, f.pickLoot.y - f.y) < PICKUP_R) {
      // stehen bleiben, bis der Gegenstand aufgehoben ist
      dx = 0; dy = 0;
    } else if (f.hp < 60 && this.nearestHeal(f)) {
      // nach dem Rückzug: Heilung holen
      const h = this.nearestHeal(f)!;
      goal = { x: h.x, y: h.y };
      dx = h.x - f.x; dy = h.y - f.y;
    } else if (now < f.revengeUntil && f.hp >= 70 && f.lastAttacker && f.lastAttacker.alive && Math.hypot(f.lastAttacker.x - f.x, f.lastAttacker.y - f.y) < 1000) {
      // geheilt: zurück zum Angreifer
      goal = { x: f.lastAttacker.x, y: f.lastAttacker.y };
      dx = goal.x - f.x; dy = goal.y - f.y;
    } else if (now < f.commitUntil && Math.hypot(f.commitX - f.x, f.commitY - f.y) > 50) {
      // Vorhaben durchziehen (Versorgungspaket, Kampfgeräusch, Dritt-Partei)
      goal = { x: f.commitX, y: f.commitY };
      dx = goal.x - f.x; dy = goal.y - f.y;
    } else if (inHouse >= 0 && f.weapon.id !== 'fists' && ((f.persona === 'camper' && now < f.campUntil + 15000) || ((f.style === 'careful' || f.persona === 'camper') && this.heardFight(f, now)))) {
      // Haus verteidigen: innen an der Tür warten statt rauszulaufen
      const sp = this.holdSpot(f, inHouse);
      if (sp) {
        dx = sp.x - f.x; dy = sp.y - f.y; goal = sp;
        if (Math.hypot(dx, dy) < 16) { dx = 0; dy = 0; goal = null; f.aim = rotateTo(f.aim, f.holdAim, 0.25); }
      }
    } else if (this.airdropGoal(f)) {
      // Versorgungspaket: hinlaufen, dort entstehen Kämpfe
      goal = this.airdropGoal(f)!;
      dx = goal.x - f.x; dy = goal.y - f.y;
      if (Math.hypot(dx, dy) < 50) { dx = 0; dy = 0; } else this.commit(f, goal, now);
    } else if (this.thirdParty(f, now)) {
      // Dritt-Partei: zum Kampf, nah dran den schwächeren Beteiligten angreifen
      const h = this.thirdParty(f, now)!;
      const parts = [h.a, h.v].filter((x) => x.alive && x.phase === 'ground' && !this.ally(x, f));
      const weak = parts.sort((p, q) => (p.hp + p.armor) - (q.hp + q.armor))[0];
      if (weak && Math.hypot(weak.x - f.x, weak.y - f.y) < f.weapon.range && this.hasLOS(f.x, f.y, weak.x, weak.y)) {
        f.target = weak; f.targetSince = now - 300;
      }
      goal = { x: h.x, y: h.y };
      dx = h.x - f.x; dy = h.y - f.y;
      this.commit(f, goal, now);
    } else if (f.persona === 'rat' && alive > 5 && this.heardFight(f, now)) {
      // Ratte: weg von Kämpfen
      const h = this.heardFight(f, now)!;
      dx = f.x - h.x; dy = f.y - h.y;
      goal = this.awayPoint(f, dx, dy);
      this.commit(f, goal, now);
    } else if (this.heardFight(f, now) && f.persona !== 'camper' && f.persona !== 'looter') {
      const h = this.heardFight(f, now)!;
      const bold = f.weapon.id !== 'fists' && f.hp > 60 && f.skill > 1.2;
      // Mutige laufen zum Kampf, Vorsichtige weichen aus
      dx = (h.x - f.x) * (bold ? 1 : -1);
      dy = (h.y - f.y) * (bold ? 1 : -1);
      goal = bold ? { x: h.x, y: h.y } : this.awayPoint(f, dx, dy);
      this.commit(f, goal, now);
    } else {
      if (!f.lootTarget) {
        const l = this.findUsefulTarget(f, safe);
        if (l) {
          f.lootTarget = l;
          f.lootUntil = now + 7000;
        }
      }
      const geared = this.geared(f, now);
      // Camper: ausgerüstet ein Haus in der Zone suchen und halten
      if (f.persona === 'camper' && f.weapon.id !== 'fists' && (geared || !f.lootTarget) && inHouse < 0) {
        const hs = this.houses.map((h, i) => ({ h, i })).filter(({ h }) => (h.x - safe.x) ** 2 + (h.y - safe.y) ** 2 < (safe.r * 0.75) ** 2)
          .sort((p, q) => Math.hypot(p.h.x - f.x, p.h.y - f.y) - Math.hypot(q.h.x - f.x, q.h.y - f.y))[0];
        if (hs && Math.random() < 0.15 && Math.hypot(hs.h.x - f.x, hs.h.y - f.y) < 900) { f.campX = hs.h.x; f.campY = hs.h.y; f.campUntil = now + 2000; f.lootTarget = null; }
      }
      // Ratten (und vorsichtige Bots) verstecken sich in Büschen
      const hideChance = f.persona === 'rat' && alive > 5 ? 0.15 : f.style === 'careful' ? 0.06 : 0;
      if (!f.lootTarget && hideChance && now > f.campUntil + (f.persona === 'rat' ? 2000 : 8000) && Math.random() < hideChance) {
        const b = this.bushes.filter((b) => (b.x - safe.x) ** 2 + (b.y - safe.y) ** 2 < (safe.r * 0.8) ** 2)
          .sort((a, c) => ((a.x - f.x) ** 2 + (a.y - f.y) ** 2) - ((c.x - f.x) ** 2 + (c.y - f.y) ** 2))[0];
        if (b && Math.hypot(b.x - f.x, b.y - f.y) < 700) { f.campX = b.x; f.campY = b.y; f.campUntil = now + 9000 + Math.random() * 8000; }
      }
      // Jäger: ausgerüstet aktiv Gegner suchen (zuletzt gesehen oder der nächste in der Gegend)
      let hunt: { x: number; y: number } | null = null;
      if (f.persona === 'hunter' && weaponScore(f.weapon) >= 2 && f.hp > 50) {
        // nur, was er weiß: zuletzt gesehen oder gehörte Schüsse (kein Blick durch Wände)
        if (f.memory && now - f.memory.t < 6000) hunt = { x: f.memory.x, y: f.memory.y };
        else {
          const h = this.lastShotNear(f, now, 1100);
          if (h) hunt = { x: h.x, y: h.y };
        }
      }
      if (now < f.campUntil) {
        goal = { x: f.campX, y: f.campY };
        dx = f.campX - f.x;
        dy = f.campY - f.y;
        if (Math.hypot(dx, dy) < 14) { dx = 0; dy = 0; }
      } else if (this.followGap(f) > (now < PLANE_TIME + 90000 ? 950 : 650)) {
        // nicht zu weit vom Team weg (anfangs looten alle eigenständig, später bleibt man enger zusammen)
        const lead = this.teamLead(f)!;
        goal = this.regroupPoint(f, lead);
        dx = goal.x - f.x;
        dy = goal.y - f.y;
      } else if (hunt && (geared || !f.lootTarget)) {
        goal = hunt;
        dx = hunt.x - f.x; dy = hunt.y - f.y;
      } else if (f.lootTarget) {
        dx = f.lootTarget.x - f.x;
        dy = f.lootTarget.y - f.y;
        goal = { x: f.lootTarget.x, y: f.lootTarget.y };
        // an der Kiste stehen bleiben, bis sie offen ist
        if (Math.hypot(dx, dy) < 50 && 'kind' in f.lootTarget && isContainer(f.lootTarget as Obstacle)) {
          dx = 0;
          dy = 0;
        }
      } else if (this.endgame() && this.endSpot(f, safe)) {
        // Rundenende: gute Position in Deckung halten und sich umschauen statt herumzulaufen
        const e = this.endSpot(f, safe)!;
        goal = e;
        dx = e.x - f.x; dy = e.y - f.y;
        if (Math.hypot(dx, dy) < 20) { dx = 0; dy = 0; goal = null; }
      } else {
        if (now > f.wanderUntil || Math.hypot(f.wanderX - f.x, f.wanderY - f.y) < 60) {
          const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * safe.r * 0.7;
          const wp = this.landPoint(safe.x + Math.cos(a) * rr, safe.y + Math.sin(a) * rr, 200);
          f.wanderX = wp.x;
          f.wanderY = wp.y;
          f.wanderUntil = now + 4000 + Math.random() * 4000;
        }
        dx = f.wanderX - f.x;
        dy = f.wanderY - f.y;
        goal = { x: f.wanderX, y: f.wanderY };
      }
    }

    let len = Math.hypot(dx, dy);
    if (len > 0) {
      dx /= len; dy /= len;
      if (goal) {
        // Wegsuche: um Wände herum, durch Türen, über Brücken
        const nd = this.navDir(f, goal.x, goal.y, now);
        if (nd) { dx = nd.x; dy = nd.y; len = 1; }
        // vor dem Betreten eines Hauses kurz durch die Tür schauen (nicht immer)
        const hi = !t && inHouse < 0 ? this.houseAt(goal.x, goal.y) : -1;
        if (hi >= 0 && f.peekedHouse !== hi) {
          const h = this.houses[hi];
          const door = h.doors.find((dd) => Math.hypot(dd.x + dd.nx * 55 - f.x, dd.y + dd.ny * 55 - f.y) < 50);
          if (door) {
            f.peekedHouse = hi;
            if (Math.random() < 0.55) { f.doorWaitUntil = now + 300 + Math.random() * 450; f.lookAngle = Math.atan2(-door.ny, -door.nx); f.lookUntil = f.doorWaitUntil; }
          }
        }
      }
      if (now < f.doorWaitUntil && !t) { dx = 0; dy = 0; len = 0; }
    }
    const moved = Math.hypot(f.x - f.lastX, f.y - f.lastY);
    if (len > 0 && moved < 6 && now > f.avoidUntil) {
      // hängt fest: Weg neu berechnen und kurz ausweichen
      f.pathAt = 0;
      f.avoidUntil = now + (f.path ? 250 : 500) + Math.random() * 300;
      f.avoidAngle = (Math.random() < 0.5 ? 1 : -1) * (Math.PI / 2 + Math.random() * 0.6);
      if (!f.path) { f.lootTarget = null; f.wanderUntil = 0; }
    }
    f.lastX = f.x;
    f.lastY = f.y;
    if (now < f.avoidUntil && len > 0) {
      const a = Math.atan2(dy, dx) + f.avoidAngle;
      dx = Math.cos(a);
      dy = Math.sin(a);
    }
    if (!t && now > f.lookUntil + 700) {
      // umschauen: im Stehen öfter, beim Laufen ab und zu ein Blick zur Seite
      const standing = !dx && !dy;
      if (Math.random() < (standing ? 0.3 : 0.06)) {
        f.lookAngle = standing ? Math.random() * Math.PI * 2 : Math.atan2(dy, dx) + (Math.random() < 0.5 ? 1 : -1) * (0.8 + Math.random() * 1.0);
        f.lookUntil = now + 500 + Math.random() * (standing ? 900 : 400);
      } else if (!standing && f.skill < 1.3 && Math.random() < 0.012) {
        // kleiner menschlicher Fehler: kurz zögern und sich orientieren
        f.doorWaitUntil = now + 350 + Math.random() * 500;
        f.lookAngle = Math.random() * Math.PI * 2; f.lookUntil = f.doorWaitUntil;
      }
    }
    f.moveX = dx;
    f.moveY = dy;
  }

  /**
   * Richtung zum Ziel über das Laufraster: geradeaus, wenn frei, sonst entlang eines berechneten Weges
   * (um Häuser, Zäune und Felsen herum, durch Türen, über Brücken).
   */
  private navDir(f: Fighter, gx: number, gy: number, now: number): { x: number; y: number } | null {
    const d = Math.hypot(gx - f.x, gy - f.y);
    if (d < 1) return null;
    if (d < 45 || this.nav.clear(f.x, f.y, gx, gy)) { f.path = null; return { x: (gx - f.x) / d, y: (gy - f.y) / d }; }
    let p = f.path;
    if (!p || f.pathI >= p.length || now > f.pathAt + 3500 || Math.hypot(f.pathGX - gx, f.pathGY - gy) > 140) {
      if (this.navBudget <= 0) {
        // keine Rechenzeit mehr in diesem Bild: einfache Tür-/Brücken-Regel, im nächsten Bild wird geplant
        const r = this.houseRoute(f, gx, gy) ?? this.bridgeRoute(f, gx, gy);
        if (r) { const rl = Math.hypot(r.x - f.x, r.y - f.y) || 1; return { x: (r.x - f.x) / rl, y: (r.y - f.y) / rl }; }
        return { x: (gx - f.x) / d, y: (gy - f.y) / d };
      } else {
        this.navBudget--;
        p = f.path = this.nav.find(f.x, f.y, gx, gy);
        f.pathI = 0; f.pathAt = now; f.pathGX = gx; f.pathGY = gy;
        if (!p) return { x: (gx - f.x) / d, y: (gy - f.y) / d };
      }
    }
    // nächsten Wegpunkt wählen: erreichte überspringen, Abkürzungen nehmen
    for (let k = 0; k < 2 && f.pathI < p.length - 1; k++) {
      const n = p[f.pathI + 1];
      if (Math.hypot(p[f.pathI].x - f.x, p[f.pathI].y - f.y) < 26 || this.nav.clear(f.x, f.y, n.x, n.y)) f.pathI++;
      else break;
    }
    const w = p[f.pathI];
    const wd = Math.hypot(w.x - f.x, w.y - f.y);
    if (wd < 20 && f.pathI === p.length - 1) { f.path = null; return { x: (gx - f.x) / d, y: (gy - f.y) / d }; }
    // weggeschoben worden: beim nächsten Mal neu planen
    if (wd > 160 && !this.nav.clear(f.x, f.y, w.x, w.y)) f.pathAt = 0;
    return { x: (w.x - f.x) / (wd || 1), y: (w.y - f.y) / (wd || 1) };
  }

  /** zu einem Punkt laufen (mit Wegsuche), stehen bleiben im Umkreis stop */
  private goTo(f: Fighter, x: number, y: number, now: number, stop = 25) {
    if (Math.hypot(x - f.x, y - f.y) <= stop) { f.moveX = f.moveY = 0; return; }
    const d = this.navDir(f, x, y, now);
    f.moveX = d ? d.x : 0; f.moveY = d ? d.y : 0;
  }

  /**
   * Suche nach einem Gegner, den der Bot aus den Augen verloren hat: erst zur letzten Stelle,
   * dann zwei, drei Punkte in der Nähe (um Ecken schauen), nach einigen Sekunden aufgeben.
   */
  private searchGoal(f: Fighter, now: number): { x: number; y: number } | null {
    const m = f.memory;
    if (!m || f.weapon.id === 'fists' || f.dry || f.hp < 45) return null;
    if (f.persona === 'rat' && this.aliveCount() > 5) return null;
    if (f.persona === 'looter' && !this.geared(f, now)) return null;
    if (now - m.t > 8000 || !m.who.alive) return null;
    if (f.searchUntil < m.t) {
      // neue Suche
      f.searchX = m.x; f.searchY = m.y; f.searchStep = 0; f.searchUntil = now + 2500;
    } else if (Math.hypot(f.searchX - f.x, f.searchY - f.y) < 40 || now > f.searchUntil) {
      if (f.searchStep >= 2) return null;
      f.searchStep++;
      const a = Math.random() * Math.PI * 2, r = 120 + Math.random() * 140;
      const p = this.findFreeNear(m.x + Math.cos(a) * r, m.y + Math.sin(a) * r);
      f.searchX = p.x; f.searchY = p.y; f.searchUntil = now + 2500;
      f.lookAngle = Math.atan2(m.y - f.y, m.x - f.x); f.lookUntil = now + 600;
    }
    return { x: f.searchX, y: f.searchY };
  }

  /** zuletzt gehörter Schuss eines Gegners (größere Reichweite als heardFight, ältere Schüsse zählen auch) */
  private lastShotNear(f: Fighter, now: number, range: number) {
    for (let i = this.shotsHeard.length - 1; i >= 0; i--) {
      const h = this.shotsHeard[i];
      if (now - h.t > 6000) break;
      if (h.by === f || this.ally(h.by, f)) continue;
      if (Math.hypot(h.x - f.x, h.y - f.y) < range) return h;
    }
    return null;
  }

  /** letzte Phase der Runde: wenige Spieler oder kleine Zone */
  private endgame() {
    return this.aliveCount() <= 12 || this.phase >= PHASES.length - 3;
  }

  /** Position fürs Rundenende: neben einer Deckung in der sicheren Zone (pro Zone neu gewählt) */
  private endSpot(f: Fighter, safe: Circle): { x: number; y: number } | null {
    const key = this.phase * 10 + (safe === this.zoneNext ? 1 : 0);
    if (f.endKey !== key) {
      f.endKey = key;
      let best: { x: number; y: number } | null = null, bs = Infinity;
      const r = safe.r * 0.75;
      this.query(safe.x - r, safe.y - r, safe.x + r, safe.y + r, (o) => {
        if (!o.blocks || isContainer(o) || o.kind === 'wall') return;
        const dc = Math.hypot(o.x - safe.x, o.y - safe.y);
        if (dc > r) return;
        const sc = Math.hypot(o.x - f.x, o.y - f.y) + dc * 0.5 + Math.random() * 120;
        if (sc < bs) { bs = sc; best = { x: o.x, y: o.y }; }
      });
      const b = best as { x: number; y: number } | null;
      if (b) {
        // auf die Seite zur Zonenmitte (dort kommen weniger Gegner von hinten)
        const a = Math.atan2(safe.y - b.y, safe.x - b.x);
        const p = this.findFreeNear(b.x + Math.cos(a) * 70, b.y + Math.sin(a) * 70);
        f.endX = p.x; f.endY = p.y;
      } else { f.endX = NaN; }
    }
    return Number.isNaN(f.endX) ? null : { x: f.endX, y: f.endY };
  }

  /**
   * Sieht f den Kämpfer o? Gleicher Ausschnitt wie die Spieler-Kamera (schräg von oben:
   * nach oben weiter als nach unten), Leute unter einem fremden Dach und im Busch sind nicht zu sehen.
   */
  sees(f: Fighter, o: { x: number; y: number; inBush?: boolean; lastFiredAt?: number }, now: number) {
    const dx = o.x - f.x, dy = o.y - f.y;
    // fair in beide Richtungen: wer den Bot auf seinem Bildschirm sehen kann, wird auch vom Bot gesehen
    if (!inView(dx, dy) && !inView(-dx, -dy)) return false;
    const oh = this.houseAt(o.x, o.y);
    if (oh >= 0 && oh !== this.houseAt(f.x, f.y)) return false;
    if (o.inBush && Math.hypot(dx, dy) > 140 && now - (o.lastFiredAt ?? -1e9) > 900) return false;
    return true;
  }

  /** Gegner, gegen den ein Kämpfer gerade kämpft */
  private foeOf(x: Fighter): Fighter | null {
    const now = this.time;
    const c = x.isPlayer ? null : x.target;
    if (c && c.alive) return c;
    if (x.foe && x.foe.alive && now - x.foeAt < 4000) return x.foe;
    if (x.lastAttacker && x.lastAttacker.alive && now - x.lastHitAt < 4000) return x.lastAttacker;
    return null;
  }

  /** Mitspieler in der Nähe kämpft: Platz seitlich neben ihm, Richtung Gegner */
  private supportGoal(f: Fighter, now: number): { x: number; y: number } | null {
    if (this.mode === 'solo' || f.weapon.id === 'fists' || f.dry || f.hp < 40) return null;
    let best: { x: number; y: number } | null = null, bd = 1100;
    for (const m of this.teammates(f)) {
      if (!m.alive || m.downed || m.phase !== 'ground') continue;
      const fighting = now - m.lastFiredAt < 2500 || now - m.lastHitAt < 2500;
      if (!fighting) continue;
      const d = Math.hypot(m.x - f.x, m.y - f.y);
      if (d > bd) continue;
      const foe = this.foeOf(m);
      if (foe) {
        // seitlich versetzt (nicht direkt hinter dem Mitspieler in der Schusslinie)
        const a = Math.atan2(foe.y - m.y, foe.x - m.x), side = f.id % 2 ? 1 : -1;
        const p = { x: m.x + Math.cos(a) * 90 + Math.cos(a + side * Math.PI / 2) * 160, y: m.y + Math.sin(a) * 90 + Math.sin(a + side * Math.PI / 2) * 160 };
        best = this.findFreeNear(p.x, p.y);
      } else best = { x: m.x, y: m.y };
      bd = d;
    }
    return best;
  }

  /** zum Team zurück: nicht alle in dasselbe Haus drängeln, einer geht rein, die anderen sichern vor der Tür */
  private regroupPoint(f: Fighter, lead: Fighter) {
    const hi = this.houseAt(lead.x, lead.y);
    if (hi < 0 || this.houseAt(f.x, f.y) === hi) return { x: lead.x, y: lead.y };
    const inside = this.fighters.some((m) => m !== f && m !== lead && m.team === f.team && m.alive && !m.isPlayer && this.houseAt(m.x, m.y) === hi);
    if (!inside) return { x: lead.x, y: lead.y };
    const h = this.houses[hi], d = h.doors[f.id % h.doors.length] ?? h.doors[0];
    return d ? this.findFreeNear(d.x + d.nx * 130 + d.ny * 60 * (f.id % 2 ? 1 : -1), d.y + d.ny * 130 + d.nx * 60) : { x: lead.x, y: lead.y };
  }

  /** Vorhaben für 2,5 bis 4 Sekunden festhalten */
  private commit(f: Fighter, p: { x: number; y: number }, now: number) {
    if (now < f.commitUntil) return;
    f.commitX = p.x; f.commitY = p.y; f.commitUntil = now + 2500 + Math.random() * 1500;
  }

  /** Zwischenstation in Deckung auf dem Weg in die Zone */
  private rotWaypoint(f: Fighter, goal: { x: number; y: number }, now: number) {
    const dist = Math.hypot(goal.x - f.x, goal.y - f.y);
    if (dist < 650) return null;
    if (now < f.wpUntil && Math.hypot(f.wpX - f.x, f.wpY - f.y) > 45) return { x: f.wpX, y: f.wpY };
    const dir = Math.atan2(goal.y - f.y, goal.x - f.x);
    let best: { x: number; y: number } | null = null, bs = Infinity;
    this.query(f.x - 700, f.y - 700, f.x + 700, f.y + 700, (o) => {
      if (!o.blocks || isContainer(o) || o.kind === 'wall') return;
      const d = Math.hypot(o.x - f.x, o.y - f.y);
      if (d < 280 || d > 700) return;
      const off = Math.abs(wrap(Math.atan2(o.y - f.y, o.x - f.x) - dir));
      if (off > 0.55) return;
      const sc = off * 600 + Math.abs(d - 480);
      if (sc < bs) { bs = sc; best = { x: o.x, y: o.y }; }
    });
    for (const h of this.houses) {
      const d = Math.hypot(h.x - f.x, h.y - f.y);
      if (d < 300 || d > 800) continue;
      const off = Math.abs(wrap(Math.atan2(h.y - f.y, h.x - f.x) - dir));
      if (off > 0.5) continue;
      const sc = off * 600 + Math.abs(d - 500) - 60;
      if (sc < bs) { bs = sc; best = { x: h.x, y: h.y }; }
    }
    if (!best) return null;
    const b = best as { x: number; y: number };
    // neben die Deckung (Seite zum Ziel), nicht hinein
    const p = this.findFreeNear(b.x + Math.cos(dir) * 90, b.y + Math.sin(dir) * 90);
    f.wpX = p.x; f.wpY = p.y; f.wpUntil = now + 6000;
    return p;
  }

  /** Punkt in Fluchtrichtung (an Land) */
  private awayPoint(f: Fighter, dx: number, dy: number) {
    const l = Math.hypot(dx, dy) || 1;
    return this.landPoint(clamp(f.x + (dx / l) * 400, 80, WORLD - 80), clamp(f.y + (dy / l) * 400, 80, WORLD - 80), 150);
  }

  /** zuletzt gehörter Kampf in der Nähe (nicht vom Bot selbst oder seinem Team) */
  private heardFight(f: Fighter, now: number) {
    for (let i = this.shotsHeard.length - 1; i >= 0; i--) {
      const h = this.shotsHeard[i];
      if (now - h.t > 3000) break;
      if (h.by === f || this.ally(h.by, f)) continue;
      const d = Math.hypot(h.x - f.x, h.y - f.y);
      if (d > 150 && d < 750) return h;
    }
    return null;
  }

  /** Wegpunkt durch die nächste Tür, wenn das Ziel in einem anderen Haus (oder draußen) liegt */
  private houseRoute(f: Fighter, tx: number, ty: number): { x: number; y: number } | null {
    const hf = this.houseAt(f.x, f.y), ht = this.houseAt(tx, ty);
    if (hf === ht) return null;
    const pickDoor = (hi: number, fromX: number, fromY: number) => {
      const h = this.houses[hi];
      return h.doors.slice().sort((a, b) => Math.hypot(a.x - fromX, a.y - fromY) - Math.hypot(b.x - fromX, b.y - fromY))[0];
    };
    if (hf >= 0) {
      // erst zur Tür hinaus
      const d = pickDoor(hf, tx, ty);
      if (!d) return null;
      const inside = { x: d.x - d.nx * 40, y: d.y - d.ny * 40 }, out = { x: d.x + d.nx * 70, y: d.y + d.ny * 70 };
      return Math.hypot(inside.x - f.x, inside.y - f.y) < 35 ? out : inside;
    }
    const d = pickDoor(ht, f.x, f.y);
    if (!d) return null;
    const out = { x: d.x + d.nx * 70, y: d.y + d.ny * 70 }, inside = { x: d.x - d.nx * 60, y: d.y - d.ny * 60 };
    // vor der Tür: hinein; sonst erst vor die Tür
    const nearDoor = Math.hypot(out.x - f.x, out.y - f.y) < 45 || Math.hypot(d.x - f.x, d.y - f.y) < 50;
    return nearDoor ? inside : out;
  }

  /** Seite des Flusses (Vorzeichen des Abstands zur nächsten Flusslinie) */
  private riverSide(x: number, y: number) {
    const pts = this.map.river.pts;
    let best = Infinity, side = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy;
      const t = clamp(((x - a.x) * vx + (y - a.y) * vy) / l2, 0, 1);
      const px = a.x + vx * t, py = a.y + vy * t;
      const d = Math.hypot(x - px, y - py);
      if (d < best) { best = d; side = Math.sign(vx * (y - a.y) - vy * (x - a.x)); }
    }
    return { side, dist: best };
  }

  /** Wegpunkt über eine Brücke, wenn das Ziel auf der anderen Flussseite liegt */
  private bridgeRoute(f: Fighter, tx: number, ty: number): { x: number; y: number } | null {
    const me = this.riverSide(f.x, f.y), goal = this.riverSide(tx, ty);
    if (me.side === goal.side || me.side === 0 || goal.side === 0) return null;
    let best: { x: number; y: number } | null = null, bd = Infinity;
    for (const b of this.map.river.bridges) {
      const d = Math.hypot(b.x - f.x, b.y - f.y) + Math.hypot(b.x - tx, b.y - ty);
      if (d < bd) { bd = d; best = b; }
    }
    if (!best) return null;
    const b = this.map.river.bridges.find((x) => x === best)!;
    // erst vor die Brücke, dann geradeaus darüber
    const n = b.angle + Math.PI / 2, off = this.map.river.width / 2 + 110;
    const ax = b.x + Math.cos(n) * off * me.side, ay = b.y + Math.sin(n) * off * me.side;
    const near = Math.hypot(ax - f.x, ay - f.y);
    const onBridge = Math.hypot(b.x - f.x, b.y - f.y) < off;
    if (onBridge || near < 40) {
      return { x: b.x - Math.cos(n) * off * me.side, y: b.y - Math.sin(n) * off * me.side };
    }
    return { x: ax, y: ay };
  }

  /** Anführer, dem ein Bot im Team folgt (Spieler oder erster Bot) */
  private teamLead(f: Fighter): Fighter | null {
    if (this.mode === 'solo') return null;
    let lead = f.team === this.player.team ? this.player : f.leader;
    // Anführer tot: der erste lebende Mitspieler übernimmt (das Team spielt weiter zusammen)
    if (!lead || !lead.alive) lead = this.fighters.find((x) => x.team === f.team && x.alive && !x.isPlayer) ?? null;
    return lead && lead !== f && lead.alive && lead.phase === 'ground' ? lead : null;
  }

  private followGap(f: Fighter) {
    const lead = this.teamLead(f);
    return lead ? Math.hypot(lead.x - f.x, lead.y - f.y) : 0;
  }

  /** Deckungspunkt hinter einem Hindernis, vom Angreifer aus gesehen */
  private findCover(f: Fighter, from: Fighter): { x: number; y: number } | null {
    let best = null as { x: number; y: number } | null;
    let bd = Infinity;
    this.query(f.x - 320, f.y - 320, f.x + 320, f.y + 320, (o) => {
      if (!o.blocks || isContainer(o)) return;
      const ax = o.x - from.x, ay = o.y - from.y, al = Math.hypot(ax, ay) || 1;
      const size = o.circle ? o.r : Math.max(o.w, o.h) / 2;
      if (size > 140) return;
      const p = { x: o.x + (ax / al) * (size + 30), y: o.y + (ay / al) * (size + 30) };
      const d = Math.hypot(p.x - f.x, p.y - f.y);
      if (d < bd && this.isFree(p.x, p.y, 20)) { bd = d; best = p; }
    });
    return best;
  }

  private isUseful(f: Fighter, k: LootKind) {
    const at = ammoKind(k);
    if (at) {
      if (f.bag[at] >= AMMO[at].max) return false;
      // Bots: nur Munition für die eigene Waffe, bis der Vorrat gut gefüllt ist
      return f.isPlayer || (ammoOf(f.weapon.id) === at && f.bag[at] < AMMO[at].max * 0.7);
    }
    if (k === 'armor' || k === 'armor25') return f.armor < 100;
    // Heilung wird sofort verbraucht: nur nützlich, wenn Leben fehlt
    if (k === 'medkit') return f.hp < (f.isPlayer ? 100 : 85);
    if (k === 'bigmed') return f.hp < (f.isPlayer ? 100 : 60);
    // leere Waffe ohne Vorrat: jede andere Waffe hilft (kommt mit vollem Magazin)
    if (f.dry) return true;
    return weaponScore(parseWeapon(k)) > weaponScore(f.weapon) + 0.01;
  }

  /** ohne Waffe oder mit leerer Waffe */
  private hasNoWeapon(f: Fighter) {
    return f.weapon.id === 'fists' || f.dry;
  }

  private findUsefulTarget(f: Fighter, safe: Circle): Target | null {
    let best: Target | null = null;
    let bestD = (this.hasNoWeapon(f) ? 900 : 700) ** 2;
    const inSafe = (x: number, y: number) => (x - safe.x) ** 2 + (y - safe.y) ** 2 < safe.r * safe.r;
    const unarmed = this.hasNoWeapon(f);
    const myHouse = this.houseAt(f.x, f.y);
    for (const l of this.loot) {
      if (l.taken || !this.isUseful(f, l.kind)) continue;
      if (this.leaveForPlayer(f, l)) continue;
      // kein Röntgenblick: Loot im Haus kennt man erst, wenn man drin ist oder durch die Tür schaut
      if (l.house === undefined) l.house = this.houseAt(l.x, l.y);
      if (l.house >= 0 && l.house !== myHouse && !this.lookedInto(f, l.house)) continue;
      if (l.house < 0 && (myHouse >= 0 ? (l.x - f.x) ** 2 + (l.y - f.y) ** 2 > 260 * 260 : !inView(l.x - f.x, l.y - f.y, 1.25))) continue;
      // unbewaffnet: nur Waffen (oder Munition für die leere Waffe) zählen, und die stark bevorzugt
      if (unarmed && !l.kind.startsWith('w:') && ammoKind(l.kind) !== ammoOf(f.weapon.id)) continue;
      const d = ((l.x - f.x) ** 2 + (l.y - f.y) ** 2) * (unarmed ? 0.25 : 1);
      if (d < bestD && inSafe(l.x, l.y)) { best = l; bestD = d; }
    }
    // fallende Versorgungspakete: Landeplatz ansteuern
    for (const d of this.airdrops) {
      if (d.obstacle) continue;
      const dist = ((d.x - f.x) ** 2 + (d.y - f.y) ** 2) * (f.style === 'careful' ? 0.6 : 0.2);
      if (dist < bestD && inSafe(d.x, d.y)) { best = { x: d.x, y: d.y, get taken() { return !!d.obstacle; } }; bestD = dist; }
    }
    // Kisten sind wertvoll: zählen wie halbe Entfernung (im Haus nur, wenn man es kennt)
    for (const o of this.containers) {
      if (!isContainer(o) || o.opened) continue;
      if (o.kind === 'chest') { const hi = this.houseAt(o.x, o.y); if (hi >= 0 && hi !== myHouse && !this.lookedInto(f, hi)) continue; }
      const d = ((o.x - f.x) ** 2 + (o.y - f.y) ** 2) * (o.kind === 'crate' ? 0.5 : 0.2);
      if (d < bestD && inSafe(o.x, o.y)) { best = o; bestD = d; }
    }
    // nichts bekannt: das nächste unbekannte Haus durchsuchen (wie ein Spieler, der Raum für Raum lootet)
    if (!best && (unarmed || !this.geared(f, this.time))) {
      let bh = -1, bhd = 1000 * 1000;
      this.houses.forEach((h, hi) => {
        if (f.visited.has(hi) || !h.doors.length || !inSafe(h.x, h.y)) return;
        const d = (h.x - f.x) ** 2 + (h.y - f.y) ** 2;
        if (d < bhd) { bhd = d; bh = hi; }
      });
      if (bh >= 0) {
        const h = this.houses[bh], dr = h.doors[f.id % h.doors.length];
        const vis = f.visited;
        best = { x: dr.x - dr.nx * 70, y: dr.y - dr.ny * 70, get taken() { return vis.has(bh); } };
      }
    }
    return best;
  }

  /** Mitspieler lassen dir Sachen liegen, die du gut brauchen kannst und die näher bei dir liegen */
  private leaveForPlayer(f: Fighter, l: Loot) {
    const p = this.player;
    if (this.mode === 'solo' || f.team !== p.team || !p.alive || p.downed || p.phase !== 'ground') return false;
    if (l.kind === 'medkit' || l.kind === 'bigmed') return false;
    const dp = Math.hypot(l.x - p.x, l.y - p.y);
    if (dp > 260 || dp > Math.hypot(l.x - f.x, l.y - f.y) + 40) return false;
    if (l.kind.startsWith('w:')) return weaponScore(parseWeapon(l.kind)) > weaponScore(p.weapon) + 0.01;
    if (l.kind === 'armor' || l.kind === 'armor25') return p.armor < 100;
    const at = ammoKind(l.kind);
    return !!at && at === ammoOf(p.weapon.id) && p.bag[at] < AMMO[at].max * 0.6;
  }

  /** hat der Bot in dieses Haus geschaut? (drin gewesen oder steht nah an einer Tür) */
  private lookedInto(f: Fighter, hi: number) {
    if (f.visited.has(hi)) return true;
    for (const d of this.houses[hi].doors) if ((d.x - f.x) ** 2 + (d.y - f.y) ** 2 < 230 * 230) return true;
    return false;
  }

  // ---------- Loot & Kisten ----------

  /**
   * Karten-Munition wird beim ersten Näherkommen eines bewaffneten Kämpfers zu 60 %
   * auf dessen Sorte umgestellt. Nur außer Sicht des Spielers, damit nichts sichtbar wechselt.
   */
  private fitAmmo() {
    const pl = this.player;
    for (const l of this.loot) {
      if (!l.fresh || l.taken) continue;
      let best: Fighter | null = null, bd = 1500 * 1500, tooClose = false;
      for (const f of this.fighters) {
        if (!f.alive || f.phase !== 'ground') continue;
        const d = (f.x - l.x) ** 2 + (f.y - l.y) ** 2;
        if (d < 800 * 800 || (f === pl && d < 1100 * 1100)) { tooClose = true; break; }
        if (f.weapon.id !== 'fists' && d < bd) { bd = d; best = f; }
      }
      if (pl && pl.alive && pl.phase !== 'ground' && (pl.x - l.x) ** 2 + (pl.y - l.y) ** 2 < 1300 * 1300) tooClose = true;
      if (tooClose || !best) continue;
      l.fresh = false;
      if (Math.random() < 0.6) {
        const t = ammoOf(best.weapon.id)!;
        if (l.kind !== `a:${t}`) {
          l.kind = `a:${t}`;
          this.events.push({ type: 'take', loot: l });
          this.events.push({ type: 'loot', loot: l });
        }
      }
    }
  }

  private updatePickups() {
    this.nearbyWeapon = null;
    let nearD = 38 * 38, remD = 38 * 38;
    if (this.remote) this.remote.nearbyWeapon = null;
    for (const l of this.loot) {
      if (l.taken) continue;
      for (const f of this.fighters) {
        if (!f.alive || f.phase !== 'ground' || f.downed) continue;
        const d2 = (f.x - l.x) ** 2 + (f.y - l.y) ** 2;
        if (d2 > PICKUP_R * PICKUP_R) continue;
        if (!f.isPlayer) {
          if (!this.isUseful(f, l.kind)) continue;
          if (this.leaveForPlayer(f, l)) continue;
          // mitten im Beschuss nicht stehen bleiben, um zu heilen (erst in Deckung)
          if ((l.kind === 'medkit' || l.kind === 'bigmed') && f.target && this.time - f.lastHitAt < 2500 && f.hp > 30) continue;
          if (f.pickLoot !== l) { f.pickLoot = l; f.pickT = 0; }
          f.pickT += 100;
          if (f.pickT >= pickTime(l.kind) && this.tryPickup(f, l, false)) { f.pickLoot = null; break; }
          continue;
        }
        if (f === this.player && l.kind.startsWith('w:') && d2 < nearD) {
          nearD = d2;
          this.nearbyWeapon = l;
        }
        if (this.remote && f === this.remote.f && l.kind.startsWith('w:') && d2 < remD) { remD = d2; this.remote.nearbyWeapon = l; }
      }
    }
    this.loot = this.loot.filter((l) => !l.taken);

  }

  /** Öffnen der Kisten: jedes Bild, damit der Ring flüssig läuft */
  private updateContainers(dt: number) {
    const reach = FIGHTER_R + CRATE_REACH;
    for (const o of this.containers) {
      if (o.opened) continue;
      let near = false;
      const hw = o.w / 2 + reach, hh = o.h / 2 + reach;
      for (const f of this.fighters) {
        if (Math.abs(f.x - o.x) > hw || Math.abs(f.y - o.y) > hh) continue;
        if (!f.alive || f.phase !== 'ground' || f.downed) continue;
        const cx = clamp(f.x, o.rect.x, o.rect.x + o.rect.w), cy = clamp(f.y, o.rect.y, o.rect.y + o.rect.h);
        if (Math.hypot(f.x - cx, f.y - cy) <= FIGHTER_R + CRATE_REACH) {
          near = true;
          o.playerNear = f.isPlayer;
          break;
        }
      }
      o.progress = near ? o.progress + (dt * 1000) / OPEN_TIME[o.kind] : Math.max(0, o.progress - dt);
      if (o.progress >= 1) this.openCrate(o);
    }
  }

  private openCrate(o: Obstacle) {
    o.opened = true;
    o.taken = true;
    o.progress = 1;
    const w = Math.random();
    const extras: LootKind[] = ['armor25', 'armor25', 'armor', 'medkit', 'bigmed'];
    const pickExtra = () => extras[Math.floor(Math.random() * extras.length)];
    let gun: GunId, rarity: number, packs = 1;
    const rest: LootKind[] = [];
    if (o.kind === 'airdrop') {
      gun = w < 0.5 ? 'minigun' : 'rocket'; rarity = Math.random() < 0.15 ? 5 : 4; packs = 2;
      rest.push('armor', 'bigmed');
    } else if (o.kind === 'chest' && o.gold) {
      // goldene Truhe (Rathaus, Tempel): legendäre Waffe, großes Schild, großes Medikit
      gun = w < 0.3 ? 'rifle' : w < 0.55 ? 'shotgun' : w < 0.8 ? 'smg' : 'sniper'; rarity = 5; packs = 2;
      rest.push('armor', 'bigmed');
    } else if (o.kind === 'chest') {
      gun = w < 0.28 ? 'smg' : w < 0.5 ? 'shotgun' : w < 0.85 ? 'rifle' : 'sniper'; rarity = rollRarity(Math.random, CHEST_RARITY);
      rest.push(pickExtra());
      if (Math.random() < 0.4) rest.push(pickExtra());
    } else {
      gun = w < 0.32 ? 'smg' : w < 0.56 ? 'shotgun' : w < 0.9 ? 'rifle' : 'sniper'; rarity = rollRarity(Math.random, CRATE_RARITY);
      rest.push(pickExtra());
      if (Math.random() < 0.35) rest.push(pickExtra());
    }
    // immer Munition passend zur Waffe darin
    const at = AMMO_OF[gun];
    const kinds: LootKind[] = [wKind(gun, rarity), `a:${at}`, ...rest];
    const off = Math.random() * Math.PI * 2;
    const hi = this.houseAt(o.x, o.y);
    const insideChest = (x: number, y: number) => Math.abs(x - o.x) < o.w / 2 + 30 && Math.abs(y - o.y) < o.h / 2 + 30;
    const taken: { x: number; y: number }[] = [];
    kinds.forEach((k, i) => {
      let p = { x: o.x, y: o.y + o.h / 2 + 50 };
      // mehrere Winkel probieren: außerhalb der Kiste, im Haus, nicht auf anderem Loot
      for (let tries = 0; tries < 16; tries++) {
        const a = off + ((i + tries * 0.37) / kinds.length) * Math.PI * 2;
        const dist = Math.max(o.w, o.h) / 2 + 50 + (tries % 3) * 18;
        let q = this.findFreeNear(o.x + Math.cos(a) * dist, o.y + Math.sin(a) * dist);
        if (hi >= 0) {
          // Inhalt bleibt im Haus und fällt nicht durch die Wand
          const h = this.houses[hi], m = h.s / 2 - 48;
          q = { x: clamp(q.x, h.x - m, h.x + m), y: clamp(q.y, h.y - m, h.y + m) };
        }
        if (insideChest(q.x, q.y) || taken.some((t) => Math.hypot(t.x - q.x, t.y - q.y) < 45)) continue;
        p = q;
        break;
      }
      if (hi >= 0) {
        // auch der Notfall-Platz bleibt im Haus und nie in der Kiste
        const h = this.houses[hi], m = h.s / 2 - 48;
        const fit = (q: { x: number; y: number }) => ({ x: clamp(q.x, h.x - m, h.x + m), y: clamp(q.y, h.y - m, h.y + m) });
        p = fit(p);
        if (insideChest(p.x, p.y)) {
          const ox = o.w / 2 + 50, oy = o.h / 2 + 50;
          const cands = [{ x: o.x, y: o.y + oy }, { x: o.x, y: o.y - oy }, { x: o.x + ox, y: o.y }, { x: o.x - ox, y: o.y }, { x: o.x + ox, y: o.y + oy }, { x: o.x - ox, y: o.y + oy }]
            .map(fit).filter((q) => !insideChest(q.x, q.y));
          if (cands.length) p = cands[i % cands.length];
        }
      }
      taken.push(p);
      const sl = this.spawnLoot(p.x, p.y, k, true, { x: o.x, y: o.y });
      if (i === 1) sl.amount = AMMO[at].pack * packs;
    });
    const byPlayer = !!o.playerNear;
    if (byPlayer) { if (o.kind === 'airdrop') this.stats.airdrops++; else this.stats.chests++; }
    this.events.push({ type: 'crate', o, byPlayer });
  }

  /** Spieler: Gegenstände werden mit Zeitring aufgehoben */
  private updatePlayerPick(f: Fighter, dt: number) {
    // automatisch: nützliche Verbrauchsgüter, auf denen man steht
    if (!this.pick || this.pick.loot.taken) {
      this.pick = null;
      let best: Loot | null = null, bd = PICKUP_R * PICKUP_R;
      // Touch: Waffen werden aufgenommen, wenn man kurz darauf stehen bleibt
      const standing = Math.hypot(f.vx, f.vy) < 45;
      for (const l of this.loot) {
        if (l.taken) continue;
        if (l.kind.startsWith('w:')) {
          if (!this.input.autoWeapon || !standing || l.kind === wKind(f.weapon.id, f.weapon.tier) ) continue;
        } else if (!this.isUseful(f, l.kind)) continue;
        const d = (l.x - f.x) ** 2 + (l.y - f.y) ** 2;
        if (d < bd) { bd = d; best = l; }
      }
      if (best) this.pick = { loot: best, t: 0, total: pickTime(best.kind) };
    }
    const p = this.pick;
    if (!p) return;
    const d = Math.hypot(p.loot.x - f.x, p.loot.y - f.y);
    if (d > PICKUP_R + 14) { this.pick = null; return; }
    if (this.input.autoWeapon && p.loot.kind.startsWith('w:') && Math.hypot(f.vx, f.vy) > 70) { this.pick = null; return; }
    p.t += dt * 1000;
    if (p.t >= p.total) {
      this.tryPickup(f, p.loot, p.loot.kind.startsWith('w:'));
      this.pick = null;
    }
  }

  tryPickup(f: Fighter, l: Loot, manual: boolean): boolean {
    const k = l.kind;
    const at = ammoKind(k);
    if (at) {
      const max = AMMO[at].max, have = l.amount ?? AMMO[at].pack;
      if (f.bag[at] >= max) return false;
      const add = Math.min(have, max - f.bag[at]);
      f.bag[at] += add;
      if (add < have) {
        // passt nicht alles: der Rest bleibt liegen
        l.amount = have - add;
        if (f.isPlayer) this.events.push({ type: 'pickup', f, kind: k });
        return true;
      }
    } else if (k === 'armor' || k === 'armor25') {
      if (f.armor >= 100) return false;
      f.armor = Math.min(100, f.armor + (k === 'armor' ? 50 : 25));
      if (f.isPlayer) this.stats.shields++;
    } else if (k === 'medkit' || k === 'bigmed') {
      if (f.hp >= 100 || f.healUntil) return false;
      // kurze Nutzungszeit (0,5 s), dann wird geheilt
      f.healAmt = k === 'bigmed' ? 70 : 30;
      f.healUntil = this.time + 500;
      if (f.isPlayer) this.stats.heals++;
    } else {
      const w = parseWeapon(k);
      if (!manual && (f.isPlayer || (!f.dry && weaponScore(w) <= weaponScore(f.weapon) + 0.01))) return false;
      const old = f.weapon;
      f.weapon = w;
      f.mag = w.mag;
      f.reloading = false;
      // volles Magazin plus kleine Startmenge der passenden Sorte
      const wt = AMMO_OF[w.id as GunId];
      f.bag[wt] = Math.max(f.bag[wt], AMMO[wt].start);
      this.events.push({ type: 'weapon', f });
      if (old.id === 'fists') {
        // erste Waffe: Fäuste werden einfach ersetzt
      } else if (old.id !== 'pistol' || manual) {
        this.spawnLoot(l.x + 8, l.y + 8, wKind(old.id, old.tier));
      }
    }
    l.taken = true;
    this.events.push({ type: 'take', loot: l });
    if (f.isPlayer) this.events.push({ type: 'pickup', f, kind: l.kind });
    return true;
  }

  // ---------- Zone ----------

  private updateZone(now: number) {
    if (this.zoneState === 'done' || now < this.phaseStart) return;
    const p = PHASES[this.phase];
    if (this.zoneState === 'wait' && now - this.phaseStart >= p.wait) {
      this.zoneState = 'shrink';
      this.zoneFrom = { ...this.zoneCur };
      this.phaseStart = now;
      this.events.push({ type: 'toast', text: 'Die Zone schrumpft!', color: '#7fb2ff' });
    }
    if (this.zoneState === 'shrink') {
      const t = Math.min(1, (now - this.phaseStart) / p.shrink);
      const a = this.zoneFrom, b = this.zoneNext;
      this.zoneCur = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, r: a.r + (b.r - a.r) * t };
      if (t >= 1) {
        this.phase++;
        if (this.phase >= PHASES.length) {
          this.phase = PHASES.length - 1;
          this.zoneState = 'done';
        } else {
          this.zoneState = 'wait';
          this.phaseStart = now;
          this.zoneNext = this.computeNext(this.zoneCur, PHASES[this.phase].r);
        }
      }
    }
  }

  private zoneDamage() {
    const dps = PHASES[this.phase].dps * (this.zoneState === 'done' ? 1.5 : 1);
    for (const f of this.fighters) {
      if (!f.alive || f.phase !== 'ground') continue;
      if (Math.hypot(f.x - this.zoneCur.x, f.y - this.zoneCur.y) > this.zoneCur.r) this.damage(f, dps * 0.5, null, true, 'Zone');
    }
  }

  zoneInfo() {
    const now = this.time;
    if (now < PLANE_TIME && this.player.phase === 'plane') return { text: `Wähle deinen Landepunkt · ${Math.ceil(this.dropLeft())}`, urgent: false };
    if (this.zoneState === 'wait') {
      const ms = Math.max(0, PHASES[this.phase].wait - (now - this.phaseStart));
      const s = Math.ceil(ms / 1000);
      return { text: `Zone schrumpft in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, urgent: ms < 10000 };
    }
    if (this.zoneState === 'shrink') return { text: 'Zone schrumpft!', urgent: true };
    return { text: 'Letzte Zone!', urgent: true };
  }

  playerOutside() {
    const p = this.player;
    return p.alive && p.phase === 'ground' && Math.hypot(p.x - this.zoneCur.x, p.y - this.zoneCur.y) > this.zoneCur.r;
  }

  houseAt(x: number, y: number): number {
    for (let i = 0; i < this.houses.length; i++) {
      const h = this.houses[i], hs = h.s / 2;
      if (x > h.x - hs && x < h.x + hs && y > h.y - hs && y < h.y + hs) return i;
    }
    return -1;
  }

  private updateCover(now: number) {
    const p = this.player;
    for (const f of this.fighters) {
      if (!f.alive) continue;
      f.inBush = false;
      if (f.phase === 'ground') {
        for (const gf of this.map.grass) {
          if ((f.x - gf.x) ** 2 + (f.y - gf.y) ** 2 < (gf.r * 0.9) ** 2) { f.inBush = true; break; }
        }
        if (!f.inBush) for (const b of this.bushes) {
          if ((f.x - b.x) ** 2 + (f.y - b.y) ** 2 < (b.r * 0.72) ** 2) {
            f.inBush = true;
            break;
          }
        }
      }
      f.hidden = !f.isPlayer && f.inBush && now - f.lastFiredAt > 900 && (!p.alive || Math.hypot(f.x - p.x, f.y - p.y) > 140);
    }
  }
}
