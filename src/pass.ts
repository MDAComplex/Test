/**
 * Saison-Pass, Sammlung (freigeschaltete Sachen), Wochenaufgaben, Erfolge und Lebenszeit-Statistik.
 * Alles wird im Profil (Browser) gespeichert.
 */
import type { Profile } from './profile';
import { EXTRA_OUTFITS, ACCESSORIES } from './render/outfits';
import { HAIR_STYLES, HAIR_PALETTE } from './render/character';

// ---------- Banner, Rahmen, Rauchspuren ----------
export interface Banner { id: string; name: string; css: string; rarity: number }
export const BANNERS: Banner[] = [
  { id: 'standard', name: 'Standard', css: 'linear-gradient(135deg,#24324f,#1a2238)', rarity: 1 },
  { id: 'sonnenuntergang', name: 'Sonnenuntergang', css: 'linear-gradient(135deg,#ff8a3d,#ff4f7b 55%,#7a3fd1)', rarity: 2 },
  { id: 'ozean', name: 'Ozean', css: 'linear-gradient(135deg,#0f6fd1,#2cc4d9)', rarity: 2 },
  { id: 'wald', name: 'Wald', css: 'linear-gradient(135deg,#1f7a46,#7bd36a)', rarity: 2 },
  { id: 'kirschbluete', name: 'Kirschblüte', css: 'radial-gradient(circle at 20% 30%,#ffd1e4 0 8%,transparent 9%),radial-gradient(circle at 70% 60%,#ffd1e4 0 6%,transparent 7%),linear-gradient(135deg,#ff9cc4,#c75a9a)', rarity: 3 },
  { id: 'nacht', name: 'Sternennacht', css: 'radial-gradient(circle at 15% 25%,#fff 0 1.5%,transparent 2%),radial-gradient(circle at 60% 40%,#fff 0 1%,transparent 1.5%),radial-gradient(circle at 85% 20%,#fff 0 1.5%,transparent 2%),linear-gradient(160deg,#141a3a,#3b2a78)', rarity: 3 },
  { id: 'lava', name: 'Lava', css: 'repeating-linear-gradient(120deg,#2a0d08 0 14px,#3c120a 14px 28px),linear-gradient(#ff5a1e,#ff5a1e)', rarity: 3 },
  { id: 'streifen', name: 'Rennstreifen', css: 'repeating-linear-gradient(90deg,#ffd23f 0 18px,#1d1d22 18px 36px)', rarity: 3 },
  { id: 'eis', name: 'Gletscher', css: 'linear-gradient(135deg,#dff4ff,#8fd0ff 50%,#4a8fd6)', rarity: 4 },
  { id: 'galaxie', name: 'Galaxie', css: 'radial-gradient(circle at 30% 40%,#ff7eb6 0 10%,transparent 30%),radial-gradient(circle at 70% 60%,#5fe8ff 0 8%,transparent 30%),linear-gradient(135deg,#120a2e,#2a1060)', rarity: 4 },
  { id: 'wueste', name: 'Wüste', css: 'linear-gradient(160deg,#ffd58a,#e39a4a 60%,#b4622a)', rarity: 2 },
  { id: 'gold', name: 'Gold', css: 'linear-gradient(135deg,#7a5208,#ffd24a 45%,#fff0a8 55%,#c58a12)', rarity: 5 },
];
export interface Frame { id: string; name: string; css: string; rarity: number }
export const FRAMES: Frame[] = [
  { id: 'standard', name: 'Standard', css: '2px solid rgba(255,255,255,.35)', rarity: 1 },
  { id: 'silber', name: 'Silber', css: '3px solid #c9d1dc', rarity: 2 },
  { id: 'gruen', name: 'Smaragd', css: '3px solid #43c463', rarity: 2 },
  { id: 'blau', name: 'Saphir', css: '3px solid #45a3ff', rarity: 3 },
  { id: 'rot', name: 'Rubin', css: '3px solid #ff5a4e', rarity: 3 },
  { id: 'lila', name: 'Amethyst', css: '3px solid #b35cff', rarity: 4 },
  { id: 'regenbogen', name: 'Regenbogen', css: '3px solid #ff7eb6', rarity: 4 },
  { id: 'gold', name: 'Gold', css: '3px solid #ffc233', rarity: 5 },
  { id: 'diamant', name: 'Diamant', css: '3px solid #9ff3ff', rarity: 5 },
];
export interface Trail { id: string; name: string; color: number; color2?: number; rarity: number }
export const TRAILS: Trail[] = [
  { id: 'none', name: 'Keine', color: 0xffffff, rarity: 1 },
  { id: 'weiss', name: 'Wolke', color: 0xf4f6fa, rarity: 2 },
  { id: 'rot', name: 'Feuer', color: 0xff5a2e, color2: 0xffc23a, rarity: 3 },
  { id: 'blau', name: 'Eis', color: 0x6fc8ff, color2: 0xffffff, rarity: 3 },
  { id: 'gruen', name: 'Gift', color: 0x6dff7a, color2: 0x2fbf4a, rarity: 3 },
  { id: 'pink', name: 'Zuckerwatte', color: 0xff8fc8, color2: 0xa98bff, rarity: 4 },
  { id: 'regenbogen', name: 'Regenbogen', color: 0xff5a4e, color2: 0x45a3ff, rarity: 4 },
  { id: 'schwarz', name: 'Schatten', color: 0x2a2a35, color2: 0x7a3fd1, rarity: 4 },
  { id: 'gold', name: 'Goldstaub', color: 0xffd24a, color2: 0xfff0a8, rarity: 5 },
];

