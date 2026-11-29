import { WORLD, FIGHTER_COUNT, PLANE_TIME } from '../config';
import { coastPolygon, BEACH_W, ISLETS, PIERS, ISLAND, landRadius } from '../mapgen';
import type { AmbKind } from '../ambience';
import { CHUTE_Z } from '../sim/game';
import { Game, Fighter, GameEvent, GameResult, lootLabel, isContainer } from '../sim/game';
import { Renderer } from '../render/renderer';
import { loadStats } from '../storage';
import { Settings, loadSettings, saveSettings } from '../settings';
import { Sfx } from '../sfx';
import { WEAPONS, TIER_COLORS, WeaponId, parseWeapon, RARITY_NAMES, AMMO, ammoOf } from '../weapons';
import { Preview } from './preview';
import { portrait, gunIcon } from './portrait';
import { Victory } from './victory';
import { Locker } from './locker';
import { PassScreen, ProfileScreen } from './progress';
import { BANNERS, FRAMES, passInfo, PASS_TIERS, weeklyText } from '../pass';
import { fullBody } from './thumbs';
import { botNames, BODY_COLORS } from '../names';
import type { Online } from '../net/online';
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
import type { WrapId } from '../wraps';
import { EMOTES, EmoteId } from '../render/emotes';
import { ANIM } from '../render/character';
import { CHUTE_COLORS, CHUTE_LOGOS } from '../chute';
import { Profile, loadProfile, saveProfile, levelInfo, SKINS, skinColor, hairLook, taskText, awardRound, RoundReward } from '../profile';

const $ = <T extends HTMLElement>(html: string) => {
  const d = document.createElement('div');
  d.innerHTML = html.trim();
  return d.firstElementChild as T;
};
const HIT_MARKS = false as boolean;
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

interface Stick { active: boolean; id: number; bx: number; by: number; x: number; y: number; el: HTMLElement }

const RING_C = 2 * Math.PI * 26;

export class Hud {
  settings: Settings = loadSettings();
  sfx = new Sfx();
  paused = false;
  private game: Game | null = null;
  private hud: HTMLElement;
  private labelsLayer: HTMLElement;
  private menu: HTMLElement;
  private over: HTMLElement;
  private settingsEl: HTMLElement;
  private e: Record<string, HTMLElement> = {};
  private mini: HTMLCanvasElement;
  private miniBase: HTMLCanvasElement | null = null;
  private bigBase: HTMLCanvasElement | null = null;
  private bigOpen = false;
  private bigCanvas!: HTMLCanvasElement;
  private tabHeld = false;
  /** Ich-Perspektive: Blickrichtung (Gier/Neigung) */
  fppYaw = 0;
  fppPitch = -0.05;
  private fppWas = false;
  private look = { id: -1, x: 0, y: 0 };
  private fireHeld = false;
  private labels = new Map<Fighter, { el: HTMLElement; dn: HTMLElement }>();
  private ring: HTMLElement;
  private ringArc: SVGCircleElement;
  private move: Stick;
  private aim: Stick;
  private keys = new Set<string>();
  private pending = { jump: false, heal: false, reload: false, pickup: false, swap: false };
  private feed: { el: HTMLElement; t: number }[] = [];
  private lastMini = 0;
  private mouse = { on: false, x: 0, y: 0, down: false };
  /** zuletzt per Touch bedient (Handy/Tablet) */
  private touch = window.matchMedia('(hover: none)').matches;
  profile: Profile = loadProfile();
  private stepDist = 0;
  private ammoLow = false;
  private lastStepPos = { x: 0, y: 0 };
  private zoneBeep = 0;
  private wasReloading = false;
  private reward: RoundReward | null = null;
  private tut = { step: -1, t: 0 };
  private rotateEl: HTMLElement;
  private lockerEl: HTMLElement;
  private lockerUi!: Locker;
  private passUi!: PassScreen;
  private profileUi!: ProfileScreen;
  /** eingeladene (Bot-)Freunde in der Gruppe */
  party: { name: string; color: number; look: Fighter['look'] }[] = [];
  private dailyTab: 'day' | 'week' = 'day';
  /** Online-Verbindung (wird von main.ts gesetzt) und verbundener Freund */
  online: Online | null = null;
  netPeer: { name: string; color: number; look: Fighter['look'] } | null = null;
  onOnlineChange: () => void = () => {};
  private preview: Preview | null = null;
  private lobbyPv: Preview | null = null;
  private winEl!: HTMLElement;
  private victory: Victory | null = null;
  private confettiRaf = 0;
  /** Siegesbildschirm offen: Spiel angehalten */
  frozen = false;
  private dropCanvas!: HTMLCanvasElement;
  private lastTick = -1;
  private wIconKey = '';
  private curPlace = '';
  private placeTimer = 0;
  private previewChute = false;
  private dirsLayer: HTMLElement;
  private stickMax = 55;
  private teamRows: { f: Fighter; row: HTMLElement; bar: HTMLElement; ar: HTMLElement }[] = [];

