import type { EmoteId } from './render/emotes';
import { ChuteDesign, WHITE_CHUTE } from './chute';
import { HAIR_PALETTE, type HairStyle, type Outfit } from './render/character';
import type { Accessory } from './render/outfits';
import { Life, emptyLife, newWeekly, weekId, WeeklyTask, WEEKLY_XP, weeklyText, ACHIEVEMENTS, TIER_XP, PASS_TIERS } from './pass';
/** Spielerprofil: Erfahrung, Level, Skins, tägliche Aufgaben (im Browser gespeichert) */

const KEY = 'zonerush.profile.v1';

export interface Skin { id: string; name: string; color: number; level: number }
export const SKINS: Skin[] = [
  { id: 'gelb', name: 'Sonne', color: 0xffd23f, level: 1 },
  { id: 'rot', name: 'Feuer', color: 0xff5a4e, level: 2 },
  { id: 'blau', name: 'Ozean', color: 0x3d8cf0, level: 3 },
  { id: 'gruen', name: 'Wald', color: 0x43c463, level: 4 },
  { id: 'lila', name: 'Nebel', color: 0x9b6bff, level: 5 },
  { id: 'orange', name: 'Kürbis', color: 0xff9a2e, level: 7 },
  { id: 'weiss', name: 'Schnee', color: 0xf2f4f7, level: 9 },
  { id: 'schwarz', name: 'Schatten', color: 0x30333a, level: 12 },
  { id: 'gold', name: 'Gold', color: 0xffc21a, level: 15 },
];

export type TaskKind = 'kills' | 'chests' | 'top10' | 'survive' | 'shields' | 'win' | 'airdrop';
export interface Task { kind: TaskKind; target: number; progress: number; done: boolean }
const TASKS: { kind: TaskKind; target: number }[] = [
  { kind: 'kills', target: 5 },
  { kind: 'chests', target: 3 },
  { kind: 'top10', target: 3 },
  { kind: 'survive', target: 480 },
  { kind: 'shields', target: 4 },
  { kind: 'win', target: 1 },
  { kind: 'airdrop', target: 1 },
];
export const TASK_XP = 250;

export function taskText(t: Task) {
  switch (t.kind) {
    case 'kills': return `Erziele ${t.target} Abschüsse`;
    case 'chests': return `Öffne ${t.target} Loot-Kisten`;
    case 'top10': return `Erreiche ${t.target}-mal die Top 10`;
    case 'survive': return `Überlebe insgesamt ${Math.round(t.target / 60)} Minuten`;
    case 'shields': return `Hebe ${t.target} Schilde auf`;
    case 'win': return 'Gewinne eine Runde';
    case 'airdrop': return 'Öffne ein Versorgungspaket';
  }
}

export interface Profile {
  xp: number;
  skin: string;
  /** Figur und Fallschirm aus dem Spind */
  char: 'man' | 'woman' | 'jackal' | 'luchador';
  chute: 'round' | 'wing';
  /** Outfit (Skin-Modell) aus dem Spind */
  outfit: Outfit;
  /** Accessoire (Kappe, Brille, Rucksack, Kopfhörer) */
  accessory: Accessory;
  /** eigenes Fallschirm-Design */
  chuteDesign: ChuteDesign;
  /** Sieges-Emote */
  emote: EmoteId;
  /** Waffenlackierung */
  wrap: string;
  /** Frisur (leer = Standard der Figur) und Haarfarbe */
  hair?: HairStyle;
  hairColor: string;
  tutorialDone: boolean;
  daily: { date: string; tasks: Task[] };
  /** freigeschaltete Sachen aus dem Pass (Schlüssel 'typ:id') */
  owned: string[];
  /** Saison-Pass: gesammelte XP und bereits geöffnete Stufen */
  passXp: number;
  claimed: number[];
  weekly: { week: string; tasks: WeeklyTask[] };
  life: Life;
  /** erledigte Erfolge */
  achDone: string[];
  banner: string;
  frame: string;
  trail: string;
  /** Name für Online-Runden */
  netName?: string;
}

const today = () => new Date().toISOString().slice(0, 10);

function newDaily(date: string): Profile['daily'] {
  // drei Aufgaben, aus dem Datum abgeleitet
  let seed = 0;
  for (const ch of date) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const pool = [...TASKS];
  const tasks: Task[] = [];
  for (let i = 0; i < 3; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const t = pool.splice(seed % pool.length, 1)[0];
    tasks.push({ ...t, progress: 0, done: false });
  }
  return { date, tasks };
}

export function loadProfile(): Profile {
  let p: Profile = { xp: 0, skin: 'gelb', char: 'man', chute: 'round', outfit: 'none', chuteDesign: { ...WHITE_CHUTE }, emote: 'jubel', wrap: 'none', hairColor: 'schwarz', accessory: 'none', tutorialDone: false, daily: newDaily(today()), owned: [], passXp: 0, claimed: [], weekly: newWeekly(weekId()), life: emptyLife(), achDone: [], banner: 'standard', frame: 'standard', trail: 'none' };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) p = { ...p, ...JSON.parse(raw) };
    p.chuteDesign = { ...WHITE_CHUTE, ...(p.chuteDesign || {}) };
  } catch { /* Speicher nicht verfügbar */ }
  if (p.daily?.date !== today()) p.daily = newDaily(today());
  if (p.weekly?.week !== weekId()) p.weekly = newWeekly(weekId());
  p.life = { ...emptyLife(), ...(p.life || {}) };
  return p;
}