// ---------- Sammlung ----------
/** Sachen, die es nur im Pass gibt (alles andere: wie bisher über Level) */
export type ItemType = 'outfit' | 'acc' | 'hair' | 'hcol' | 'banner' | 'frame' | 'trail';
export const itemKey = (type: ItemType, id: string) => `${type}:${id}`;
const FREE = new Set(['hair:kurz', 'hair:zopf', 'hair:bob', 'hair:buzz', 'hcol:schwarz', 'hcol:braun', 'hcol:blond', 'acc:none', 'banner:standard', 'frame:standard', 'trail:none']);
export function owns(p: Profile, type: ItemType, id: string) {
  const k = itemKey(type, id);
  return FREE.has(k) || (p.owned ?? []).includes(k);
}
export function grant(p: Profile, key: string) {
  p.owned = p.owned ?? [];
  if (!p.owned.includes(key)) p.owned.push(key);
}

export interface ItemInfo { key: string; type: ItemType; id: string; name: string; rarity: number; typeName: string }
const TYPE_NAME: Record<ItemType, string> = { outfit: 'Outfit', acc: 'Accessoire', hair: 'Frisur', hcol: 'Haarfarbe', banner: 'Banner', frame: 'Rahmen', trail: 'Rauchspur' };
export function itemInfo(key: string): ItemInfo {
  const [type, id] = key.split(':') as [ItemType, string];
  let name = id, rarity = 2;
  const find = <T extends { id: string; name: string; rarity?: number }>(list: T[]) => { const x = list.find((e) => e.id === id); if (x) { name = x.name; rarity = x.rarity ?? 2; } };
  if (type === 'outfit') find(EXTRA_OUTFITS);
  else if (type === 'acc') find(ACCESSORIES);
  else if (type === 'hair') { find(HAIR_STYLES); rarity = 3; }
  else if (type === 'hcol') { find(HAIR_PALETTE); rarity = id === 'pink' || id === 'blau' ? 4 : 3; }
  else if (type === 'banner') find(BANNERS);
  else if (type === 'frame') find(FRAMES);
  else if (type === 'trail') find(TRAILS);
  return { key, type, id, name, rarity, typeName: TYPE_NAME[type] };
}

// ---------- Saison-Pass ----------
export const PASS_TIERS = 50;
export const TIER_XP = 400;
/** Belohnung je Stufe (in einer Box mit der Seltenheit der Belohnung); seltene Sachen weiter hinten */
export const PASS_REWARDS: string[] = (() => {
  const all = [
    ...EXTRA_OUTFITS.map((o) => itemKey('outfit', o.id)),
    ...ACCESSORIES.filter((a) => a.id !== 'none').map((a) => itemKey('acc', a.id)),
    ...HAIR_STYLES.filter((h) => !FREE.has(itemKey('hair', h.id))).map((h) => itemKey('hair', h.id)),
    ...HAIR_PALETTE.filter((h) => !FREE.has(itemKey('hcol', h.id))).map((h) => itemKey('hcol', h.id)),
    ...BANNERS.filter((b) => b.id !== 'standard').map((b) => itemKey('banner', b.id)),
    ...FRAMES.filter((f) => f.id !== 'standard').map((f) => itemKey('frame', f.id)),
    ...TRAILS.filter((t) => t.id !== 'none').map((t) => itemKey('trail', t.id)),
  ];
  // nach Seltenheit sortieren, innerhalb gleicher Seltenheit gemischt (fest), damit es abwechslungsreich bleibt
  const mix = (s: string) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 997; };
  all.sort((a, b) => itemInfo(a).rarity - itemInfo(b).rarity || mix(a) - mix(b));
  return all.slice(0, PASS_TIERS);
})();

export function passInfo(p: Profile) {
  const xp = p.passXp ?? 0;
  const tier = Math.min(PASS_TIERS, Math.floor(xp / TIER_XP));
  const into = tier >= PASS_TIERS ? TIER_XP : xp % TIER_XP;
  const claimed = new Set(p.claimed ?? []);
  let ready = 0;
  for (let t = 1; t <= tier; t++) if (!claimed.has(t)) ready++;
  return { tier, into, need: TIER_XP, ready, claimed };
}

