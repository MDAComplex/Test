/**
 * Online-Duo: Abgleich zwischen Gastgeber (rechnet die Runde) und Gast (zeigt sie an und schickt Eingaben).
 * Der Gast baut dieselbe Karte (gleicher Seed, gleicher Modus) – dadurch haben Hindernisse, Loot und Kämpfer
 * auf beiden Seiten dieselben Nummern. Danach kommen nur noch kleine Zustands-Pakete und Ereignisse.
 */
import { Game, Fighter, GameEvent, Loot, Phase } from '../sim/game';
import { WEAPONS, WeaponId, weaponOf } from '../weapons';

const WIDS = Object.keys(WEAPONS) as WeaponId[];
const PH: Phase[] = ['plane', 'fall', 'ground'];
const r1 = (n: number) => Math.round(n);

// ---------- Start ----------
export interface NetInit { t: 'init'; seed: number; mode: Game['mode']; you: number; roster: { id: number; name: string; color: number; look: Fighter['look']; team: number }[] }
export function buildInit(g: Game, seed: number): NetInit {
  return { t: 'init', seed, mode: g.mode, you: g.remote!.f.id, roster: g.fighters.map((f) => ({ id: f.id, name: f.isPlayer && f === g.player ? hostName : f.name, color: f.color, look: f.look, team: f.team })) };
}
let hostName = 'Gastgeber';
export const setHostName = (n: string) => { hostName = n; };

/** Gast: eigene Spielansicht an die Runde des Gastgebers anpassen */
export function applyInit(g: Game, init: NetInit) {
  const byId = new Map(g.fighters.map((f) => [f.id, f]));
  for (const r of init.roster) {
    const f = byId.get(r.id);
    if (!f) continue;
    f.name = r.name; f.color = r.color; f.look = { ...r.look }; f.team = r.team; f.isPlayer = false;
  }
  const me = byId.get(init.you)!;
  me.isPlayer = true;
  g.player = me;
  g.remoteView = true;
}

// ---------- Zustand (ca. 15-mal pro Sekunde) ----------
export interface NetSnap {
  t: 'snap'; time: number;
  z: number[];
  f: number[][];
  b: number[][];
  a: number[][];
  c: number[][];
  pk: number[] | null; nw: number;
  over: number;
}
const flags = (f: Fighter) => (f.alive ? 1 : 0) | (f.downed ? 2 : 0) | (f.reloading ? 4 : 0) | (f.moving ? 8 : 0) | (f.hidden ? 16 : 0) | (f.inBush ? 32 : 0) | (f.aiming ? 64 : 0);

export function buildSnap(g: Game, full: boolean): NetSnap {
  const me = g.remote!.f;
  const near = (x: number, y: number, d: number) => (x - me.x) ** 2 + (y - me.y) ** 2 < d * d;
  const st = g.zoneState === 'wait' ? 0 : g.zoneState === 'shrink' ? 1 : 2;
  const zs = [g.zoneCur.x, g.zoneCur.y, g.zoneCur.r, g.zoneNext.x, g.zoneNext.y, g.zoneNext.r, st, g.phase, g.phaseStart].map(r1);
  const fs: number[][] = [];
  for (const f of g.fighters) {
    const close = f === me || near(f.x, f.y, 1700) || f.phase !== 'ground';
    if (!close && !full) { if (f.alive) fs.push([f.id, r1(f.x), r1(f.y), flags(f)]); continue; }
    if (!f.alive && !close && !full) continue;
    const t = WIDS.indexOf(f.weapon.id);
    fs.push([f.id, r1(f.x), r1(f.y), r1(f.z), Math.round(f.aim * 100), r1(f.hp), r1(f.armor), PH.indexOf(f.phase), flags(f), t, f.weapon.tier, f.mag, f.ammo, r1(f.vx), r1(f.vy), f.kills, r1(f.downHp), f.healUntil ? 1 : 0]);
  }
  const bs = g.bullets.filter((b) => near(b.x, b.y, 1500)).map((b) => [b.id, r1(b.x), r1(b.y), r1(b.vx), r1(b.vy), b.owner.id, WIDS.indexOf(b.wid), b.gold ? 1 : 0]);
  const as = g.airdrops.map((d) => [d.id, r1(d.x), r1(d.y), r1(d.z), d.obstacle ? d.obstacle.id : -1]);
  const cs = g.netContainers().filter((o) => !o.opened && o.progress > 0 && near(o.x, o.y, 1500)).map((o) => [o.id, Math.round(o.progress * 100)]);
  const r = g.remote!;
  return { t: 'snap', time: r1(g.time), z: zs, f: fs, b: bs, a: as, c: cs, pk: r.pick ? [r.pick.loot.id, r1(r.pick.t), r1(r.pick.total)] : null, nw: r.nearbyWeapon ? r.nearbyWeapon.id : -1, over: g.over ? 1 : 0 };
}

