import { Profile, saveProfile, levelInfo, hairLook, skinColor } from '../profile';
import { PASS_REWARDS, PASS_TIERS, passInfo, itemInfo, grant, BANNERS, FRAMES, TRAILS, ACHIEVEMENTS, weeklyText } from '../pass';
import { HAIR_PALETTE, HairStyle } from '../render/character';
import type { Accessory } from '../render/outfits';
import { fullBody } from './thumbs';
import { portrait } from './portrait';
import { BoxOpener, boxOf, boxThumb } from './boxopen';
import { TIER_COLORS, RARITY_NAMES, WEAPONS } from '../weapons';
import { loadStats } from '../storage';

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** Bild einer Belohnung (Figur, Banner, Rahmen, Spur) */
export function rewardVisual(key: string, p: Profile): { img?: string; css?: string; frame?: string } {
  const info = itemInfo(key), col = skinColor(p);
  const base = p.char === 'woman' ? 'woman' : 'man';
  const hl = hairLook({ ...p, char: base });
  switch (info.type) {
    case 'outfit': return { img: fullBody(base, col, info.id as never, null, hl) };
    case 'acc': return { img: fullBody(base, col, 'none', null, { ...hl, accessory: info.id as Accessory }) };
    case 'hair': {
      const woman = ['zopf', 'bob', 'lang', 'dutt', 'zoepfe'].includes(info.id);
      return { img: fullBody(woman ? 'woman' : 'man', col, 'none', null, { ...hl, hair: info.id as HairStyle }) };
    }
    case 'hcol': return { img: fullBody(base, col, 'none', null, { ...hl, hairColor: (HAIR_PALETTE.find((h) => h.id === info.id) ?? HAIR_PALETTE[0]).color }) };
    case 'banner': return { css: BANNERS.find((b) => b.id === info.id)?.css };
    case 'frame': return { img: portrait(p.char, col, 3, p.outfit ?? 'none', hairLook(p)), frame: FRAMES.find((f) => f.id === info.id)?.css };
    case 'trail': { const t = TRAILS.find((x) => x.id === info.id)!; return { css: `radial-gradient(circle at 50% 25%, ${hex(t.color2 ?? t.color)} 0 10%, transparent 11%), radial-gradient(circle at 44% 48%, ${hex(t.color)} 0 13%, transparent 14%), radial-gradient(circle at 56% 70%, ${hex(t.color2 ?? t.color)} 0 10%, transparent 11%), #1b2640` }; }
  }
}

/** Saison-Pass: 50 Stufen mit Boxen, die man öffnet, wenn man sie erreicht hat */
export class PassScreen {
  el: HTMLElement;
  private opener: BoxOpener;
  constructor(private p: Profile, private onClose: () => void, private sound: (k: string) => void) {
    const d = document.createElement('div');
    d.className = 'screen hidden pscreen';
    d.innerHTML = `
      <div class="ps-head"><div><b>SAISON-PASS</b><small>Saison 1 · Inselfieber</small></div><button class="btn ps-done">FERTIG</button></div>
      <div class="ps-prog"><div class="ps-tier"><b class="ps-tn"></b><small>Stufe</small></div><div class="ps-bar"><i></i></div><span class="ps-xp"></span><span class="ps-ready"></span></div>
      <div class="ps-track"></div>
      <div class="ps-foot">XP aus jeder Runde füllen den Pass. Jede Stufe bringt eine Box, die du hier öffnest.</div>`;
    this.el = d;
    this.opener = new BoxOpener((k) => this.sound(k === 'open' ? 'boxOpen' : 'boxShake'));
    d.append(this.opener.el);
    d.querySelector('.ps-done')!.addEventListener('click', () => this.onClose());
  }

  open() { this.el.classList.remove('hidden'); this.render(true); }
  close() { this.el.classList.add('hidden'); }

  private render(scroll = false) {
    const p = this.p, pi = passInfo(p);
    this.el.querySelector('.ps-tn')!.textContent = String(pi.tier);
    (this.el.querySelector('.ps-bar i') as HTMLElement).style.width = `${(pi.into / pi.need) * 100}%`;
    this.el.querySelector('.ps-xp')!.textContent = pi.tier >= PASS_TIERS ? 'Pass abgeschlossen!' : `${pi.into} / ${pi.need} XP bis Stufe ${pi.tier + 1}`;
    this.el.querySelector('.ps-ready')!.textContent = pi.ready ? `${pi.ready} ${pi.ready === 1 ? 'Box' : 'Boxen'} bereit` : '';
    const track = this.el.querySelector('.ps-track') as HTMLElement;
    track.innerHTML = '';
    let firstReady: HTMLElement | null = null, current: HTMLElement | null = null;
    PASS_REWARDS.forEach((key, i) => {
      const tier = i + 1, info = itemInfo(key), bi = boxOf(info.rarity);
      const claimed = pi.claimed.has(tier), reached = tier <= pi.tier;
      const c = document.createElement('button');
      c.className = 'ps-card' + (claimed ? ' claimed' : reached ? ' ready' : ' future');
      c.style.setProperty('--rc', hex(TIER_COLORS[info.rarity] ?? 0xbfc5cc));
      c.style.animationDelay = `${Math.min(i, 12) * 25}ms`;
      const vis = claimed ? rewardVisual(key, p) : null;
      c.innerHTML = `<span class="ps-num">${tier}</span>
        <span class="ps-pic">${claimed ? (vis?.img ? `<img alt="" src="${vis.img}"${vis.frame ? ` class="fr" style="border:${vis.frame}"` : ''}>` : `<i style="background:${vis?.css}"></i>`) : `<img alt="" src="${boxThumb(bi)}">`}</span>
        <small>${info.typeName}</small><b></b>${claimed ? '<span class="ps-ok">✓</span>' : reached ? '<span class="ps-open">ÖFFNEN</span>' : '<span class="ps-lock">🔒</span>'}`;
      c.querySelector('b')!.textContent = info.name;
      if (reached && !claimed) {
        if (!firstReady) firstReady = c;
        c.addEventListener('click', () => this.openTier(tier, key));
      }
      if (tier === pi.tier + 1) current = c;
      track.append(c);
    });
    if (scroll) {
      const target = (firstReady ?? current) as HTMLElement | null;
      requestAnimationFrame(() => { if (target) { track.style.scrollBehavior = 'auto'; track.scrollLeft = Math.max(0, target.offsetLeft - track.clientWidth / 2 + target.clientWidth / 2); track.style.scrollBehavior = ''; } });
    }
  }