// ---------- Wochenaufgaben ----------
export type WeeklyKind = 'kills' | 'wins' | 'top10' | 'chests' | 'survive' | 'rounds' | 'damage';
export interface WeeklyTask { kind: WeeklyKind; target: number; progress: number; done: boolean }
const WEEKLY: { kind: WeeklyKind; target: number }[] = [
  { kind: 'kills', target: 25 }, { kind: 'wins', target: 2 }, { kind: 'top10', target: 8 }, { kind: 'chests', target: 15 },
  { kind: 'survive', target: 3600 }, { kind: 'rounds', target: 12 }, { kind: 'damage', target: 3000 },
];
export const WEEKLY_XP = 1000;
export function weeklyText(t: WeeklyTask) {
  switch (t.kind) {
    case 'kills': return `Erziele ${t.target} Abschüsse`;
    case 'wins': return `Gewinne ${t.target} Runden`;
    case 'top10': return `Erreiche ${t.target}-mal die Top 10`;
    case 'chests': return `Öffne ${t.target} Kisten`;
    case 'survive': return `Überlebe insgesamt ${Math.round(t.target / 60)} Minuten`;
    case 'rounds': return `Spiele ${t.target} Runden`;
    case 'damage': return `Verursache ${t.target} Schaden`;
  }
}
/** Wochen-Kennung (Montag als Wochenstart) */
export function weekId(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day);
  return t.toISOString().slice(0, 10);
}
export function newWeekly(id: string): { week: string; tasks: WeeklyTask[] } {
  let seed = 0;
  for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const pool = [...WEEKLY], tasks: WeeklyTask[] = [];
  for (let i = 0; i < 3; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; tasks.push({ ...pool.splice(seed % pool.length, 1)[0], progress: 0, done: false }); }
  return { week: id, tasks };
}

// ---------- Lebenszeit-Statistik und Erfolge ----------
export interface Life { rounds: number; wins: number; kills: number; top10: number; chests: number; airdrops: number; seconds: number; damage: number; bestKills: number; best: number; pistolWins: number; weaponKills: Record<string, number> }
export const emptyLife = (): Life => ({ rounds: 0, wins: 0, kills: 0, top10: 0, chests: 0, airdrops: 0, seconds: 0, damage: 0, bestKills: 0, best: 0, pistolWins: 0, weaponKills: {} });

export interface Achievement { id: string; name: string; text: string; target: number; xp: number; value: (l: Life) => number; icon: string }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'sieg1', name: 'Erster Sieg', text: 'Gewinne eine Runde', target: 1, xp: 500, value: (l) => l.wins, icon: '🏆' },
  { id: 'sieg10', name: 'Champion', text: 'Gewinne 10 Runden', target: 10, xp: 1500, value: (l) => l.wins, icon: '👑' },
  { id: 'kills50', name: 'Scharfschütze', text: 'Erziele 50 Abschüsse', target: 50, xp: 600, value: (l) => l.kills, icon: '🎯' },
  { id: 'kills250', name: 'Legende', text: 'Erziele 250 Abschüsse', target: 250, xp: 1500, value: (l) => l.kills, icon: '💥' },
  { id: 'runden25', name: 'Stammgast', text: 'Spiele 25 Runden', target: 25, xp: 500, value: (l) => l.rounds, icon: '🎮' },
  { id: 'runden100', name: 'Veteran', text: 'Spiele 100 Runden', target: 100, xp: 1500, value: (l) => l.rounds, icon: '🎖️' },
  { id: 'top10', name: 'Immer vorne', text: 'Erreiche 10-mal die Top 10', target: 10, xp: 600, value: (l) => l.top10, icon: '🔟' },
  { id: 'kisten50', name: 'Schatzsucher', text: 'Öffne 50 Kisten', target: 50, xp: 500, value: (l) => l.chests, icon: '📦' },
  { id: 'pakete10', name: 'Luftfracht', text: 'Öffne 10 Versorgungspakete', target: 10, xp: 600, value: (l) => l.airdrops, icon: '🪂' },
  { id: 'multi5', name: 'Unaufhaltsam', text: '5 Abschüsse in einer Runde', target: 5, xp: 700, value: (l) => l.bestKills, icon: '🔥' },
  { id: 'pistole', name: 'Old School', text: 'Gewinne nur mit der Pistole', target: 1, xp: 1000, value: (l) => l.pistolWins, icon: '🔫' },
  { id: 'zeit60', name: 'Überlebenskünstler', text: 'Überlebe insgesamt 60 Minuten', target: 3600, xp: 600, value: (l) => l.seconds, icon: '⏱️' },
];