export function applySnap(g: Game, s: NetSnap) {
  g.time = s.time;
  const z = s.z;
  g.zoneCur = { x: z[0], y: z[1], r: z[2] };
  g.zoneNext = { x: z[3], y: z[4], r: z[5] };
  g.zoneState = z[6] === 0 ? 'wait' : z[6] === 1 ? 'shrink' : 'done';
  g.phase = z[7]; g.phaseStart = z[8];
  const byId = g.fighterMap();
  for (const a of s.f) {
    const f = byId.get(a[0]);
    if (!f) continue;
    const fl = a[a.length === 4 ? 3 : 8];
    const wasAlive = f.alive;
    f.alive = !!(fl & 1); f.downed = !!(fl & 2); f.reloading = !!(fl & 4); f.moving = !!(fl & 8); f.hidden = !!(fl & 16); f.inBush = !!(fl & 32); f.aiming = !!(fl & 64);
    const tgt = g.netTarget(f);
    tgt.x = a[1]; tgt.y = a[2];
    if (a.length === 4) { if (!wasAlive && f.alive) { f.x = a[1]; f.y = a[2]; } continue; }
    tgt.z = a[3]; tgt.aim = a[4] / 100;
    f.hp = a[5]; f.armor = a[6];
    const ph = PH[a[7]];
    if (ph !== f.phase) { f.phase = ph; f.x = a[1]; f.y = a[2]; f.z = a[3]; }
    const wid = WIDS[a[9]] ?? 'fists';
    if (f.weapon.id !== wid || f.weapon.tier !== a[10]) f.weapon = weaponOf(wid, a[10]);
    f.mag = a[11]; f.ammo = a[12];
    f.vx = a[13]; f.vy = a[14]; f.kills = a[15]; f.downHp = a[16];
    f.healUntil = a[17] ? g.time + 300 : 0;
  }
  // Kugeln: Liste ersetzen (der Gast bewegt sie bis zum nächsten Paket weiter)
  g.bullets = s.b.map((b) => ({ id: b[0], x: b[1], y: b[2], vx: b[3], vy: b[4], owner: byId.get(b[5]) ?? g.player, dmg: 0, traveled: 0, range: 1e9, weapon: '', wid: WIDS[b[6]] ?? 'pistol', gold: !!b[7], eff: 1e9, strayed: false, dead: false }));
  // Versorgungspakete
  for (const a of s.a) {
    let d = g.airdrops.find((x) => x.id === a[0]);
    if (!d) { d = { id: a[0], x: a[1], y: a[2], z: a[3], obstacle: null }; g.airdrops.push(d); }
    d.z = a[3];
  }
  const cmap = new Map(s.c.map((c) => [c[0], c[1] / 100]));
  for (const o of g.netContainers()) if (!o.opened) o.progress = cmap.get(o.id) ?? 0;
  const lootById = new Map(g.loot.map((l) => [l.id, l]));
  g.pick = s.pk && lootById.get(s.pk[0]) ? { loot: lootById.get(s.pk[0])!, t: s.pk[1], total: s.pk[2] } : null;
  g.nearbyWeapon = s.nw >= 0 ? lootById.get(s.nw) ?? null : null;
}

// ---------- Ereignisse ----------
type Wire = Record<string, unknown>;
const FIGHTER_KEYS = ['f', 'by'];
/** Ereignis in sendbare Form bringen (Kämpfer als Nummer, Loot/Kisten/Pakete als Daten) */
export function packEvent(e: GameEvent): Wire | null {
  const w: Wire = { ...e };
  for (const k of FIGHTER_KEYS) if (k in w) w[k] = (w[k] as Fighter | null)?.id ?? -1;
  if (e.type === 'loot' || e.type === 'take') w.loot = { id: e.loot.id, kind: e.loot.kind, x: r1(e.loot.x), y: r1(e.loot.y), from: e.loot.from, amount: e.loot.amount };
  if (e.type === 'crate') w.o = e.o.id;
  if (e.type === 'airdrop' || e.type === 'airdropLand') w.d = { id: e.d.id, x: r1(e.d.x), y: r1(e.d.y), z: r1(e.d.z), o: e.d.obstacle ? { id: e.d.obstacle.id, x: e.d.obstacle.x, y: e.d.obstacle.y } : null };
  if (e.type === 'gameover') w.result = { ...e.result };
  return w;
}