  private openTier(tier: number, key: string) {
    const info = itemInfo(key), vis = rewardVisual(key, this.p);
    this.sound('click');
    this.opener.open(boxOf(info.rarity), { name: info.name, type: info.typeName, rarity: RARITY_NAMES[info.rarity] || 'Gewöhnlich', color: hex(TIER_COLORS[info.rarity] ?? 0xbfc5cc), ...vis }, () => {
      grant(this.p, key);
      this.p.claimed = [...(this.p.claimed ?? []), tier];
      saveProfile(this.p);
      this.render();
    });
  }
}

/** Profilseite: Banner, Statistik, Erfolge, Wochenaufgaben */
export class ProfileScreen {
  el: HTMLElement;
  constructor(private p: Profile, private onClose: () => void) {
    const d = document.createElement('div');
    d.className = 'screen hidden prscreen';
    d.innerHTML = `
      <div class="ps-head"><div><b>PROFIL</b><small>Deine Statistik und Erfolge</small></div><button class="btn pr-done">FERTIG</button></div>
      <div class="pr-body">
        <div class="pr-card"><img class="pr-av" alt=""><div><b>Du</b><small class="pr-lvl"></small></div></div>
        <div class="pr-stats"></div>
        <div class="pr-sec">Erfolge</div>
        <div class="pr-ach"></div>
      </div>`;
    this.el = d;
    d.querySelector('.pr-done')!.addEventListener('click', () => this.onClose());
  }
  open() { this.el.classList.remove('hidden'); this.render(); }
  close() { this.el.classList.add('hidden'); }
  private render() {
    const p = this.p, l = p.life, old = loadStats();
    const banner = BANNERS.find((b) => b.id === p.banner) ?? BANNERS[0], frame = FRAMES.find((f) => f.id === p.frame) ?? FRAMES[0];
    const card = this.el.querySelector('.pr-card') as HTMLElement;
    card.style.background = banner.css;
    const av = card.querySelector('.pr-av') as HTMLImageElement;
    av.src = portrait(p.char, skinColor(p), 3, p.outfit ?? 'none', hairLook(p));
    av.style.border = frame.css;
    card.querySelector('.pr-lvl')!.textContent = `Level ${levelInfo(p.xp).level}  ·  Pass-Stufe ${passInfo(p).tier}`;
    // alte Statistik (vor dem Profil-Update) mitzählen
    const rounds = Math.max(l.rounds, old.games), wins = Math.max(l.wins, old.wins), kills = Math.max(l.kills, old.kills);
    const fav = Object.entries(l.weaponKills).sort((a, b) => b[1] - a[1])[0];
    const favName = fav ? (Object.values(WEAPONS).find((w) => w.name === fav[0])?.name ?? fav[0]) : '–';
    const stats: [string, string][] = [
      ['Runden', String(rounds)], ['Siege', String(wins)], ['Siegquote', rounds ? `${Math.round((wins / rounds) * 100)} %` : '–'],
      ['Abschüsse', String(kills)], ['Abschüsse pro Runde', rounds ? (kills / rounds).toFixed(1) : '–'], ['Top 10', String(l.top10)],
      ['Beste Platzierung', l.best || old.best ? `#${Math.min(l.best || 99, old.best || 99)}` : '–'], ['Meiste Abschüsse', String(l.bestKills)],
      ['Lieblingswaffe', favName], ['Spielzeit', `${Math.round(l.seconds / 60)} min`], ['Schaden', String(l.damage)], ['Kisten', String(l.chests + l.airdrops)],
    ];
    this.el.querySelector('.pr-stats')!.innerHTML = stats.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('');
    const done = new Set(p.achDone ?? []);
    this.el.querySelector('.pr-ach')!.innerHTML = ACHIEVEMENTS.map((a) => {
      const v = Math.min(a.target, a.value(l)), ok = done.has(a.id);
      const shown = a.id === 'zeit60' ? `${Math.floor(v / 60)}/${a.target / 60} min` : `${v}/${a.target}`;
      return `<div class="pr-a${ok ? ' ok' : ''}"><span class="pr-ai">${a.icon}</span><div><b>${a.name}</b><small>${a.text}</small><div class="pr-ab"><i style="width:${(v / a.target) * 100}%"></i></div></div><em>${ok ? '✓' : shown}</em></div>`;
    }).join('');
  }
}

export { weeklyText };