  constructor(private cb: { play: () => void; menu: () => void; settingsChanged: (s: Settings) => void }) {
    this.labelsLayer = $('<div id="labels"></div>');
    this.hud = $(`
      <div id="hud" class="hidden">
        <button class="gear" aria-label="Einstellungen"><svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1L11 21h4l.4-2.9c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg></button>
        <div class="zone"></div>
        <div class="warn hidden">Du bist außerhalb der Zone!</div>
        <canvas class="mini" width="320" height="320" aria-label="Karte (tippen für groß)"></canvas>
        <div class="bigmap hidden"><canvas width="1536" height="1536" aria-label="Große Karte"></canvas><div class="bighint"></div></div>
        <div class="mstats">
          <span class="ms" title="Noch am Leben"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="7" r="4.2" fill="currentColor"/><path d="M3.5 21c0-4.8 3.8-8 8.5-8s8.5 3.2 8.5 8z" fill="currentColor"/></svg><b class="alive"></b></span>
          <span class="ms" title="Deine Abschüsse"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg><b class="kills"></b></span>
        </div>
        <div class="feed"></div>
        <div class="center"></div>
        <div class="toast"></div>
        <div class="prompt"></div>
        <button class="pickcard hidden"><span class="pc-icon"></span><span class="pc-text"><b class="pc-name"></b><small class="pc-stats"></small></span><span class="pc-key">E</span></button>
        <div class="killnote hidden"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg><span class="kn-name"></span></div>
        <div class="bottom">
          <div class="wrow"><span class="wslot"><img class="wicon" alt=""><span class="wname"></span></span><span class="ammo"></span></div>
          <button class="altslot hidden"><span class="altname"></span><small class="altkey">Q</small></button>
          <div class="bar ar"><i></i></div>
          <div class="bar hp"><i></i><span></span></div>
        </div>
        <div class="buttons">
          <button class="rb reload">Laden<small>R</small></button>
        </div>
        <button class="rb jump hidden">SPRINGEN<small>Leertaste</small></button>
        <div class="dropsel hidden">
          <div class="ds-map"><canvas width="1536" height="1536" aria-label="Landepunkt wählen"></canvas></div>
          <div class="ds-side">
            <div class="ds-title">Wähle deinen<br>Landepunkt</div>
            <div class="ds-timer"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="bg"/><circle cx="60" cy="60" r="52" class="fg"/></svg><b class="ds-num">15</b></div>
            <div class="ds-hint"></div>
            <div class="ds-team"></div>
          </div>
        </div>
        <div class="whiteflash"></div>
        <div class="placebanner"><small>Du bist in</small><b></b></div>
        <div class="tip hidden"></div>
        <div class="team hidden"></div>
        <div class="downnote hidden"><b>Du bist niedergeschlagen</b><span>Dein Team kann dich wiederbeleben</span><div class="bar"><i></i></div></div>
        <div class="specbar hidden"><span>Du schaust zu: <b class="specname"></b></span><button class="btn secondary toresult">ERGEBNIS</button></div>
        <div class="xhair hidden"></div>
        <button class="rb fire hidden">FEUER</button>
        <div class="joy move hidden"><i></i></div>
        <div class="joy aim hidden"><i></i></div>
      </div>`);
    this.menu = $(`
      <div class="screen lobby lobby2" id="menu">
        <div class="lb-vignette"></div>
        <canvas class="lb-pv lx-stage" aria-label="Deine Gruppe"></canvas>
        <header class="lx-top">
          <div class="lb-prof lx-prof"><img class="lb-av" alt=""><div class="lx-lv"><span class="lvlnum"></span><div class="xpbar"><i></i></div><small class="xptext"></small></div></div>
          <div class="lx-logo">ZONE RUSH</div>
          <div class="lx-right">
            <nav class="lb-nav lx-nav"><button class="nv on">Spielen</button><button class="nv openlocker">Spind</button><button class="nv openpass">Pass<i class="nv-badge hidden"></i></button><button class="nv openprofile">Profil</button></nav>
            <button class="lx-ic opensettings" aria-label="Einstellungen" title="Einstellungen"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1L11 21h4l.4-2.9c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg></button>
            <button class="lx-ic openhelp" aria-label="Steuerung" title="Steuerung"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M3 7h18a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zm2 3v4h2v-4zm4 0v4h2v-4zm4 0v4h2v-4zm4 0v4h2v-4z"/></svg></button>
          </div>
        </header>
        <footer class="lx-bottom">
          <div class="lx-card">
            <button class="lb-pass lx-pass"><div class="lp-top"><b>Saison-Pass</b><span class="lp-tier"></span></div><div class="lp-bar"><i></i></div><small class="lp-txt"></small></button>
            <div class="lx-tasks"><div class="dl-tabs"><button class="on" data-dt="day">Heute</button><button data-dt="week">Woche</button></div><div class="tasks"></div></div>
            <div class="stats hidden"></div>
          </div>
          <div class="lx-party"></div>
          <div class="lx-play">
            <small class="msub"></small>
            <div class="seg modeseg" role="radiogroup" aria-label="Spielmodus"><button data-mode="solo">Solo</button><button data-mode="duo">Duo</button><button data-mode="squad">Squad</button></div>
            <button class="btn play lx-go">SPIELEN</button>
          </div>
        </footer>
        <div class="help hidden">
          <b>PC:</b> WASD laufen  •  Maus zielen  •  Linksklick schießen  •  auf Gegenstände stellen zum Aufheben  •  R nachladen  •  Tab große Karte<br>
          <b>Handy:</b> linker Stick laufen  •  rechter Stick zielen und schießen (in den Einstellungen tauschbar)  •  Minikarte antippen<br>
          Wähle deinen Landepunkt, öffne Kisten, Truhen und Versorgungspakete und bleib in der Zone
          <button class="btn secondary closehelp">OK</button>
        </div>
        <div class="invite hidden"><div class="iv-box"><b>Freund einladen</b><p>Online-Einladungen kommen, sobald es einen Spiel-Server gibt. Bis dahin kannst du einen Bot-Freund in deine Gruppe holen: Er spielt mit dir im Team.</p><div class="iv-btns"><button class="btn iv-add">BOT HINZUFÜGEN</button><button class="btn secondary iv-cancel">ABBRECHEN</button></div></div></div>
        <div class="online hidden"><div class="iv-box ol-box">
          <b>Online spielen</b>
          <p class="ol-info">Spiele Duo mit einem Freund. Einer erstellt einen Raum und schickt den Code, der andere tritt bei. Dein PC rechnet die Runde, freie Plätze füllen Bots.</p>
          <label class="ol-name">Dein Name <input class="ol-nm" maxlength="12" autocomplete="off"></label>
          <div class="ol-choose"><button class="btn ol-host">RAUM ERSTELLEN</button><div class="ol-join"><input class="ol-code" maxlength="5" placeholder="CODE" autocomplete="off" aria-label="Raum-Code"><button class="btn secondary ol-go">BEITRETEN</button></div></div>
          <div class="ol-state hidden"><div class="ol-codebig"></div><div class="ol-status"></div></div>
          <div class="iv-btns"><button class="btn secondary ol-leave hidden">RAUM VERLASSEN</button><button class="btn secondary ol-close">SCHLIESSEN</button></div>
        </div></div>
        <div class="hint portrait hidden">Tipp: Halte dein Handy quer, dann siehst du mehr vom Spielfeld</div>
      </div>`);
    this.over = $(`
      <div class="screen hidden" id="over">
        <div class="big"></div>
        <div class="subtitle osub"></div>
        <div class="subtitle ostats"></div>
        <div class="reward"></div>
        <div class="obtns">
          <button class="btn again">NOCHMAL</button>
          <button class="btn secondary watch">ZUSCHAUEN</button>
          <button class="btn secondary tomenu">MENÜ</button>
        </div>
      </div>`);
    this.winEl = $(`
      <div class="screen hidden" id="win">
        <div class="win-frame">
          <div class="win-glow"></div>
          <canvas class="win-cv" aria-label="Sieger auf dem Podest"></canvas>
          <canvas class="win-confetti" aria-hidden="true"></canvas>
          <div class="win-banner"><div class="wb1"></div><div class="wb2"></div></div>
          <div class="win-names"></div>
          <div class="win-bottom">
            <div class="win-stats"></div>
            <div class="win-reward"></div>
            <div class="obtns"><button class="btn again">NOCHMAL</button><button class="btn secondary tomenu">MENÜ</button></div>
          </div>
        </div>
      </div>`);
    this.settingsEl = $(`
      <div class="screen hidden" id="settings">
        <div class="panel">
          <h2>Einstellungen</h2>
          <div class="row"><span>Steuerung am Handy</span><div class="seg" data-key="swap">
            <button data-v="false">Links laufen · Rechts zielen</button><button data-v="true">Links zielen · Rechts laufen</button></div></div>
          
          <div class="row"><span>Grafik</span><div class="seg" data-key="quality"><button data-v="auto">Automatisch</button><button data-v="high">Hoch</button><button data-v="low">Niedrig (flüssiger)</button></div></div>
          <div class="row"><span>Stick-Größe am Handy</span><div class="seg" data-key="stick"><button data-v="small">Klein</button><button data-v="medium">Mittel</button><button data-v="large">Groß</button></div></div>
          <div class="row"><span>Animationen</span><div class="seg" data-key="anim"><button data-v="lively">Lebendig (neu)</button><button data-v="classic">Klassisch</button></div></div>
          <div class="row"><span>Ton</span><div class="seg" data-key="sound"><button data-v="true">An</button><button data-v="false">Aus</button></div></div>
          <div class="actions">
            <button class="btn resume">WEITER</button>
            <button class="btn secondary leave">RUNDE VERLASSEN</button>
          </div>
        </div>
      </div>`);
    this.ring = $(`<div class="pring hidden"><svg viewBox="0 0 60 60" width="60" height="60"><circle cx="30" cy="30" r="26" class="bg"/><circle cx="30" cy="30" r="26" class="fg"/></svg></div>`);
    this.lockerUi = new Locker(this.profile, () => this.closeLocker());
    this.lockerEl = this.lockerUi.el;
    this.passUi = new PassScreen(this.profile, () => this.closeScreen(), (k) => this.sfx.ui(k));
    this.profileUi = new ProfileScreen(this.profile, () => this.closeScreen());
    this.rotateEl = $(`<div class="screen hidden" id="rotate"><div class="rot-icon"></div><div class="subtitle">Bitte dreh dein Handy quer</div></div>`);
    this.dirsLayer = $(`<div class="dirs"></div>`);
    document.body.append(this.labelsLayer, this.dirsLayer, this.hud, this.menu, this.over, this.winEl, this.settingsEl, this.lockerEl, this.passUi.el, this.profileUi.el, this.rotateEl);
    this.labelsLayer.append(this.ring);
    this.ringArc = this.ring.querySelector('.fg') as SVGCircleElement;
    this.ringArc.style.strokeDasharray = String(RING_C);

    for (const k of ['alive', 'kills', 'zone', 'warn', 'feed', 'center', 'toast', 'prompt', 'wname', 'ammo', 'jump', 'reload', 'pickcard', 'buttons', 'gear', 'altslot', 'altname', 'tip', 'specbar', 'specname', 'killnote', 'team', 'downnote', 'bigmap', 'bighint', 'xhair', 'fire', 'dropsel', 'whiteflash', 'placebanner']) {
      this.e[k] = this.hud.querySelector('.' + k)!;
    }
    this.e.arBar = this.hud.querySelector('.bar.ar i')!;
    this.e.hpBar = this.hud.querySelector('.bar.hp i')!;
    this.e.hpText = this.hud.querySelector('.bar.hp span')!;
    this.e.pcIcon = this.hud.querySelector('.pc-icon')!;
    this.e.pcName = this.hud.querySelector('.pc-name')!;
    this.e.pcStats = this.hud.querySelector('.pc-stats')!;
    this.mini = this.hud.querySelector('.mini')!;
    this.bigCanvas = this.hud.querySelector('.bigmap canvas')!;
    // Handy/Maus: auf die Minikarte tippen öffnet, auf die große Karte tippen schließt
    this.mini.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); this.setBig(true); });
    this.dropCanvas = this.hud.querySelector('.dropsel canvas')!;
    this.dropCanvas.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      const g = this.game;
      if (!g || g.player.phase !== 'plane') return;
      const rc = this.dropCanvas.getBoundingClientRect();
      g.chooseDrop(((ev.clientX - rc.left) / rc.width) * WORLD, ((ev.clientY - rc.top) / rc.height) * WORLD);
      this.sfx.ping();
    });
    this.e.dropsel.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    this.e.bigmap.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); if (!this.tabHeld) this.setBig(false); });
    this.move = { active: false, id: -1, bx: 0, by: 0, x: 0, y: 0, el: this.hud.querySelector('.joy.move')! };
    this.aim = { active: false, id: -1, bx: 0, by: 0, x: 0, y: 0, el: this.hud.querySelector('.joy.aim')! };

    const startAudio = () => this.sfx.unlock();
    const firstTouch = () => {
      startAudio();
      if (!this.game) this.sfx.menuMusic(true);
      window.removeEventListener('pointerdown', firstTouch);
    };
    window.addEventListener('pointerdown', firstTouch);
    this.menu.querySelector('.play')!.addEventListener('click', () => { startAudio(); this.cb.play(); });
    this.menu.querySelector('.opensettings')!.addEventListener('click', () => this.openSettings(false));
    this.menu.querySelector('.openlocker')!.addEventListener('click', () => this.openLocker());
    this.menu.querySelector('.openhelp')!.addEventListener('click', () => this.menu.querySelector('.help')!.classList.remove('hidden'));
    this.menu.querySelector('.closehelp')!.addEventListener('click', () => this.menu.querySelector('.help')!.classList.add('hidden'));
    this.menu.querySelector('.lx-party')!.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement;
      const rm = t.closest<HTMLElement>('[data-rm]');
      if (rm) { this.party.splice(Number(rm.dataset.rm), 1); this.renderParty(); return; }
      if (t.closest('.lx-inv')) this.menu.querySelector('.invite')!.classList.remove('hidden');
      if (t.closest('.lx-online')) this.openOnline();
    });
    const olBox = this.menu.querySelector('.online') as HTMLElement;
    olBox.querySelector('.ol-close')!.addEventListener('click', () => olBox.classList.add('hidden'));
    (olBox.querySelector('.ol-nm') as HTMLInputElement).addEventListener('input', (ev) => { this.profile.netName = (ev.target as HTMLInputElement).value.slice(0, 12); saveProfile(this.profile); });
    olBox.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (ev) => ev.stopPropagation()));
    olBox.querySelector('.ol-host')!.addEventListener('click', () => { this.party = []; this.online?.host(); this.renderOnline(); this.renderParty(); });
    olBox.querySelector('.ol-go')!.addEventListener('click', () => {
      const code = (olBox.querySelector('.ol-code') as HTMLInputElement).value.trim();
      if (code.length < 4) { this.renderOnline('Bitte den Code eingeben', 'error'); return; }
      this.party = []; this.online?.join(code); this.renderOnline(); this.renderParty();
    });
    olBox.querySelector('.ol-leave')!.addEventListener('click', () => { this.online?.close(); this.netPeer = null; this.renderOnline('', ''); this.renderParty(); this.onOnlineChange(); });
    this.menu.querySelector('.iv-cancel')!.addEventListener('click', () => this.menu.querySelector('.invite')!.classList.add('hidden'));
    this.menu.querySelector('.iv-add')!.addEventListener('click', () => { this.addFriend(); this.menu.querySelector('.invite')!.classList.add('hidden'); });
    this.menu.querySelector('.openpass')!.addEventListener('click', () => this.openScreen('pass'));
    this.menu.querySelector('.lb-pass')!.addEventListener('click', () => this.openScreen('pass'));
    this.menu.querySelector('.openprofile')!.addEventListener('click', () => this.openScreen('profile'));
    this.menu.querySelectorAll<HTMLElement>('.dl-tabs button').forEach((b) => b.addEventListener('click', () => { this.dailyTab = b.dataset.dt as 'day' | 'week'; this.renderProfile(); }));
    // dezente Klick-Geräusche in allen Menüs
    document.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement;
      if (t.closest('button, .lk-card, .ps-card') && t.closest('#menu, #locker, .pscreen, .prscreen, #over, #win, .settings, .invite')) this.sfx.click();
    });
    this.over.querySelector('.again')!.addEventListener('click', () => { startAudio(); this.cb.play(); });
    this.over.querySelector('.tomenu')!.addEventListener('click', () => this.cb.menu());
    this.winEl.querySelector('.again')!.addEventListener('click', () => { startAudio(); this.cb.play(); });
    this.winEl.querySelector('.tomenu')!.addEventListener('click', () => this.cb.menu());
    this.e.gear.addEventListener('click', () => this.openSettings(true));
    this.menu.querySelectorAll<HTMLButtonElement>('.modeseg button').forEach((b) =>
      b.addEventListener('click', () => {
        this.settings.mode = b.dataset.mode as Settings['mode'];
        saveSettings(this.settings);
        this.renderMode();
      }),
    );
    this.e.altslot.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); this.pending.swap = true; });
    this.over.querySelector('.watch')!.addEventListener('click', () => {
      if (!this.game) return;
      this.game.spectate = this.game.nextSpectate(this.game.player);
      this.over.classList.add('hidden');
      this.e.specbar.classList.remove('hidden');
    });
    this.e.specbar.querySelector('.toresult')!.addEventListener('click', () => {
      this.e.specbar.classList.add('hidden');
      this.over.classList.remove('hidden');
    });
    this.settingsEl.querySelector('.resume')!.addEventListener('click', () => this.closeSettings());
    this.settingsEl.querySelector('.leave')!.addEventListener('click', () => { this.closeSettings(); this.cb.menu(); });
    this.settingsEl.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
      seg.querySelectorAll<HTMLButtonElement>('button').forEach((b) =>
        b.addEventListener('click', () => {
          const key = seg.dataset.key as keyof Settings;
          const raw = b.dataset.v!;
          const val = raw === 'true' ? true : raw === 'false' ? false : raw;
          (this.settings as unknown as Record<string, unknown>)[key] = val;
          saveSettings(this.settings);
          this.applySettings();
        }),
      );
    });
    this.applySettings();

    const press = (el: HTMLElement, key: keyof Hud['pending']) =>
      el.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
        this.pending[key] = true;
      });
    press(this.e.jump, 'jump');
    press(this.e.reload, 'reload');
    this.e.fire.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); this.fireHeld = true; this.e.fire.setPointerCapture(ev.pointerId); });
    const fireUp = () => { this.fireHeld = false; };
    this.e.fire.addEventListener('pointerup', fireUp);
    this.e.fire.addEventListener('pointercancel', fireUp);
    press(this.e.pickcard, 'pickup');

    window.addEventListener('keydown', (ev) => {
      this.keys.add(ev.code);
      if (ev.repeat) return;
      if (ev.code === 'Tab') { ev.preventDefault(); if (this.game) { this.tabHeld = true; this.setBig(true); } }
      if (ev.code === 'Space') { this.pending.jump = true; ev.preventDefault(); }
      if (ev.code === 'KeyR') this.pending.reload = true;
      if (ev.code === 'KeyE') this.pending.pickup = true;
      if (ev.code === 'KeyQ' || ev.code === 'Digit1' || ev.code === 'Digit2') this.pending.swap = true;
      if (ev.code === 'Escape' && this.game) this.paused ? this.closeSettings() : this.openSettings(true);
      if (ev.code === 'Enter' && !this.menu.classList.contains('hidden')) { startAudio(); this.cb.play(); }
    });
    window.addEventListener('keyup', (ev) => {
      this.keys.delete(ev.code);
      if (ev.code === 'Tab') { ev.preventDefault(); this.tabHeld = false; this.setBig(false); }
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.down = false; });

    window.addEventListener('pointerdown', (ev) => {
      if (!this.game || this.paused) return;
      if ((ev.target as HTMLElement).closest('button, .screen, .mini, .bigmap')) return;
      this.touch = ev.pointerType !== 'mouse';
      if (ev.pointerType === 'mouse') {
        this.mouse.on = true;
        this.mouse.x = ev.clientX;
        this.mouse.y = ev.clientY;
        if (ev.button === 0) this.mouse.down = true;
        if (this.fppOn() && !document.pointerLockElement) {
          try { const r = (document.body as HTMLElement).requestPointerLock() as unknown as Promise<void> | undefined; r?.catch?.(() => {}); } catch { /* nicht verfügbar */ }
        }
        return;
      }
      this.mouse.on = false;
      const leftHalf = ev.clientX < window.innerWidth / 2;
      const moveLeft = !this.settings.swap;
      // Ich-Perspektive: auf der Blick-Seite wischen dreht die Kamera
      if (this.fppOn() && leftHalf !== moveLeft) {
        if (this.look.id === -1) this.look = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
        return;
      }
      const stick = leftHalf === moveLeft ? this.move : this.aim;
      if (stick.active) return;
      Object.assign(stick, { active: true, id: ev.pointerId, bx: ev.clientX, by: ev.clientY, x: 0, y: 0 });
      stick.el.classList.remove('hidden');
      stick.el.style.left = ev.clientX + 'px';
      stick.el.style.top = ev.clientY + 'px';
      this.knob(stick);
    });
    window.addEventListener('pointermove', (ev) => {
      if (ev.pointerType === 'mouse') {
        this.mouse.x = ev.clientX;
        this.mouse.y = ev.clientY;
        if (this.game) this.mouse.on = true;
        if (this.fppOn() && !this.paused) this.turn(ev.movementX, ev.movementY, 0.0028);
        return;
      }
      if (ev.pointerId === this.look.id) {
        this.turn(ev.clientX - this.look.x, ev.clientY - this.look.y, 0.007);
        this.look.x = ev.clientX; this.look.y = ev.clientY;
        return;
      }
      for (const s of [this.move, this.aim]) {
        if (!s.active || ev.pointerId !== s.id) continue;
        let dx = ev.clientX - s.bx, dy = ev.clientY - s.by;
        const len = Math.hypot(dx, dy), max = this.stickMax;
        if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
        s.x = dx / max;
        s.y = dy / max;
        this.knob(s);
      }
    });
    const up = (ev: PointerEvent) => {
      if (ev.pointerId === this.look.id) this.look.id = -1;
      if (ev.pointerType === 'mouse') { if (ev.button === 0) this.mouse.down = false; return; }
      for (const s of [this.move, this.aim]) {
        if (ev.pointerId !== s.id) continue;
        Object.assign(s, { active: false, id: -1, x: 0, y: 0 });
        s.el.classList.add('hidden');
      }
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('contextmenu', (ev) => { if (this.game) ev.preventDefault(); });
  }

  private knob(s: Stick) {
    (s.el.firstElementChild as HTMLElement).style.transform = `translate(${s.x * this.stickMax}px, ${s.y * this.stickMax}px)`;
  }

  private applySettings() {
    ANIM.lively = this.settings.anim !== 'classic';
    const s = this.settings;
    this.settingsEl.querySelectorAll<HTMLElement>('.seg').forEach((seg) => {
      const cur = String((s as unknown as Record<string, unknown>)[seg.dataset.key!]);
      seg.querySelectorAll<HTMLElement>('button').forEach((b) => b.classList.toggle('on', b.dataset.v === cur));
    });
    this.e.buttons?.classList.toggle('left', s.swap);
    this.sfx.enabled = s.sound;
    if (!s.sound) this.sfx.menuMusic(false);
    else if (!this.game) this.sfx.menuMusic(true);
    this.stickMax = s.stick === 'small' ? 44 : s.stick === 'large' ? 70 : 55;
    for (const st of [this.move, this.aim]) {
      if (!st) continue;
      st.el.style.width = st.el.style.height = `${this.stickMax * 2 + 10}px`;
      st.el.style.margin = `-${this.stickMax + 5}px 0 0 -${this.stickMax + 5}px`;
    }
    this.cb.settingsChanged(s);
  }

  private openSettings(inGame: boolean) {
    this.paused = inGame && !!this.game;
    this.settingsEl.querySelector('.leave')!.classList.toggle('hidden', !this.paused);
    (this.settingsEl.querySelector('.resume') as HTMLElement).textContent = this.paused ? 'WEITER' : 'ZURÜCK';
    this.settingsEl.classList.remove('hidden');
    this.mouse.down = false;
  }

  private closeSettings() {
    this.paused = false;
    this.settingsEl.classList.add('hidden');
  }

  /** Lobby ausblenden (Admin-Freiflug) */
  hideMenu() {
    this.menu.classList.add('hidden');
    this.lobbyPv?.stop();
  }

  showMenu() {
    this.hideWin();
    this.game = null;
    this.paused = false;
    this.sfx.ambience(null);
    this.sfx.spots([]);
    this.hud.classList.add('hidden');
    this.over.classList.add('hidden');
    this.settingsEl.classList.add('hidden');
    this.menu.classList.remove('hidden');
    this.clearLabels();
    const st = loadStats();
    this.menu.querySelector('.stats')!.textContent = st.games
      ? `Spiele: ${st.games}  •  Siege: ${st.wins}  •  Beste Platzierung: #${st.best}  •  Abschüsse: ${st.kills}`
      : 'Noch keine Runde gespielt';
    this.menu.querySelector('.portrait')!.classList.toggle('hidden', window.innerWidth > window.innerHeight);
    this.e.specbar.classList.add('hidden');
    if (!this.lobbyPv) this.lobbyPv = new Preview(this.menu.querySelector('.lb-pv') as HTMLCanvasElement, true);
    this.renderProfile();
    this.renderParty();
    this.lobbyPv.start();
    this.sfx.menuMusic(true);
  }

  /** nach dem Laden der Plüsch-Figuren Vorschau und Profilbild neu zeichnen */
  refreshLook() { this.renderProfile(); this.lockerUi.refresh(); }

  get playerColor() { return skinColor(this.profile); }
  get playerLook() { return { char: this.profile.char, chute: this.profile.chute, outfit: this.profile.outfit, design: { ...this.profile.chuteDesign }, wrap: this.profile.wrap as WrapId, ...hairLook(this.profile), trail: this.profile.trail ?? 'none' }; }

  get netName() { return (this.profile.netName || 'Spieler').slice(0, 12); }

  /** Online-Fenster: Raum erstellen oder mit Code beitreten */
  openOnline() {
    const box = this.menu.querySelector('.online') as HTMLElement;
    box.classList.remove('hidden');
    const nm = box.querySelector('.ol-nm') as HTMLInputElement;
    if (!this.profile.netName) { this.profile.netName = 'Spieler' + Math.floor(10 + Math.random() * 90); saveProfile(this.profile); }
    nm.value = this.profile.netName;
    this.renderOnline();
  }

  renderOnline(status?: string, state?: string) {
    const box = this.menu.querySelector('.online') as HTMLElement;
    const o = this.online;
    const active = !!o?.role;
    box.querySelector('.ol-choose')!.classList.toggle('hidden', active);
    box.querySelector('.ol-name')!.classList.toggle('hidden', active);
    box.querySelector('.ol-state')!.classList.toggle('hidden', !active);
    box.querySelector('.ol-leave')!.classList.toggle('hidden', !active);
    if (o?.role === 'host') box.querySelector('.ol-codebig')!.innerHTML = `Raum-Code<b>${o.code}</b><small>Schick diesen Code deinem Freund</small>`;
    else if (o?.role === 'guest') box.querySelector('.ol-codebig')!.innerHTML = `Raum<b>${o.code}</b>`;
    if (status !== undefined) {
      const st = box.querySelector('.ol-status') as HTMLElement;
      st.textContent = status;
      st.dataset.state = state ?? '';
    }
  }

  private openScreen(which: 'pass' | 'profile') {
    this.menu.classList.add('hidden');
    this.lobbyPv?.stop();
    (which === 'pass' ? this.passUi : this.profileUi).open();
  }

  private closeScreen() {
    this.passUi.close();
    this.profileUi.close();
    this.menu.classList.remove('hidden');
    this.renderProfile();
    this.lobbyPv?.start();
  }

  /** Bot-Freund in die Gruppe holen (eigenes Aussehen, fester Name für diese Sitzung) */
  private addFriend() {
    if (this.party.length >= 3) return;
    const used = new Set(this.party.map((p) => p.name));
    const name = botNames(20).find((n) => !used.has(n)) ?? 'Freund';
    const cr = Math.random();
    const outfits: Fighter['look']['outfit'][] = ['none', 'none', 'office', 'jogger', 'astronaut'];
    this.party.push({ name, color: BODY_COLORS[Math.floor(Math.random() * BODY_COLORS.length)], look: { char: cr < 0.5 ? 'man' : 'woman', chute: Math.random() < 0.5 ? 'round' : 'wing', outfit: outfits[Math.floor(Math.random() * outfits.length)] } });
    this.renderParty();
  }

  /** Gruppe anzeigen; mit Freunden sind nur passende Modi wählbar (2 = Duo, 3–4 = Squad) */
  renderParty() {
    const box = this.menu.querySelector('.lx-party') as HTMLElement;
    box.innerHTML = `<span class="lx-chip me">Du</span>` + this.party.map((f, i) => `<span class="lx-chip"><i style="background:#${f.color.toString(16).padStart(6, '0')}"></i>${f.name}<button data-rm="${i}" aria-label="Entfernen">×</button></span>`).join('')
      + (this.netPeer ? `<span class="lx-chip net"><i style="background:#43c463"></i>${esc(this.netPeer.name)} (online)</span>` : '')
      + (this.party.length < 3 && !this.online?.role ? `<button class="lx-chip lx-inv">+ Bot einladen</button>` : '')
      + `<button class="lx-chip lx-online${this.online?.connected ? ' on' : ''}">${this.online?.connected ? 'Online verbunden' : 'Online spielen'}</button>`;
    const guest = this.online?.role === 'guest' && this.online.connected;
    const go = this.menu.querySelector('.lx-go') as HTMLButtonElement;
    go.disabled = guest;
    go.textContent = guest ? 'WARTE AUF START' : 'SPIELEN';
    this.lobbyPv?.setFriends([...(this.netPeer ? [this.netPeer] : []), ...this.party].map((f) => ({ kind: f.look.char, color: f.color, outfit: f.look.outfit })));
    const n = this.party.length + (this.netPeer ? 1 : 0);
    const allowed: Settings['mode'][] = this.netPeer ? ['duo'] : n === 0 ? ['solo', 'duo', 'squad'] : n === 1 ? ['duo'] : ['squad'];
    if (!allowed.includes(this.settings.mode)) { this.settings.mode = allowed[0]; saveSettings(this.settings); }
    this.menu.querySelectorAll<HTMLButtonElement>('.modeseg button').forEach((b) => { b.disabled = !allowed.includes(b.dataset.mode as Settings['mode']); });
    this.renderMode();
  }

  private openLocker() {
    this.menu.classList.add('hidden');
    this.lobbyPv?.stop();
    this.lockerUi.open();
  }

  private closeLocker() {
    this.lockerUi.close();
    this.menu.classList.remove('hidden');
    this.renderProfile();
    this.lobbyPv?.start();
  }

  private renderMode() {
    const m = this.settings.mode;
    this.menu.querySelectorAll<HTMLElement>('.modeseg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    this.menu.querySelector('.msub')!.textContent =
      m === 'solo' ? `${FIGHTER_COUNT} Kämpfer  •  Nur einer überlebt`
      : m === 'duo' ? '50 Teams à 2  •  Das letzte Team gewinnt'
      : '25 Teams à 4  •  Das letzte Team gewinnt';
  }

  private renderProfile() {
    const pr = this.profile;
    const li = levelInfo(pr.xp);
    this.menu.querySelector('.lvlnum')!.textContent = `Level ${li.level}`;
    (this.menu.querySelector('.xpbar i') as HTMLElement).style.width = `${(li.into / li.need) * 100}%`;
    this.menu.querySelector('.xptext')!.textContent = `${li.into} / ${li.need} XP`;
    const cd = pr.chuteDesign;
    this.lobbyPv?.set(pr.char, skinColor(pr), pr.chute, false, pr.outfit, cd, hairLook(pr));
    (this.menu.querySelector('.lb-av') as HTMLImageElement).src = portrait(pr.char, skinColor(pr), 3, pr.outfit ?? 'none', hairLook(pr));
    // Profilkarte mit Banner und Rahmen
    const ban = BANNERS.find((b) => b.id === pr.banner) ?? BANNERS[0], fr = FRAMES.find((f) => f.id === pr.frame) ?? FRAMES[0];
    (this.menu.querySelector('.lb-prof') as HTMLElement).style.background = ban.css;
    (this.menu.querySelector('.lb-av') as HTMLElement).style.border = fr.css;
    // Pass-Fortschritt
    const pi = passInfo(pr);
    this.menu.querySelector('.lp-tier')!.textContent = `Stufe ${pi.tier}/${PASS_TIERS}`;
    (this.menu.querySelector('.lp-bar i') as HTMLElement).style.width = `${(pi.into / pi.need) * 100}%`;
    this.menu.querySelector('.lp-txt')!.textContent = pi.ready ? `${pi.ready} ${pi.ready === 1 ? 'Box' : 'Boxen'} bereit zum Öffnen` : `${pi.into} / ${pi.need} XP bis zur nächsten Box`;
    this.menu.querySelector('.lb-pass')!.classList.toggle('glow', pi.ready > 0);
    const badge = this.menu.querySelector('.nv-badge') as HTMLElement;
    badge.textContent = String(pi.ready);
    badge.classList.toggle('hidden', !pi.ready);
    this.menu.querySelectorAll<HTMLElement>('.dl-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.dt === this.dailyTab));
    const tl = this.menu.querySelector('.tasks')!;
    tl.innerHTML = '';
    if (this.dailyTab === 'week') {
      for (const t of pr.weekly.tasks) {
        const row = document.createElement('div');
        row.className = 'task' + (t.done ? ' done' : '');
        const shown = t.kind === 'survive' ? `${Math.floor(t.progress / 60)}/${Math.round(t.target / 60)} min` : `${t.progress}/${t.target}`;
        row.innerHTML = `<span></span><b>${t.done ? 'Erledigt' : shown}</b>`;
        row.querySelector('span')!.textContent = weeklyText(t);
        tl.append(row);
      }
      return;
    }
    for (const t of pr.daily.tasks) {
      const row = document.createElement('div');
      row.className = 'task' + (t.done ? ' done' : '');
      const shown = t.kind === 'survive' ? `${Math.floor(t.progress / 60)}/${Math.round(t.target / 60)} min` : `${t.progress}/${t.target}`;
      row.innerHTML = `<span></span><b>${t.done ? 'Erledigt' : shown}</b>`;
      row.querySelector('span')!.textContent = taskText(t);
      tl.append(row);
    }
  }

  /** Handy im Hochformat: Spiel pausieren und zum Drehen auffordern */
  blocked() {
    const b = !!this.game && this.touch && window.innerHeight > window.innerWidth;
    this.rotateEl.classList.toggle('hidden', !b);
    return b;
  }

  startRound(game: Game) {
    this.hideWin();
    this.game = game;
    this.wIconKey = '';
    this.lobbyPv?.stop();
    this.paused = false;
    this.menu.classList.add('hidden');
    this.over.classList.add('hidden');
    this.settingsEl.classList.add('hidden');
    this.hud.classList.remove('hidden');
    this.clearLabels();
    this.feed.forEach((f) => f.el.remove());
    this.feed = [];
    this.reward = null;
    this.sfx.menuMusic(false);
    this.bigOpen = false;
    this.e.specbar.classList.add('hidden');
    this.tut = { step: this.profile.tutorialDone ? -1 : 0, t: 0 };
    this.lastStepPos = { x: game.player.x, y: game.player.y };
    this.miniBase = this.buildMiniBase(game, 320);
    this.bigBase = this.buildMiniBase(game, 1536);
    this.e.team.innerHTML = '';
    this.teamRows = [];
    // Profil: immer man selbst, dazu die Teamkameraden (Bild, Name, Leben und Schild)
    const mates = game.mode === 'solo' ? [] : game.teammates(game.player);
    this.e.team.classList.remove('hidden');
    for (const m of [game.player, ...mates]) {
      const row = $(`<div class="tm"><img class="tm-av" alt=""><div class="tm-info"><span class="tm-n"></span><div class="tm-bar ar"><i></i></div><div class="tm-bar"><i></i></div></div></div>`);
      if (m.isPlayer) row.classList.add('me');
      row.querySelector('.tm-n')!.textContent = m.isPlayer ? 'Du' : m.name;
      const img = row.querySelector('img') as HTMLImageElement;
      img.src = portrait(m.look.char, m.color, m.id * 7 + 3, m.look.outfit ?? 'none');
      this.e.team.append(row);
      const bars = row.querySelectorAll('.tm-bar i');
      this.teamRows.push({ f: m, row, bar: bars[1] as HTMLElement, ar: bars[0] as HTMLElement });
    }
    for (const f of game.fighters) {
      if (f.isPlayer) continue;
      const el = $(`<div class="lbl"><div class="n"></div><div class="b dn"><i></i></div></div>`);
      if (game.mode !== 'solo' && f.team === game.player.team) el.classList.add('mate');
      el.querySelector('.n')!.textContent = f.name;
      this.labelsLayer.append(el);
      this.labels.set(f, { el, dn: el.querySelector('.dn') as HTMLElement });
    }
  }

  private clearLabels() {
    this.labels.forEach((l) => l.el.remove());
    this.labels.clear();
    this.ring.classList.add('hidden');
  }

  applyInput(game: Game, r: Renderer) {
    const k = this.keys;
    let mx = 0, my = 0;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) my += 1;
    if (this.move.active) {
      // kleine Totzone, danach weich ansteigend
      const len = Math.hypot(this.move.x, this.move.y);
      if (len > 0.12) { mx += this.move.x; my += this.move.y; }
    }
    const fpp = this.fppOn();
    if (fpp && !this.fppWas) { this.fppYaw = game.player.aim; this.fppPitch = -0.05; }
    this.fppWas = fpp;
    game.input.fpp = fpp;
    if (fpp) {
      // WASD / Stick relativ zur Blickrichtung (W = vorwärts)
      const fx = Math.cos(this.fppYaw), fy = Math.sin(this.fppYaw);
      const fwd = -my, side = mx;
      mx = fx * fwd - fy * side;
      my = fy * fwd + fx * side;
    }
    game.input.mx = mx;
    game.input.my = my;
    // Aufheben überall gleich: kurz auf dem Gegenstand stehen bleiben
    game.input.autoWeapon = true;

    game.input.aim = null;
    game.input.firing = false;
    const p = game.player;
    if (fpp) {
      game.input.aim = this.fppYaw;
      game.input.firing = this.mouse.down || this.fireHeld;
    } else if (this.aim.active) {
      const len = Math.hypot(this.aim.x, this.aim.y);
      if (len > 0.15) {
        game.input.aim = Math.atan2(this.aim.y, this.aim.x);
        game.input.firing = len > 0.45;
      }
    } else if (this.mouse.on && p.alive) {
      const w = r.groundPoint(this.mouse.x, this.mouse.y);
      if (w) {
        game.input.aim = Math.atan2(w.y - p.y, w.x - p.x);
        game.input.firing = this.mouse.down;
      }
    }
    if (this.pending.jump) game.input.jump = true;
    if (this.pending.heal) game.input.heal = true;
    if (this.pending.reload) game.input.reload = true;
    if (this.pending.pickup) game.input.pickup = true;
    if (this.pending.swap) game.input.swap = true;
    this.pending = { jump: false, heal: false, reload: false, pickup: false, swap: false };
  }

  handle(events: GameEvent[], game: Game, r: Renderer) {
    const p = game.player;
    const dist = (x: number, y: number) => Math.hypot(x - p.x, y - p.y);
    for (const ev of events) {
      switch (ev.type) {
        case 'shot':
          this.sfx.shot(ev.wid, ev.f === p ? 0 : dist(ev.x, ev.y));
          break;
        case 'punch':
          if (dist(ev.f.x, ev.f.y) < 500) this.sfx.punch(ev.hit);
          break;
        case 'explode':
          this.sfx.shot('rocket', dist(ev.x, ev.y) * 0.6);
          break;
        case 'hit':
          if (ev.byPlayer && ev.big) {
            this.sfx.hit();
            this.hitMarker(r, ev.x, ev.y, false);
          }
          break;
        case 'airdrop':
          this.sfx.incoming();
          break;
        case 'down': {
          const mine = ev.by === p, me = ev.f === p;
          const who = mine ? 'Du hast' : `${ev.by ? ev.by.name : 'Die Zone'} hat`;
          this.feedLine(`${who} ${me ? 'dich' : ev.f.name} niedergeschlagen`, me ? '#ff6b6b' : mine ? '#ffb347' : '#dddddd');
          if (mine) { this.sfx.hit(); this.hitMarker(r, ev.f.x, ev.f.y, false); }
          if (me) this.sfx.hurt();
          else if (game.mode !== 'solo' && ev.f.team === p.team) this.sfx.mateDown();
          break;
        }
        case 'revive':
          if (ev.f.team === p.team) this.feedLine(ev.f === p ? 'Du wurdest wiederbelebt' : `${ev.f.name} wurde wiederbelebt`, '#6fe08b');
          break;
        case 'playerOut':
          this.notice('Du bist raus. Du schaust deinem Team zu');
          if (game.spectate) {
            this.e.specbar.classList.remove('hidden');
            (this.e.specbar.querySelector('.toresult') as HTMLElement).classList.add('hidden');
          }
          break;
        case 'pickup':
          if (ev.f !== game.player) break;
          if (ev.kind.startsWith('a:')) this.sfx.pickup(); else this.sfx.pickupKind(ev.kind);
          break;
        case 'crate':
          if (dist(ev.o.x, ev.o.y) < 300) this.sfx.crate();
          break;
        case 'jump':
          if (ev.f === p) {
            this.sfx.dropWhoosh();
            // weißer Blitz, dann blendet er weich aus
            const wf = this.e.whiteflash;
            wf.style.opacity = '';
            (this.e.dropsel.querySelector('.ds-map') as HTMLElement).style.transform = '';
            wf.classList.remove('fade');
            wf.classList.add('on');
            void wf.offsetWidth;
            wf.classList.add('fade');
            wf.classList.remove('on');
          }
          break;
        case 'chute':
          if (ev.f === p) this.sfx.chuteOpen();
          break;
        case 'kill': {
          const color = ev.me ? '#ff6b6b' : ev.mine ? '#ffd23f' : '#ffffff';
          const txt = ev.killer === 'Zone' ? `${ev.victim} von der Zone erwischt` : ev.killer === 'Selbst' ? `${ev.victim} von der eigenen Explosion erwischt` : `${ev.killer} → ${ev.victim} (${ev.weapon})`;
          this.feedLine(txt, color);
          if (ev.mine) { this.sfx.kill(); this.hitMarker(r, ev.f.x, ev.f.y, true); this.killNote(ev.victim); }
          break;
        }
        case 'toast':
          this.toast(ev.text, ev.color);
          break;
        case 'damage':
          if (ev.toPlayer && ev.amount > 3) this.sfx.hurt();
          if (ev.toPlayer && ev.fromX !== null && ev.fromY !== null) this.damageDir(Math.atan2(ev.fromY - p.y, ev.fromX - p.x));
          if ((ev.byPlayer || ev.toPlayer) && ev.amount > 0) {
            const s = r.project(ev.f.x, ev.f.y, 2.6);
            if (!s.on) break;
            const el = document.createElement('div');
            el.className = 'dmg';
            el.textContent = ev.toPlayer ? `-${ev.amount}` : String(ev.amount);
            // Treffer auf Schild = blau, auf Leben = weiß
            el.style.color = ev.toPlayer ? '#ff5a5a' : ev.shield ? '#5fb4ff' : '#ffffff';
            el.style.transform = `translate(${s.x + (Math.random() - 0.5) * 20}px, ${s.y}px)`;
            this.labelsLayer.append(el);
            setTimeout(() => el.remove(), 750);
          }
          break;
        case 'gameover': {
          const rs = ev.result;
          this.reward = awardRound(this.profile, {
            place: rs.place, kills: rs.kills, win: rs.win, seconds: Math.max(0, (rs.time - PLANE_TIME) / 1000),
            chests: game.stats.chests, airdrops: game.stats.airdrops, shields: game.stats.shields,
            damage: game.stats.damage, weaponKills: game.stats.weaponKills, pistolWin: rs.win && game.player.weapon.id === 'pistol',
          });
          if (!this.profile.tutorialDone) { this.profile.tutorialDone = true; saveProfile(this.profile); }
          setTimeout(() => this.showOver(rs), rs.win ? 900 : 2600);
          break;
        }
      }
    }
  }

  notice(text: string) { this.toast(text, '#ffffff'); }

  private toast(text: string, color: string) {
    const t = this.e.toast;
    t.textContent = text;
    t.style.color = color;
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
  }

  /** kleines Kreuz an der Trefferstelle; rot und größer beim Abschuss */
  private hitMarker(r: Renderer, x: number, y: number, kill: boolean) {
    // Treffer-Kreuze sind auf Wunsch abgeschaltet (Treffer hört man am Ton)
    if (HIT_MARKS) this.drawHitMark(r, x, y, kill);
  }

  private drawHitMark(r: Renderer, x: number, y: number, kill: boolean) {
    const s = r.project(x, y, 1.2);
    if (!s.on) return;
    const el = document.createElement('div');
    el.className = 'hitmark' + (kill ? ' kill' : '');
    el.style.transform = `translate(${s.x}px, ${s.y}px)`;
    this.labelsLayer.append(el);
    setTimeout(() => el.remove(), kill ? 600 : 260);
  }

  /** Ich-Perspektive gerade aktiv (am Boden, am Leben) */
  fppOn() {
    const g = this.game;
    return !!g && this.settings.view === 'fpp' && g.player.alive && g.player.phase === 'ground' && !g.over;
  }

  private turn(dx: number, dy: number, k: number) {
    this.fppYaw += dx * k;
    this.fppPitch = Math.max(-0.6, Math.min(0.35, this.fppPitch - dy * k));
  }

  setBig(on: boolean) {
    this.bigOpen = on && !!this.game;
    this.e.bigmap.classList.toggle('hidden', !this.bigOpen);
    this.e.bighint.textContent = this.touch ? 'Tippen zum Schließen' : 'Tab loslassen zum Schließen';
    if (this.bigOpen && this.game) this.drawMini(this.game, this.bigCanvas, this.bigBase, 1536);
  }

  private feedLine(txt: string, color: string) {
    const el = document.createElement('div');
    el.textContent = txt;
    el.style.color = color;
    this.e.feed.append(el);
    this.feed.push({ el, t: performance.now() });
    while (this.feed.length > 5) this.feed.shift()!.el.remove();
  }

  /** kleines Fadenkreuz mit Namen über der Lebensleiste, blendet wieder aus */
  private killNoteTimer = 0;
  private killNote(name: string) {
    const el = this.e.killnote;
    el.querySelector('.kn-name')!.textContent = name;
    el.classList.remove('hidden', 'show');
    void el.offsetWidth;
    el.classList.add('show');
    window.clearTimeout(this.killNoteTimer);
    this.killNoteTimer = window.setTimeout(() => el.classList.add('hidden'), 2300);
  }

  /** roter Bogen am Bildschirmrand: aus dieser Richtung kam der Schaden */
  private damageDir(angle: number) {
    const el = document.createElement('div');
    el.className = 'dmgdir';
    // in der Ich-Perspektive relativ zur Blickrichtung (oben = vorne)
    el.style.transform = `rotate(${this.fppOn() ? angle - this.fppYaw : angle + Math.PI / 2}rad)`;
    this.dirsLayer.append(el);
    setTimeout(() => el.remove(), 1100);
  }

  private hideWin() {
    this.frozen = false;
    this.winEl.classList.add('hidden');
    this.victory?.stop();
    cancelAnimationFrame(this.confettiRaf);
  }

  /** Siegesbildschirm: umrahmtes Fenster über dem angehaltenen Spiel, Sieger tanzen ihr Emote auf dem Podest */
  private showWin(r: GameResult) {
    const g = this.game!;
    this.frozen = true;
    this.e.toast.classList.remove('show');
    this.e.tip.classList.add('hidden');
    this.e.specbar.classList.add('hidden');
    const solo = g.mode === 'solo';
    this.winEl.querySelector('.wb1')!.textContent = solo ? 'SIEG! #1' : 'TEAM-SIEG!';
    this.winEl.querySelector('.wb2')!.textContent = solo ? 'Du hast als Letzter überlebt' : 'Euer Team hat gewonnen';
    // Gewinner: du in der Mitte, Mitspieler daneben (Bots mit zufälligem freien Emote)
    const basic = EMOTES.filter((e) => e.level <= 5).map((e) => e.id);
    const mates = solo ? [] : g.teammates(g.player);
    const team = [...mates.slice(0, Math.ceil(mates.length / 2)), g.player, ...mates.slice(Math.ceil(mates.length / 2))];
    const chars = team.map((f) => ({
      kind: f.look.char, color: f.color, outfit: f.look.outfit ?? 'none', seed: f.id * 7 + 3, name: f.isPlayer ? 'Du' : f.name, hair: f.look.hair, hairColor: f.look.hairColor, accessory: f.look.accessory,
      emote: (f.isPlayer ? this.profile.emote : basic[(f.id * 7) % basic.length]) as EmoteId,
    }));
    if (!this.victory) this.victory = new Victory(this.winEl.querySelector('.win-cv') as HTMLCanvasElement);
    this.winEl.classList.remove('hidden');
    this.victory.set(chars);
    this.victory.start();
    const names = this.winEl.querySelector('.win-names')!;
    names.innerHTML = chars.length > 1 ? chars.map((c) => `<span>${c.name} · ${EMOTES.find((e) => e.id === c.emote)?.name ?? ''}</span>`).join('') : '';
    const s = Math.floor(r.time / 1000);
    const rw = this.reward;
    this.winEl.querySelector('.win-stats')!.innerHTML =
      `<span>Abschüsse <b>${r.kills}</b></span><span>Überlebt <b>${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</b></span><span>Schaden <b>${Math.round(g.stats.damage).toLocaleString('de-DE')}</b></span>` +
      (rw ? `<span><b>+${rw.xp} XP</b></span>` : '');
    this.winEl.querySelector('.win-reward')!.textContent = [rw && rw.levelAfter > rw.levelBefore ? `Level ${rw.levelAfter} erreicht!` : '', rw && rw.tierAfter > rw.tierBefore ? `Pass-Stufe ${rw.tierAfter}: neue Box!` : ''].filter(Boolean).join('  •  ');
    this.sfx.victory();
    this.startConfetti();
  }

  private startConfetti() {
    // zwei unsichtbare Kanonen unten links/rechts schießen Konfetti nach oben; es regnet kurz und ist dann weg
    const cv = this.winEl.querySelector('.win-confetti') as HTMLCanvasElement;
    const ctx = cv.getContext('2d')!;
    const cols = ['#ffd23f', '#ff5a7a', '#4fc3ff', '#7be07b', '#c070ff', '#ffffff'];
    const parts = Array.from({ length: 180 }, (_, i) => {
      const left = i % 2 === 0, ang = (left ? 1 : -1) * (0.15 + Math.random() * 0.4), sp = 1.25 + Math.random() * 0.6;
      return { x: left ? 0.02 : 0.98, y: 1.02, vx: Math.sin(ang) * sp * 0.55, vy: -Math.cos(ang) * sp, r: Math.random() * 6, vr: (Math.random() - 0.5) * 12, w: 6 + Math.random() * 6, c: cols[Math.floor(Math.random() * cols.length)], delay: (i % 2 ? 0.09 : 0) + Math.random() * 0.12, sway: Math.random() * 6 };
    });
    let last = performance.now(), t0 = last;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000), age = (now - t0) / 1000; last = now;
      const w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      ctx.clearRect(0, 0, w, h);
      let alive = 0;
      for (const p of parts) {
        if (age < p.delay) continue;
        // Schwerkraft, Luftwiderstand, beim Fallen leichtes Hin- und Herschweben
        p.vy += 1.1 * dt; p.vx *= Math.pow(0.35, dt); p.vy = Math.min(p.vy, 0.22);
        const flutter = p.vy > 0 ? Math.sin(age * 4 + p.sway) * 0.05 : 0;
        p.x += (p.vx + flutter) * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        if (p.y > 1.08) continue;
        alive++;
        const fade = Math.min(1, Math.max(0, (6 - age) / 1.5));
        ctx.save(); ctx.globalAlpha = fade; ctx.translate(p.x * w, p.y * h); ctx.rotate(p.r);
        ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -2.5, p.w, 5 * Math.abs(Math.cos(p.r * 1.3)) + 1); ctx.restore();
      }
      if ((alive > 0 || age < 0.5) && age < 7) this.confettiRaf = requestAnimationFrame(loop);
      else ctx.clearRect(0, 0, w, h);
    };
    cancelAnimationFrame(this.confettiRaf);
    this.confettiRaf = requestAnimationFrame(loop);
  }

  private showOver(r: GameResult) {
    if (!this.game) return;
    if (r.win) { this.showWin(r); return; }
    this.e.toast.classList.remove('show');
    this.e.tip.classList.add('hidden');
    this.e.specbar.classList.add('hidden');
    const rw = this.reward;
    const box = this.over.querySelector('.reward') as HTMLElement;
    box.innerHTML = '';
    if (rw) {
      const head = document.createElement('div');
      head.className = 'rw-head';
      head.textContent = `+${rw.xp} XP` + (rw.levelAfter > rw.levelBefore ? `  •  Level ${rw.levelAfter} erreicht!` : '');
      box.append(head);
      for (const l of rw.lines) { const d = document.createElement('div'); d.textContent = l; box.append(d); }
      for (const t of rw.tasksDone) { const d = document.createElement('div'); d.className = 'rw-task'; d.textContent = `Aufgabe erledigt: ${t}`; box.append(d); }
      if (rw.tierAfter > rw.tierBefore) { const d = document.createElement('div'); d.className = 'rw-pass'; d.textContent = `Saison-Pass Stufe ${rw.tierAfter} erreicht! ${rw.tierAfter - rw.tierBefore === 1 ? 'Eine neue Box wartet' : `${rw.tierAfter - rw.tierBefore} neue Boxen warten`}`; box.append(d); }
    }
    this.over.querySelector('.watch')!.classList.toggle('hidden', r.win || this.game.aliveCount() < 1);
    const big = this.over.querySelector('.big') as HTMLElement;
    big.textContent = r.win ? 'SIEG!' : `Platz #${r.place}`;
    (this.e.specbar.querySelector('.toresult') as HTMLElement).classList.remove('hidden');
    big.classList.toggle('win', r.win);
    const solo = this.game.mode === 'solo';
    this.over.querySelector('.osub')!.textContent = r.win
      ? (solo ? 'Du bist der letzte Überlebende' : 'Dein Team hat gewonnen')
      : solo ? `von ${r.teams} Kämpfern` : `von ${r.teams} Teams`;
    const s = Math.floor(r.time / 1000);
    this.over.querySelector('.ostats')!.textContent = `Abschüsse: ${r.kills}   •   Überlebt: ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    this.over.classList.remove('hidden');
  }

  update(game: Game, r: Renderer) {
    this.sfx.frame();
    const p = game.player;
    // Ortsname einblenden, wenn man einen Ort betritt
    if (p.alive && (p.phase === 'ground' || p.phase === 'fall')) {
      let here = '';
      for (const q of game.map.pois) if (Math.hypot(q.x - p.x, q.y - p.y) < Math.max(450, q.r)) { here = q.name; break; }
      if (here && here !== this.curPlace) {
        const b = this.e.placebanner;
        b.querySelector('b')!.textContent = here;
        b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
      }
      this.curPlace = here;
    }
    const fppNow = this.fppOn();
    this.e.xhair.classList.toggle('hidden', !fppNow || p.downed);
    this.e.fire.classList.toggle('hidden', !fppNow || !this.touch || p.downed);
    if (!fppNow && document.pointerLockElement) document.exitPointerLock();
    // Schritte, Zonenwarnung, Flugzeug, Nachladen
    if (p.alive && p.phase === 'ground') {
      this.stepDist += Math.hypot(p.x - this.lastStepPos.x, p.y - this.lastStepPos.y);
      if (this.stepDist > 70) { this.stepDist = 0; this.sfx.step(); }
    }
    this.lastStepPos = { x: p.x, y: p.y };
    if (game.playerOutside() && game.time > this.zoneBeep) { this.zoneBeep = game.time + 1000; this.sfx.zoneWarn(); }
    this.sfx.wind(p.alive && p.phase === 'fall' ? (p.z > CHUTE_Z ? 1 : 0.28) : 0, p.phase === 'fall' && p.z > CHUTE_Z ? 1 : 0.1);
    // Biom-Klang: nur am Boden bzw. im Fallschirm, im Kern eines Bioms
    {
      let reg: string | null = null, bd = Infinity;
      if (p.phase !== 'plane' && !game.over) for (const rg of game.map.regions) { const d = Math.hypot(rg.x - p.x, rg.y - p.y) / rg.r; if (d < 0.85 && d < bd) { bd = d; reg = rg.kind; } }
      const amb: AmbKind | null = reg === 'forest' ? 'forest' : reg === 'beach' ? 'beach' : reg === 'snow' ? 'snow3' : reg === 'desert' ? 'desert3' : reg === 'grove' ? 'grove5' : null;
      this.sfx.ambience(amb);
      // Geräusche aus Objekten in der Nähe (Lautstärke nach Entfernung, links/rechts nach Richtung)
      if (p.phase === 'plane' || game.over) this.sfx.spots([]);
      else {
        const m = game.map, out: { k: 'stream' | 'falls' | 'fountain' | 'fire' | 'surf'; d: number; dx: number }[] = [];
        let rd = Infinity, rdx = 0;
        for (let i = 0; i < m.river.pts.length - 1; i++) {
          const a0 = m.river.pts[i], a1 = m.river.pts[i + 1], vx = a1.x - a0.x, vy = a1.y - a0.y, l2 = vx * vx + vy * vy || 1;
          const t = Math.max(0, Math.min(1, ((p.x - a0.x) * vx + (p.y - a0.y) * vy) / l2)), cx = a0.x + vx * t, cy = a0.y + vy * t, d = Math.hypot(p.x - cx, p.y - cy);
          if (d < rd) { rd = d; rdx = cx - p.x; }
        }
        out.push({ k: 'stream', d: Math.max(0, rd - m.river.width / 2), dx: rdx });
        // Küste: Abstand zum Meer (am Strand übernimmt die Strand-Atmosphäre)
        if (amb !== 'beach') {
          const cdx = p.x - ISLAND.x, cdy = p.y - ISLAND.y, cd = Math.hypot(cdx, cdy) || 1, R = landRadius(Math.atan2(cdy, cdx));
          out.push({ k: 'surf', d: Math.max(0, R - cd), dx: cdx / cd * 400 });
        }
        for (const pr of m.props) {
          const kk = pr.k === 'waterfall' ? 'falls' : pr.k === 'fountain' ? 'fountain' : pr.k === 'campfire' ? 'fire' : null;
          if (kk) out.push({ k: kk, d: Math.hypot(pr.x - p.x, pr.y - p.y), dx: pr.x - p.x });
        }
        this.sfx.spots(out);
        // gelegentlich: Tempelglocke und Bambus-Wasserspiel
        const temple = m.houses.find((h) => h.style === 'temple'), shishi = m.props.find((x) => x.k === 'shishi');
        if (temple) this.sfx.spotOnce('gong', Math.hypot(temple.x - p.x, temple.y - p.y), temple.x - p.x, 22);
        if (shishi) this.sfx.spotOnce('clack', Math.hypot(shishi.x - p.x, shishi.y - p.y), shishi.x - p.x, 4);
      }
    }
    if (p.reloading && !this.wasReloading) this.sfx.reload();
    this.wasReloading = p.reloading;
    // Teamleiste
    for (const t of this.teamRows) {
      const f = t.f;
      t.row.classList.toggle('dead', !f.alive);
      t.row.classList.toggle('down', f.alive && f.downed);
      t.bar.style.width = `${!f.alive ? 0 : f.downed ? f.downHp : Math.max(0, f.hp)}%`;
      t.ar.style.width = `${f.alive && !f.downed ? f.armor : 0}%`;
    }
    this.e.downnote.classList.toggle('hidden', !(p.alive && p.downed));
    if (p.downed) (this.e.downnote.querySelector('i') as HTMLElement).style.width = `${p.downHp}%`;
    // Zuschauen
    if (game.spectate && !this.e.specbar.classList.contains('hidden')) this.e.specname.textContent = game.spectate.name;
    this.updateTutorial(game);
    this.e.alive.textContent = String(game.aliveCount());
    this.e.kills.textContent = String(p.kills);
    const zi = game.zoneInfo();
    this.e.zone.textContent = zi.text;
    this.e.zone.classList.toggle('urgent', zi.urgent);
    this.e.warn.classList.toggle('hidden', !game.playerOutside());
    // Waffe als Bild in Seltenheitsfarbe; Fäuste als Text
    const wkey = p.weapon.id + p.weapon.tier;
    if (wkey !== this.wIconKey) {
      this.wIconKey = wkey;
      const img = this.hud.querySelector('.wicon') as HTMLImageElement;
      const fists = p.weapon.id === 'fists';
      img.src = fists ? '' : gunIcon(p.weapon.id, p.weapon.tier, p.look.wrap);
      img.alt = p.weapon.name;
      img.classList.toggle('hidden', fists);
      this.e.wname.textContent = fists ? p.weapon.name : '';
      (this.hud.querySelector('.wslot') as HTMLElement).style.setProperty('--tc', hex(TIER_COLORS[p.weapon.tier]));
      this.hud.querySelector('.wslot')!.classList.toggle('gun', !fists);
    }
    this.e.ammo.textContent = p.weapon.id === 'fists' ? 'Nahkampf' : p.reloading ? 'Lädt…' : `${p.mag} / ${p.ammo}`;
    // Munition in der Farbe ihrer Sorte; fast leer: rot und kurzes Blinken
    const at = ammoOf(p.weapon.id);
    const low = !!at && p.ammo < p.weapon.mag && !p.reloading;
    this.e.ammo.style.color = !at ? '' : low ? '#ff4b3e' : AMMO[at].color;
    if (low && !this.ammoLow) { this.e.ammo.classList.remove('blink'); void this.e.ammo.offsetWidth; this.e.ammo.classList.add('blink'); }
    this.ammoLow = low;
    this.e.hpBar.style.width = `${Math.max(0, p.hp)}%`;
    this.e.hpBar.style.background = p.hp > 50 ? '' : p.hp > 25 ? '#ffcc00' : '#ff3b30';
    this.e.hpText.textContent = String(Math.ceil(Math.max(0, p.hp)));
    this.e.arBar.style.width = `${p.armor}%`;

    const inPlane = p.phase === 'plane';
    const ground = p.phase === 'ground' && p.alive && !game.over;
    this.e.jump.classList.add('hidden');
    this.e.dropsel.classList.toggle('hidden', !inPlane || !p.alive);
    if (inPlane) this.updateDropSel(game);
    this.e.buttons.classList.toggle('hidden', !ground || p.downed || p.weapon.id === 'fists');

    // Aufheben-Karte für Waffen
    const nw = null as typeof game.nearbyWeapon;
    this.e.pickcard.classList.toggle('hidden', !nw);
    if (nw) {
      const w = parseWeapon(nw.kind);
      const col = hex(TIER_COLORS[w.tier]);
      this.e.pickcard.style.borderColor = col;
      this.e.pcIcon.style.background = col;
      this.e.pcName.textContent = `${w.name} · ${RARITY_NAMES[w.tier]}`;
      this.e.pcStats.textContent = `Schaden ${w.damage * w.pellets}  •  Reichweite ${Math.round(w.range / 10)} m  •  Magazin ${w.mag}`;
    }
    this.e.prompt.textContent = p.phase === 'fall' ? (p.z > CHUTE_Z ? '' : 'Lenk deinen Fallschirm zum Landeplatz') : '';
    this.e.center.textContent = '';

    // Namensschilder
    for (const [f, l] of this.labels) {
      if (!f.alive || f.phase !== 'ground' || !r.fighterVisible(f)) {
        l.el.style.display = 'none';
        continue;
      }
      const s = r.project(f.x, f.y, 2.9);
      if (!s.on) {
        l.el.style.display = 'none';
        continue;
      }
      l.el.style.display = '';
      l.el.style.transform = `translate(${s.x}px, ${s.y - 18}px)`;
      // rote Leiste nur bei Niedergeschlagenen
      l.dn.style.display = f.downed ? '' : 'none';
      if (f.downed) (l.dn.firstElementChild as HTMLElement).style.width = `${Math.max(0, f.downHp)}%`;
    }

    const now = performance.now();
    this.feed = this.feed.filter((f) => {
      if (now - f.t > 6000) {
        f.el.remove();
        return false;
      }
      return true;
    });

    // große Karte jedes Bild, damit Pfeil und Sturm flüssig laufen; Minikarte reicht 10x pro Sekunde
    if (this.bigOpen) this.drawMini(game, this.bigCanvas, this.bigBase, 1536);
    if (now - this.lastMini > 100) {
      this.lastMini = now;
      this.drawMini(game);
    }
  }

  private updateTutorial(game: Game) {
    const p = game.player;
    const tip = this.e.tip;
    if (this.tut.step < 0 || !p.alive) { tip.classList.add('hidden'); return; }
    const now = game.time;
    const t = this.touch;
    const steps: { text: string; until: () => boolean }[] = [
      { text: t ? 'Tippe auf die Karte, um zu wählen, wo du landest' : 'Klick auf die Karte, um zu wählen, wo du landest', until: () => p.phase !== 'plane' },
      { text: t ? 'Lenk den Fallschirm mit dem linken Stick' : 'Lenk den Fallschirm mit WASD', until: () => p.phase === 'ground' },
      { text: t ? 'Linker Stick: laufen  •  Rechter Stick: zielen, weit ziehen = schießen' : 'WASD: laufen  •  Maus: zielen  •  Linksklick: schießen', until: () => now - this.tut.t > 6500 },
      { text: 'Stell dich auf Gegenstände, um sie aufzuheben. Loot-Kisten stehen in Häusern', until: () => now - this.tut.t > 6500 },
      { text: 'Bleib innerhalb der Zone. Viel Glück!', until: () => now - this.tut.t > 5000 },
    ];
    const cur = steps[this.tut.step];
    if (!cur) {
      this.tut.step = -1;
      this.profile.tutorialDone = true;
      saveProfile(this.profile);
      tip.classList.add('hidden');
      return;
    }
    tip.textContent = cur.text;
    tip.classList.remove('hidden');
    if (cur.until()) { this.tut.step++; this.tut.t = now; }
  }

  /** Landepunkt-Auswahl: Karte mit Zone, eigenem Pfeil und den Punkten der Mitspieler, daneben der Countdown */
  private updateDropSel(game: Game) {
    const left = game.dropLeft();
    const sec = Math.ceil(left);
    this.e.dropsel.querySelector('.ds-num')!.textContent = String(sec);
    const fg = this.e.dropsel.querySelector('.ds-timer .fg') as SVGCircleElement;
    const C = 2 * Math.PI * 52;
    fg.style.strokeDasharray = `${C}`;
    fg.style.strokeDashoffset = `${C * (1 - left / (PLANE_TIME / 1000))}`;
    this.e.dropsel.classList.toggle('urgent', sec <= 5);
    // Übergang: in den letzten 0,7 s zoomt die Karte auf den Landepunkt und es wird weiß
    const map = this.e.dropsel.querySelector('.ds-map') as HTMLElement;
    const tr = Math.max(0, Math.min(1, (0.7 - left) / 0.7));
    const pick = game.dropPick;
    if (tr > 0) {
      const ox = pick ? (pick.x / WORLD) * 100 : 50, oy = pick ? (pick.y / WORLD) * 100 : 50;
      map.style.transformOrigin = `${ox}% ${oy}%`;
      map.style.transform = `scale(${1 + tr * tr * 2.6})`;
      this.e.whiteflash.style.opacity = String(tr * tr);
      (this.e.dropsel.querySelector('.ds-side') as HTMLElement).style.opacity = String(1 - tr * 2);
    } else if (map.style.transform) {
      (this.e.dropsel.querySelector('.ds-side') as HTMLElement).style.opacity = '';
      map.style.transform = '';
      this.e.whiteflash.style.opacity = '';
    }
    if (sec !== this.lastTick) { this.lastTick = sec; if (sec <= 5 && sec > 0) this.sfx.tick(sec <= 3); }
    this.e.dropsel.querySelector('.ds-hint')!.textContent = game.dropPick
      ? 'Landepunkt gesetzt. Du kannst ihn noch ändern'
      : this.touch ? 'Tippe auf die Karte' : 'Klick auf die Karte';
    const N = 1536, q = N / 320, k = N / WORLD;
    const cv = this.dropCanvas, g = cv.getContext('2d')!;
    if (this.bigBase) g.drawImage(this.bigBase, 0, 0);
    // erste Zone
    const zc = game.zoneCur;
    g.strokeStyle = '#b9a8ff'; g.lineWidth = 2.5 * q;
    g.beginPath(); g.arc(zc.x * k, zc.y * k, zc.r * k, 0, 7); g.stroke();
    const now = performance.now();
    const team = game.mode === 'solo' ? [] : game.teammates(game.player);
    const pins: { x: number; y: number; color: string; name: string; me: boolean }[] = [];
    for (const m of team) if (m.alive) pins.push({ x: m.landX, y: m.landY, color: hex(m.color), name: m.name, me: false });
    if (game.dropPick) pins.push({ x: game.dropPick.x, y: game.dropPick.y, color: hex(game.player.color), name: 'Du', me: true });
    for (const pn of pins) {
      const x = pn.x * k, y = pn.y * k, s = (pn.me ? 9 : 7) * q;
      if (pn.me) {
        const t = (now % 1400) / 1400;
        g.strokeStyle = `rgba(255,255,255,${0.9 * (1 - t)})`; g.lineWidth = 2 * q;
        g.beginPath(); g.ellipse(x, y, (4 + t * 16) * q, (2 + t * 8) * q, 0, 0, 7); g.stroke();
      }
      // Schatten am Boden
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.beginPath(); g.ellipse(x, y, s * 0.55, s * 0.25, 0, 0, 7); g.fill();
      // Standort-Nadel in der Spielerfarbe (Tropfenform, Spitze auf dem Punkt), leicht hüpfend
      const bob = Math.sin(now / 260 + pn.x) * 1.5 * q;
      this.pin(g, x, y + bob * 0.3 - 0.5 * q, s * 1.05, pn.color, bob);
      g.font = `900 ${(pn.me ? 10 : 8) * q}px Nunito, system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'bottom';
      g.lineWidth = 3 * q; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.fillStyle = '#fff';
      g.strokeText(pn.name, x, y - s * 2.45 + bob); g.fillText(pn.name, x, y - s * 2.45 + bob);
    }
    // Teamliste neben dem Countdown
    const tl = this.e.dropsel.querySelector('.ds-team')!;
    const html = team.length
      ? team.map((m) => `<div><i style="background:${hex(m.color)}"></i>${m.name}</div>`).join('')
      : '';
    if (tl.innerHTML !== html) tl.innerHTML = html;
  }

  private buildMiniBase(game: Game, N = 320) {
    const q = N / 320;
    const big = N > 400;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d')!;
    const k = N / WORLD;
    const map = game.map;
    let seed = 1234567;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // Meer
    const sea = g.createRadialGradient(N / 2, N / 2, N * 0.3, N / 2, N / 2, N * 0.75);
    sea.addColorStop(0, '#3fb6e0'); sea.addColorStop(1, '#1d6fa8');
    g.fillStyle = sea;
    g.fillRect(0, 0, N, N);
    if (big) {
      g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 1.4 * q;
      for (let i = 0; i < 70; i++) { const x = rnd() * N, y = rnd() * N, w = (6 + rnd() * 8) * q; g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x, y - 2.5 * q, x + w, y); g.stroke(); }
    }
    // Insel: Klippe, Strand, Gras
    const poly = (pts: { x: number; y: number }[], dy = 0) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x * k, p.y * k + dy) : g.moveTo(p.x * k, p.y * k + dy))); g.closePath(); };
    const coast = coastPolygon(240), inner = coastPolygon(240, BEACH_W);
    g.fillStyle = '#8c6f52'; poly(coast, 3 * q); g.fill();
    g.save(); g.shadowColor = 'rgba(160,235,255,0.9)'; g.shadowBlur = 8 * q; g.fillStyle = '#f1dc9f'; poly(coast); g.fill(); g.restore();
    g.fillStyle = '#86c95a'; poly(inner); g.fill();
    // Leuchtturm-Insel und Stege
    for (const i of ISLETS) { g.fillStyle = '#f1dc9f'; g.beginPath(); g.arc(i.x * k, i.y * k, i.r * k, 0, 7); g.fill(); g.fillStyle = '#86c95a'; g.beginPath(); g.arc(i.x * k, i.y * k, (i.r - 80) * k, 0, 7); g.fill(); }
    g.lineCap = 'butt';
    for (const pr of PIERS) { g.strokeStyle = '#a8763f'; g.lineWidth = Math.max(1.5 * q, pr.w * k); g.beginPath(); g.moveTo(pr.x1 * k, pr.y1 * k); g.lineTo(pr.x2 * k, pr.y2 * k); g.stroke(); }
    g.save(); poly(coast); g.clip();
    const RC: Record<string, string> = { snow: '#eef4fb', desert: '#e8c088', grove: '#a6dc78', beach: '#f1dc9f', farm: '#9ccd5e', industry: '#b9bcc2', forest: '#5d9f43', city: '#cfd4da' };
    for (const rg of map.regions) {
      if (rg.kind === 'city') continue;
      const gr = g.createRadialGradient(rg.x * k, rg.y * k, rg.r * 0.55 * k, rg.x * k, rg.y * k, rg.r * k);
      gr.addColorStop(0, RC[rg.kind] + 'ff'); gr.addColorStop(1, RC[rg.kind] + '00');
      g.fillStyle = gr; g.beginPath(); g.arc(rg.x * k, rg.y * k, rg.r * k, 0, 7); g.fill();
    }
    g.fillStyle = '#cfd4da'; g.beginPath(); g.arc(map.ring.x * k, map.ring.y * k, map.ring.r * k, 0, 7); g.fill();
    g.fillStyle = '#e6c86e';
    for (const f of map.fields) g.fillRect((f.x - f.w / 2) * k, (f.y - f.h / 2) * k, f.w * k, f.h * k);
    // Straßen
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const rd of map.roads) {
      if (!rd.dirt || (!big && rd.w < 70)) continue;
      g.strokeStyle = '#c9a46a'; g.lineWidth = Math.max(1 * q, rd.w * k);
      g.beginPath(); rd.pts.forEach((p, i) => (i ? g.lineTo(p.x * k, p.y * k) : g.moveTo(p.x * k, p.y * k))); g.stroke();
    }
    for (const [col, extra] of [['#5f6670', 1.6], ['#9aa1ab', 0]] as [string, number][]) {
      g.strokeStyle = col;
      for (const rd of map.roads.filter((r) => !r.dirt)) { g.lineWidth = Math.max(1.2 * q, rd.w * k) + extra * q; g.beginPath(); rd.pts.forEach((p, i) => (i ? g.lineTo(p.x * k, p.y * k) : g.moveTo(p.x * k, p.y * k))); g.stroke(); }
      g.lineWidth = Math.max(1.4 * q, map.ring.w * k) + extra * q; g.beginPath(); g.arc(map.ring.x * k, map.ring.y * k, map.ring.r * k, 0, 7); g.stroke();
    }
    const rv = map.river;
    const riverPath = () => { g.beginPath(); rv.pts.forEach((pt, i) => (i ? g.lineTo(pt.x * k, pt.y * k) : g.moveTo(pt.x * k, pt.y * k))); };
    if (big) {
      g.strokeStyle = '#d9c483'; g.lineWidth = rv.width * k + 5 * q; riverPath(); g.stroke();
      g.strokeStyle = '#2f93cf'; g.lineWidth = rv.width * k; riverPath(); g.stroke();
      g.strokeStyle = 'rgba(160,225,255,0.55)'; g.lineWidth = rv.width * k * 0.35; riverPath(); g.stroke();
    } else {
      g.strokeStyle = '#3aa6dc'; g.lineWidth = Math.max(1.5 * q, rv.width * k); riverPath(); g.stroke();
    }
    g.fillStyle = '#7fc8ee'; g.beginPath(); g.arc(map.town.x * k, map.town.y * k, Math.max(1.5 * q, 46 * k), 0, 7); g.fill();
    for (const p of game.map.ponds) {
      if (big) { g.fillStyle = '#d9c483'; g.beginPath(); g.arc(p.x * k, p.y * k, p.r * k + 2.5 * q, 0, 7); g.fill(); }
      g.fillStyle = p.ice ? '#d6eef9' : p.koi ? '#54c6e6' : big ? '#2f93cf' : '#3aa6dc'; g.beginPath(); g.arc(p.x * k, p.y * k, p.r * k, 0, 7); g.fill();
      if (p.koi && big) { g.fillStyle = '#2b8fd6'; g.beginPath(); g.arc(p.x * k, p.y * k, p.r * k * 0.62, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5 * q; g.beginPath(); g.arc(p.x * k, p.y * k, p.r * k - 0.8 * q, 0, 7); g.stroke(); }
      if (big) { g.fillStyle = 'rgba(160,225,255,0.4)'; g.beginPath(); g.arc(p.x * k - p.r * k * 0.25, p.y * k - p.r * k * 0.25, p.r * k * 0.45, 0, 7); g.fill(); }
    }
    for (const b of rv.bridges) {
      g.save();
      g.translate(b.x * k, b.y * k);
      g.rotate(b.angle);
      const L = (rv.width + 150) * k, st = b.style ?? 'wood', W = (st === 'road' ? 9 : st === 'rope' ? 5 : big ? 7 : 8) * q;
      if (big) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(-W / 2 + 1.5 * q, -L / 2 + 1.5 * q, W, L); }
      g.fillStyle = st === 'road' ? '#9aa1ab' : st === 'stone' ? '#c9c3b6' : '#b07c48'; g.fillRect(-W / 2, -L / 2, W, L);
      if (big && st === 'road') { g.fillStyle = '#e8ecef'; g.fillRect(-W / 2 - 1 * q, -L / 2, 1.2 * q, L); g.fillRect(W / 2 - 0.2 * q, -L / 2, 1.2 * q, L); }
      if (big && st !== 'road') {
        g.strokeStyle = '#7a5130'; g.lineWidth = 1 * q;
        for (let y = -L / 2 + 3 * q; y < L / 2; y += 3 * q) { g.beginPath(); g.moveTo(-W / 2, y); g.lineTo(W / 2, y); g.stroke(); }
      }
      g.restore();
    }
    for (const o of game.map.obstacles) {
      if (o.kind === 'rock') {
        if (o.hide && o.r < 100) continue;
        const r = Math.max(1.5 * q, o.r * k);
        if (o.hide) { g.fillStyle = '#c8673e'; g.beginPath(); g.arc(o.x * k, o.y * k, r, 0, 7); g.fill(); continue; }
        g.fillStyle = '#8e949c'; g.beginPath(); g.arc(o.x * k, o.y * k, r, 0, 7); g.fill();
        if (big) { g.fillStyle = '#b9bec5'; g.beginPath(); g.arc(o.x * k - r * 0.3, o.y * k - r * 0.3, r * 0.5, 0, 7); g.fill(); }
      } else if (big && o.kind === 'tree') {
        // Baumart wie im Spiel: Kirsche rosa, Tanne (im Schnee mit weißer Spitze), Kaktus, Palme, Laubbaum
        let reg = '', bd = Infinity;
        for (const rg of map.regions) { const d = Math.hypot(rg.x - o.x, rg.y - o.y) / rg.r; if (d < 0.95 && d < bd) { bd = d; reg = rg.kind; } }
        const hsh = Math.abs(Math.sin(o.x * 12.9898 + o.y * 78.233) * 43758.5453) % 1;
        const x = o.x * k, y = o.y * k, r = Math.max(2.2 * q, o.r * k * 2.6);
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.arc(x + r * 0.3, y + r * 0.3, r * 0.9, 0, 7); g.fill();
        if (reg === 'snow' || (reg === 'forest' && hsh < 0.55)) {
          const star = (rr: number, col: string) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, d = i % 2 ? rr * 0.5 : rr; i ? g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d) : g.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } g.closePath(); g.fill(); };
          star(r * 1.05, '#1f6a3a'); star(r * 0.62, '#2f7a46');
          if (reg === 'snow') { g.fillStyle = '#f4f8fc'; g.beginPath(); g.arc(x, y, r * 0.3, 0, 7); g.fill(); }
        } else if (reg === 'desert') {
          g.fillStyle = '#4f9a52'; g.fillRect(x - r * 0.18, y - r * 0.7, r * 0.36, r * 1.4); g.fillRect(x - r * 0.6, y - r * 0.2, r * 0.42, r * 0.22); g.fillRect(x + r * 0.2, y - r * 0.45, r * 0.42, r * 0.22);
        } else if (reg === 'beach') {
          g.strokeStyle = '#3f9a45'; g.lineWidth = r * 0.35; g.lineCap = 'round';
          for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + hsh; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); }
          g.fillStyle = '#8a5a36'; g.beginPath(); g.arc(x, y, r * 0.22, 0, 7); g.fill();
        } else {
          g.fillStyle = reg === 'grove' ? (hsh < 0.5 ? '#f4a3c4' : '#ffc2da') : '#2f7d33'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
          g.fillStyle = 'rgba(255,255,255,0.2)'; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.45, 0, 7); g.fill();
        }
      } else if (big && o.kind === 'bush') {
        const r = Math.max(2.2 * q, o.r * k * 1.1);
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.arc(o.x * k + r * 0.3, o.y * k + r * 0.3, r, 0, 7); g.fill();
        g.fillStyle = '#4f9f3c'; g.beginPath(); g.arc(o.x * k, o.y * k, r, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.arc(o.x * k - r * 0.3, o.y * k - r * 0.3, r * 0.45, 0, 7); g.fill();
      }
    }
    // Requisiten wie im Spiel (gezeichnet im Karten-Stil)
    const P = map.props, pk = (kk: string) => P.filter((o) => o.k === kk);
    const hx2 = (c: number) => '#' + c.toString(16).padStart(6, '0');
    const rr = (x: number, y: number, w: number, h: number, a: number, col: string, sh = true) => {
      g.save(); g.translate(x * k, y * k); g.rotate(a);
      if (sh && big) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-w * k / 2 + 1.5 * q, -h * k / 2 + 1.5 * q, w * k, h * k); }
      g.fillStyle = col; g.fillRect(-w * k / 2, -h * k / 2, w * k, h * k); g.restore();
    };
    const dot = (x: number, y: number, r: number, col: string, sh = true) => {
      if (sh && big) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.arc(x * k + 1.5 * q, y * k + 1.5 * q, r * k, 0, 7); g.fill(); }
      g.fillStyle = col; g.beginPath(); g.arc(x * k, y * k, r * k, 0, 7); g.fill();
    };
    if (big) {
      // Boden: Steinbruch, Zen-Garten, Café-Terrasse, Tempelsockel, Steinwege
      for (const o of pk('quarrypit')) for (const [f, c] of [[1, '#c7a27a'], [0.75, '#b48c64'], [0.5, '#a07a54'], [0.28, '#8c6a48']] as const) dot(o.x, o.y, (o.s ?? 400) * f, c, false);
      for (const o of pk('zen')) rr(o.x, o.y, 260, 180, o.a ?? 0, '#e7e2d6', false);
      for (const o of pk('cafedeck')) rr(o.x, o.y, 188, 200, o.a ?? 0, '#b07c48', false);
      for (const o of pk('templebase')) { const sz = (o.s ?? 420) + 208; rr(o.x, o.y, sz, sz, 0, '#7d838c', false); }
      for (const rd of map.roads) if (rd.stone) { g.strokeStyle = '#e8e2d4'; g.lineWidth = rd.w * k; g.lineCap = 'butt'; g.beginPath(); rd.pts.forEach((p2, i) => (i ? g.lineTo(p2.x * k, p2.y * k) : g.moveTo(p2.x * k, p2.y * k))); g.stroke(); }
      for (const o of pk('oil')) dot(o.x, o.y, 24 * (o.s ?? 1), 'rgba(40,40,48,0.45)', false);
    }
    // Dachfarben wie im Spiel (gleiche Paletten je Hausstil, gleiche Reihenfolge)
    const ROOFS: Record<string, number[]> = {
      normal: [0xe2583e, 0x3d82dc, 0x2fa597, 0xeba13a], shop: [0xe2583e, 0x3d82dc, 0x2fa597, 0xeba13a], hall: [0x3d5280],
      snow: [0xb8433a, 0x3d6fae, 0x5b6b7a], west: [0x8a5a36, 0x9c6a42], jp: [0x58606c, 0x6a5856], log: [0x3f6b45, 0x5b4636, 0x8a3e2e],
      barn: [0xb8322a], factory: [0x6b7a8a, 0x5b6b7a], beach: [0x3dc6c6, 0xff8a6e, 0xf2c94c], temple: [0x555c68], pagoda: [0xc23b2b],
    };
    const hexc = (c: number) => '#' + c.toString(16).padStart(6, '0');
    const dark = (c: number, f: number) => hexc((Math.round(((c >> 16) & 255) * f) << 16) | (Math.round(((c >> 8) & 255) * f) << 8) | Math.round((c & 255) * f));
    game.houses.forEach((h, i) => {
      const x = (h.x - h.s / 2) * k, y = (h.y - h.s / 2) * k, s = h.s * k, st = h.style ?? 'normal';
      const pal = ROOFS[st] ?? ROOFS.normal, rc = pal[i % pal.length];
      // Schneehäuser: weißes Dach mit farbigem Rand (wie im Spiel)
      const top = st === 'snow' ? '#f4f8fc' : hexc(rc), low = st === 'snow' ? '#dfe7ef' : dark(rc, 0.78), edge = st === 'snow' ? hexc(rc) : dark(rc, 0.55);
      if (big) {
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + 3 * q, y + 3 * q, s, s);
        g.fillStyle = top; g.fillRect(x, y, s, s);
        g.fillStyle = low; g.fillRect(x, y + s / 2, s, s / 2);
        g.strokeStyle = edge; g.lineWidth = 1.5 * q; g.strokeRect(x, y, s, s);
        g.strokeStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.moveTo(x + 1 * q, y + s / 2); g.lineTo(x + s - 1 * q, y + s / 2); g.stroke();
      } else {
        g.fillStyle = top;
        g.fillRect(x, y, s, s);
      }
    });
    if (big) {
      // hohe Requisiten und Wahrzeichen
      for (const o of pk('mesa')) { const r = 150 * (o.s ?? 1); g.save(); g.translate(o.x * k, o.y * k); g.rotate(o.a ?? 0); for (const [f, c] of [[1, '#c8673e'], [0.8, '#d9814f'], [0.55, '#e39a62']] as const) { g.fillStyle = c; g.beginPath(); for (let i = 0; i < 7; i++) { const an = i / 7 * Math.PI * 2; i ? g.lineTo(Math.cos(an) * r * f * k, Math.sin(an) * r * f * k) : g.moveTo(Math.cos(an) * r * f * k, Math.sin(an) * r * f * k); } g.closePath(); g.fill(); } g.restore(); }
      for (const o of pk('container')) rr(o.x, o.y, 156, 60, o.a ?? 0, hx2(o.c ?? 0xe2574c));
      for (const o of pk('crane')) { g.strokeStyle = '#f2b233'; g.lineWidth = 2.5 * q; g.strokeRect((o.x - 400) * k, (o.y - 270) * k, 800 * k, 540 * k); g.beginPath(); g.moveTo((o.x - 400) * k, o.y * k); g.lineTo((o.x + 400) * k, o.y * k); g.stroke(); }
      for (const o of [...pk('silo'), ...pk('silo_farm')]) dot(o.x, o.y, 48, o.k === 'silo_farm' ? '#e8ecef' : '#cfd5dc');
      for (const o of pk('chimney')) { dot(o.x, o.y, 30, '#b4593c'); dot(o.x, o.y, 18, '#2b2f38', false); }
      for (const o of pk('dome')) { dot(o.x, o.y, 80 * (o.s ?? 1), '#dfe8f2'); g.strokeStyle = '#8fa3b8'; g.lineWidth = 1.8 * q; g.beginPath(); g.arc(o.x * k, o.y * k, 80 * (o.s ?? 1) * k, 0, 7); g.stroke(); }
      for (const o of pk('tank')) dot(o.x, o.y, 42, '#8a5a2e');
      for (const o of pk('watertower')) { dot(o.x, o.y, 55, '#d9483b'); dot(o.x, o.y, 30, '#7fb6e8', false); }
      for (const o of pk('signaltower')) rr(o.x, o.y, 50, 50, 0, '#d9483b');
      for (const o of pk('rangertower')) rr(o.x, o.y, 84, 84, Math.PI / 4, '#2f7a55');
      for (const o of pk('windpump')) { dot(o.x, o.y, 22, '#8d95a3'); dot(o.x + 48, o.y + 12, 20, '#8a5a2e'); }
      for (const o of pk('windmill')) { dot(o.x, o.y, 52, '#ffffff'); g.strokeStyle = '#5e3d20'; g.lineWidth = 2 * q; for (const an of [0.4, 0.4 + Math.PI / 2]) { g.beginPath(); g.moveTo((o.x - Math.cos(an) * 110) * k, (o.y - Math.sin(an) * 110) * k); g.lineTo((o.x + Math.cos(an) * 110) * k, (o.y + Math.sin(an) * 110) * k); g.stroke(); } }
      for (const o of pk('pillar')) dot(o.x, o.y, 14, '#c8382a', false);
      for (const o of pk('torii')) rr(o.x, o.y, 228, 18, (o.a ?? 0) + Math.PI / 2, '#d23a2a');
      for (const o of pk('koibridge')) rr(o.x, o.y, ((o.s ?? 200) + 60) * 2, 52, 0.6, '#d23a2a');
      for (const o of pk('bamboo')) dot(o.x, o.y, 20, '#7cbf4a');
      for (const o of pk('stonelantern')) dot(o.x, o.y, 10, '#a9afb8', false);
      for (const o of pk('umbrella')) dot(o.x, o.y, 32, hx2(o.c ?? 0xe2574c));
      for (const o of pk('boat')) rr(o.x, o.y, 110, 40, o.a ?? 0, hx2(o.c ?? 0xffffff));
      for (const o of pk('fishhut')) rr(o.x, o.y, 108, 92, o.a ?? 0, '#3a6e8f');
      for (const o of pk('beachbar')) rr(o.x, o.y, 140, 110, o.a ?? 0, '#e0c070');
      for (const o of pk('tent')) rr(o.x, o.y, 80, 72, o.a ?? 0, hx2(o.c ?? 0xf2b233));
      for (const o of pk('car')) rr(o.x, o.y, 112, 52, o.a ?? 0, hx2(o.c ?? 0xe2574c));
      for (const o of pk('lowwall')) rr(o.x, o.y, 180, 34, o.a ?? 0, '#a9afb8');
      for (const o of pk('cliffrock')) dot(o.x, o.y, 75 * (o.s ?? 1), '#8d8578');
      for (const o of pk('waterfall')) { dot(o.x - Math.cos(o.a ?? 0) * 100, o.y - Math.sin(o.a ?? 0) * 100, 110, '#8a8378'); }
      for (const o of pk('excavator')) rr(o.x, o.y, 120, 60, o.a ?? 0, '#f2b233');
      for (const o of pk('fountain')) { dot(o.x, o.y, 72, '#a9afb8'); dot(o.x, o.y, 60, '#54c6e6', false); dot(o.x, o.y, 30, '#a9afb8', false); }
      for (const o of pk('campfire')) { dot(o.x, o.y, 22, '#7d838c'); dot(o.x, o.y, 12, '#ff8a2e', false); }
      for (const o of pk('snowman')) dot(o.x, o.y, 14, '#ffffff');
    }
    g.restore();
    // Leuchtturm liegt außerhalb der Hauptinsel (nach dem Zuschneiden zeichnen)
    if (big) for (const o of pk('lighthouse')) { dot(o.x, o.y, 60, '#ffffff'); dot(o.x, o.y, 40, '#d9483b', false); dot(o.x, o.y, 16, '#ffd27a', false); }
    if (big) {
      // Planquadrate A–J / 1–10
      const n = 10, step = N / n;
      g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1 * q;
      for (let i = 1; i < n; i++) {
        g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step, N); g.stroke();
        g.beginPath(); g.moveTo(0, i * step); g.lineTo(N, i * step); g.stroke();
      }
      g.font = `900 ${11 * q}px Nunito, system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 3 * q; g.strokeStyle = 'rgba(0,0,0,0.45)'; g.fillStyle = 'rgba(255,255,255,0.85)';
      for (let i = 0; i < n; i++) {
        const L = 'ABCDEFGHIJ'[i];
        g.strokeText(L, (i + 0.5) * step, 9 * q); g.fillText(L, (i + 0.5) * step, 9 * q);
        g.strokeText(String(i + 1), 9 * q, (i + 0.5) * step); g.fillText(String(i + 1), 9 * q, (i + 0.5) * step);
      }
    }
    // Ortsnamen (große Karte)
    if (big) {
      const placed: { x: number; y: number; w: number; h: number }[] = [];
      for (const p of map.pois) {
        if (!p.big) continue;
        const x = p.x * k;
        let y = p.y * k;
        g.font = `900 ${(p.big ? 8.5 : 6.5) * q}px Nunito, system-ui, sans-serif`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        const w = g.measureText(p.name).width + 8 * q, h = (p.big ? 12 : 10) * q;
        // nicht überlappen: bei Bedarf nach unten schieben
        for (let t = 0; t < 8 && placed.some((o) => Math.abs(o.x - x) < (o.w + w) / 2 + 2 * q && Math.abs(o.y - y) < (o.h + h) / 2 + 2 * q); t++) y += h + 2 * q;
        placed.push({ x, y, w, h });
        g.fillStyle = 'rgba(10,20,36,0.72)'; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, h / 2); g.fill();
        g.fillStyle = p.big ? '#ffd23f' : '#ffffff'; g.fillText(p.name, x, y + 0.5 * q);
      }
    }
    return c;
  }

  /** Standort-Nadel: Kopf mit weißem Punkt, Spitze zeigt auf (x, y) */
  private pin(g: CanvasRenderingContext2D, x: number, y: number, s: number, fill: string, bob: number) {
    const r = s * 0.62, cy = y - s * 1.55 + bob;
    const path = () => {
      g.beginPath();
      g.moveTo(x, y);
      g.bezierCurveTo(x - r * 0.35, y - s * 0.55, x - r, cy + r * 0.55, x - r, cy);
      g.arc(x, cy, r, Math.PI, 0);
      g.bezierCurveTo(x + r, cy + r * 0.55, x + r * 0.35, y - s * 0.55, x, y);
      g.closePath();
    };
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = s * 0.4; g.shadowOffsetY = s * 0.1;
    path(); g.fillStyle = '#fff'; g.fill();
    g.restore();
    g.save();
    g.lineJoin = 'round'; g.lineWidth = s * 0.28; g.strokeStyle = '#fff'; path(); g.stroke();
    const grd = g.createLinearGradient(0, cy - r, 0, y);
    grd.addColorStop(0, fill); grd.addColorStop(1, shade(fill));
    path(); g.fillStyle = grd; g.fill();
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(x, cy, r * 0.42, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  /** Spieler-Pfeil (Navigationspfeil) mit weißem Rand und Schatten */
  private arrow(g: CanvasRenderingContext2D, x: number, y: number, a: number, s: number, fill: string) {
    g.save();
    g.translate(x, y);
    g.rotate(a + Math.PI / 2);
    const path = () => {
      g.beginPath();
      g.moveTo(0, -s * 1.15);
      g.lineTo(s * 0.8, s * 0.8);
      g.lineTo(0, s * 0.38);
      g.lineTo(-s * 0.8, s * 0.8);
      g.closePath();
    };
    g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = s * 0.6; g.shadowOffsetY = s * 0.15;
    path(); g.fillStyle = '#ffffff'; g.fill();
    g.shadowColor = 'transparent';
    g.lineJoin = 'round'; g.lineWidth = s * 0.32; g.strokeStyle = '#ffffff'; path(); g.stroke();
    const grd = g.createLinearGradient(0, -s, 0, s);
    grd.addColorStop(0, fill); grd.addColorStop(1, shade(fill));
    path(); g.fillStyle = grd; g.fill();
    g.restore();
  }

  private drawMini(game: Game, cv: HTMLCanvasElement = this.mini, base = this.miniBase, N = 320) {
    const g = cv.getContext('2d')!;
    const k = N / WORLD, q = N / 320;
    const big = N > 400;
    const now = performance.now();
    if (base) g.drawImage(base, 0, 0);
    for (const o of game.obstacles) {
      // Truhen werden nicht angezeigt (weder Ort noch ob offen), nur gelandete Versorgungspakete
      if (!isContainer(o) || o.opened || o.kind !== 'airdrop') continue;
      const col = '#ff8a1e';
      const s = 5 * q * (big ? 0.8 : 1);
      if (big) {
        g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(o.x * k - s / 2 - 0.8 * q, o.y * k - s / 2 - 0.8 * q, s + 1.6 * q, s + 1.6 * q);
      }
      g.fillStyle = col;
      g.fillRect(o.x * k - s / 2, o.y * k - s / 2, s, s);
    }
    for (const d of game.airdrops) {
      if (d.obstacle) continue;
      g.strokeStyle = '#ff8a1e';
      g.lineWidth = 2 * q;
      g.beginPath(); g.arc(d.x * k, d.y * k, (7 + Math.sin(now / 150) * 2) * q, 0, 7); g.stroke();
    }
    const zc = game.zoneCur, zn = game.zoneNext;
    g.save();
    g.beginPath();
    g.rect(0, 0, N, N);
    g.arc(zc.x * k, zc.y * k, Math.max(0, zc.r * k), 0, Math.PI * 2, true);
    g.fillStyle = big ? 'rgba(70,40,190,0.38)' : 'rgba(40,72,200,0.35)';
    g.fill('evenodd');
    if (big) {
      // Sturm außerhalb der Zone: wandernde Schlieren und Wirbel, damit man die Bewegung sieht
      g.clip('evenodd');
      const off = ((now / 1000) * 18 * q) % (14 * q);
      g.strokeStyle = 'rgba(210,190,255,0.13)'; g.lineWidth = 3 * q;
      for (let i = -N; i < N + 14 * q; i += 14 * q) { g.beginPath(); g.moveTo(i + off, 0); g.lineTo(i + off + N, N); g.stroke(); }
      g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 2 * q;
      for (let i = 0; i < 9; i++) {
        const a = now / 2600 + i * 0.7, rr = zc.r * k + (18 + (i % 3) * 22) * q;
        g.beginPath(); g.arc(zc.x * k, zc.y * k, rr, a, a + 0.9); g.stroke();
      }
    }
    g.restore();
    if (big) { g.save(); g.shadowColor = '#b9a8ff'; g.shadowBlur = (8 + Math.sin(now / 250) * 4) * q; }
    g.strokeStyle = big ? '#b9a8ff' : '#7fb2ff'; g.lineWidth = (big ? 2.5 : 3) * q;
    g.beginPath(); g.arc(zc.x * k, zc.y * k, Math.max(0, zc.r * k), 0, 7); g.stroke();
    if (big) g.restore();
    if (game.zoneState !== 'done' && zn.r > 0) {
      g.strokeStyle = '#ffffff'; g.lineWidth = (big ? 1.6 : 2) * q;
      if (big) g.setLineDash([6 * q, 4 * q]);
      g.beginPath(); g.arc(zn.x * k, zn.y * k, zn.r * k, 0, 7); g.stroke();
      g.setLineDash([]);
    }
    const p = game.player;
    if (big && p.alive && p.phase !== 'plane') {
      // gestrichelte Linie zur nächsten Zone, wenn man draußen ist
      if (game.zoneState !== 'done' && zn.r > 0 && Math.hypot(p.x - zn.x, p.y - zn.y) > zn.r) {
        const a = Math.atan2(zn.y - p.y, zn.x - p.x);
        const ex = zn.x - Math.cos(a) * zn.r, ey = zn.y - Math.sin(a) * zn.r;
        g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.5 * q; g.setLineDash([3 * q, 3 * q]);
        g.beginPath(); g.moveTo(p.x * k, p.y * k); g.lineTo(ex * k, ey * k); g.stroke(); g.setLineDash([]);
      }
    }
    if (game.mode !== 'solo') {
      for (const m of game.teammates(p)) {
        if (!m.alive) continue;
        if (m.phase === 'plane') continue;
        const pos = m;
        if (big) {
          this.arrow(g, pos.x * k, pos.y * k, m.aim, 5.5 * q, '#5ab4ff');
        } else {
          g.fillStyle = '#4aa8ff'; g.strokeStyle = '#000'; g.lineWidth = 2 * q;
          g.beginPath(); g.arc(pos.x * k, pos.y * k, 5 * q, 0, 7); g.fill(); g.stroke();
        }
      }
    }
    if (p.alive && p.phase !== 'plane') {
      const pos = p;
      if (big) {
        const x = pos.x * k, y = pos.y * k;
        {
          // Sichtkegel
          const cone = g.createRadialGradient(x, y, 0, x, y, 34 * q);
          cone.addColorStop(0, 'rgba(255,230,120,0.55)'); cone.addColorStop(1, 'rgba(255,230,120,0)');
          g.fillStyle = cone;
          g.beginPath(); g.moveTo(x, y); g.arc(x, y, 34 * q, p.aim - 0.5, p.aim + 0.5); g.closePath(); g.fill();
        }
        // pulsierender Ring
        const t = (now % 1600) / 1600;
        g.strokeStyle = `rgba(255,210,63,${0.8 * (1 - t)})`; g.lineWidth = 2 * q;
        g.beginPath(); g.arc(x, y, (6 + t * 14) * q, 0, 7); g.stroke();
        this.arrow(g, x, y, p.aim, 7 * q, '#ffd23f');
      } else {
        g.fillStyle = '#ffd23f'; g.strokeStyle = '#000'; g.lineWidth = 2 * q;
        g.beginPath(); g.arc(pos.x * k, pos.y * k, 6 * q, 0, 7); g.fill(); g.stroke();
      }
    }
  }
}

/** Farbe etwas abdunkeln (für Verlauf im Pfeil) */
function shade(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * 0.72);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