export function saveProfile(p: Profile) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignorieren */ }
}

/** Level aus Erfahrung: jedes Level braucht 300 XP mehr als das vorige */
export function levelInfo(xp: number) {
  let level = 1, need = 300, rest = xp;
  while (rest >= need) { rest -= need; level++; need = 300 + (level - 1) * 150; }
  return { level, into: rest, need };
}

/** Frisur und Haarfarbe des Spielers für das Figurenmodell */
export function hairLook(p: Profile) {
  const def = p.char === 'woman' ? 'zopf' : 'kurz';
  const fits = p.hair && (p.char === 'woman') === ['zopf', 'bob', 'lang', 'dutt', 'zoepfe'].includes(p.hair);
  return { hair: (fits ? p.hair : def) as HairStyle, hairColor: (HAIR_PALETTE.find((h) => h.id === p.hairColor) ?? HAIR_PALETTE[0]).color, accessory: p.accessory ?? 'none' };
}

export function skinColor(p: Profile) {
  return (SKINS.find((s) => s.id === p.skin) ?? SKINS[0]).color;
}

export interface RoundSummary { place: number; kills: number; win: boolean; seconds: number; chests: number; airdrops: number; shields: number; damage?: number; weaponKills?: Record<string, number>; pistolWin?: boolean }
export interface RoundReward { xp: number; lines: string[]; levelBefore: number; levelAfter: number; tasksDone: string[]; tierBefore: number; tierAfter: number; achievements: string[] }

export function awardRound(p: Profile, r: RoundSummary): RoundReward {
  const levelBefore = levelInfo(p.xp).level;
  const lines: string[] = [];
  const add = (label: string, xp: number) => { if (xp > 0) { lines.push(`${label}  +${xp}`); total += xp; } };
  let total = 0;
  add('Platzierung', Math.max(0, 26 - r.place) * 10);
  add('Abschüsse', r.kills * 60);
  add('Kisten', (r.chests + r.airdrops) * 15);
  add('Überlebt', Math.floor(r.seconds / 10) * 5);
  if (r.win) add('Sieg', 300);
  const tasksDone: string[] = [];
  for (const t of p.daily.tasks) {
    if (t.done) continue;
    const inc: Record<TaskKind, number> = {
      kills: r.kills, chests: r.chests, top10: r.place <= 10 ? 1 : 0, survive: Math.floor(r.seconds),
      shields: r.shields, win: r.win ? 1 : 0, airdrop: r.airdrops,
    };
    t.progress = Math.min(t.target, t.progress + inc[t.kind]);
    if (t.progress >= t.target) {
      t.done = true;
      tasksDone.push(taskText(t));
      add('Aufgabe', TASK_XP);
    }
  }
  // Wochenaufgaben
  for (const t of p.weekly.tasks) {
    if (t.done) continue;
    const inc = { kills: r.kills, wins: r.win ? 1 : 0, top10: r.place <= 10 ? 1 : 0, chests: r.chests + r.airdrops, survive: Math.floor(r.seconds), rounds: 1, damage: Math.round(r.damage ?? 0) }[t.kind];
    t.progress = Math.min(t.target, t.progress + inc);
    if (t.progress >= t.target) { t.done = true; tasksDone.push(weeklyText(t)); add('Wochenaufgabe', WEEKLY_XP); }
  }
  // Lebenszeit-Statistik und Erfolge
  const l = p.life;
  l.rounds++; l.kills += r.kills; l.chests += r.chests; l.airdrops += r.airdrops; l.seconds += Math.floor(r.seconds); l.damage += Math.round(r.damage ?? 0);
  if (r.win) l.wins++;
  if (r.place <= 10) l.top10++;
  l.bestKills = Math.max(l.bestKills, r.kills);
  l.best = l.best ? Math.min(l.best, r.place) : r.place;
  if (r.pistolWin) l.pistolWins++;
  for (const [w, n] of Object.entries(r.weaponKills ?? {})) l.weaponKills[w] = (l.weaponKills[w] ?? 0) + n;
  const achievements: string[] = [];
  p.achDone = p.achDone ?? [];
  for (const a of ACHIEVEMENTS) {
    if (p.achDone.includes(a.id) || a.value(l) < a.target) continue;
    p.achDone.push(a.id);
    achievements.push(a.name);
    add(`Erfolg: ${a.name}`, a.xp);
  }
  const tierBefore = Math.min(PASS_TIERS, Math.floor((p.passXp ?? 0) / TIER_XP));
  p.xp += total;
  p.passXp = (p.passXp ?? 0) + total;
  saveProfile(p);
  return { xp: total, lines, levelBefore, levelAfter: levelInfo(p.xp).level, tasksDone, tierBefore, tierAfter: Math.min(PASS_TIERS, Math.floor(p.passXp / TIER_XP)), achievements };
}