/** Ereignisse für den Gast filtern: Effekte nur in seiner Nähe, Zustandsänderungen immer */
export function relevantFor(e: GameEvent, me: Fighter) {
  const near = (x: number, y: number) => (x - me.x) ** 2 + (y - me.y) ** 2 < 1800 * 1800;
  switch (e.type) {
    case 'shot': case 'punch': case 'heal': case 'weapon': case 'jump': case 'chute': case 'land': case 'revive': case 'down': return near(e.f.x, e.f.y);
    case 'damage': return near(e.f.x, e.f.y);
    case 'hit': case 'explode': return near(e.x, e.y);
    case 'pickup': return e.f === me;
    case 'playerOut': return false;
    default: return true;
  }
}

/** Gast: Ereignis wiederherstellen und auf die eigene Spielansicht anwenden */
export function unpackEvent(g: Game, w: Wire): GameEvent | null {
  const byId = g.fighterMap();
  const fid = (k: string) => (typeof w[k] === 'number' ? byId.get(w[k] as number) ?? null : null);
  const me = g.player;
  const e = { ...w } as Record<string, unknown>;
  if ('f' in w) { e.f = fid('f'); if (!e.f) return null; }
  if ('by' in w) e.by = fid('by');
  switch (w.type) {
    case 'loot': {
      const d = w.loot as Loot;
      if (g.loot.some((l) => l.id === d.id)) { const l = g.loot.find((x) => x.id === d.id)!; l.kind = d.kind; e.loot = l; break; }
      const l: Loot = { id: d.id, kind: d.kind, x: d.x, y: d.y, taken: false, from: d.from, amount: d.amount };
      g.loot.push(l);
      e.loot = l;
      break;
    }
    case 'take': {
      const d = w.loot as Loot;
      const l = g.loot.find((x) => x.id === d.id);
      if (!l) return null;
      l.taken = true;
      g.loot = g.loot.filter((x) => !x.taken);
      e.loot = l;
      break;
    }
    case 'crate': {
      const o = g.netContainers().find((x) => x.id === w.o);
      if (!o) return null;
      o.opened = true; o.taken = true; o.progress = 1;
      e.o = o;
      break;
    }
    case 'airdrop': case 'airdropLand': {
      const dd = w.d as { id: number; x: number; y: number; z: number; o: { id: number; x: number; y: number } | null };
      let d = g.airdrops.find((x) => x.id === dd.id);
      if (!d) { d = { id: dd.id, x: dd.x, y: dd.y, z: dd.z, obstacle: null }; g.airdrops.push(d); }
      if (w.type === 'airdropLand' && dd.o && !d.obstacle) { d.z = 0; d.obstacle = g.netAddAirdrop(dd.o.id, dd.o.x, dd.o.y); }
      e.d = d;
      break;
    }
    case 'hit': e.byPlayer = e.by === me; break;
    case 'damage': e.byPlayer = e.by === me; e.toPlayer = e.f === me; break;
    case 'kill': { e.mine = e.by === me && e.f !== me; e.me = e.f === me; const f = e.f as Fighter; f.alive = false; f.downed = false; f.hp = 0; break; }
    case 'down': (e.f as Fighter).downed = true; break;
    case 'revive': (e.f as Fighter).downed = false; break;
    case 'gameover': {
      const r = w.result as { win: boolean; place: number; teams: number; time: number };
      e.result = { ...r, kills: me.kills };
      g.over = true;
      g.result = e.result as never;
      break;
    }
  }
  return e as unknown as GameEvent;
}

// ---------- Eingaben des Gastes ----------
export interface NetInput { t: 'in'; mx: number; my: number; aim: number | null; firing: boolean; jump: boolean; heal: boolean; reload: boolean; pickup: boolean; drop: [number, number] | null }
export function packInput(g: Game): NetInput {
  const i = g.input;
  return { t: 'in', mx: +i.mx.toFixed(2), my: +i.my.toFixed(2), aim: i.aim === null ? null : +i.aim.toFixed(3), firing: i.firing, jump: i.jump, heal: i.heal, reload: i.reload, pickup: i.pickup, drop: g.dropPick ? [r1(g.dropPick.x), r1(g.dropPick.y)] : null };
}
export function applyInput(g: Game, n: NetInput) {
  const r = g.remote;
  if (!r) return;
  const i = r.input;
  i.mx = n.mx; i.my = n.my; i.aim = n.aim; i.firing = n.firing;
  // einmalige Tasten nicht verlieren, wenn zwei Pakete zwischen zwei Bildern ankommen
  i.jump ||= n.jump; i.heal ||= n.heal; i.reload ||= n.reload; i.pickup ||= n.pickup;
  if (n.drop && g.player.phase === 'plane') r.dropPick = { x: n.drop[0], y: n.drop[1] };
}
