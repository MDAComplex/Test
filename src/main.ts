import './style.css';
import { Game } from './sim/game';
import { Renderer } from './render/renderer';
import { Hud } from './ui/hud';
import { generateMap } from './mapgen';
import { loadPlush } from './render/plush';
import { Admin } from './ui/admin';
import type { MapData } from './mapgen';
import { Online } from './net/online';
import { buildInit, applyInit, buildSnap, applySnap, packEvent, unpackEvent, relevantFor, packInput, applyInput, setHostName, NetInit } from './net/sync';
import type { GameEvent } from './sim/game';

const app = document.getElementById('app')!;
const renderer = new Renderer(app);
let game: Game | null = null;
let menuMap: MapData | null = null;

const hud = new Hud({
  play: () => startRound(),
  menu: () => showMenu(),
  settingsChanged: (s) => renderer.setQuality(s.quality),
});

// ---------- Online-Duo ----------
const online = new Online();
hud.online = online;
let netEvents: Record<string, unknown>[] = [];
let snapAt = 0, snapN = 0, inputAt = 0;
online.onStatus = (text, state) => {
  hud.renderOnline(text, state);
  if (state === 'ok') online.send({ t: 'hello', name: hud.netName, color: hud.playerColor, look: hud.playerLook });
  if (state === 'closed' || (state === 'error' && !online.connected)) {
    hud.netPeer = null;
    if (game?.remoteView) { showMenu(); hud.notice('Verbindung zum Gastgeber beendet'); }
    else if (game?.remote) { game.remote.f.isPlayer = false; game.remote = null; hud.notice('Dein Freund ist nicht mehr verbunden. Ein Bot übernimmt.'); }
  }
  hud.renderParty();
};
online.onData = (raw) => {
  const d = raw as { t: string } & Record<string, unknown>;
  switch (d.t) {
    case 'hello': hud.netPeer = { name: String(d.name).slice(0, 12), color: Number(d.color), look: d.look as never }; hud.renderParty(); break;
    case 'init': if (online.role === 'guest') startGuest(d as unknown as NetInit & { tod: number }); break;
    case 'snap': if (game?.remoteView) applySnap(game, d as never); break;
    case 'ev': if (game?.remoteView) netEvents.push(...(d.e as Record<string, unknown>[])); break;
    case 'in': if (game?.remote) applyInput(game, d as never); break;
    case 'end': if (game?.remoteView) { showMenu(); hud.notice('Der Gastgeber hat die Runde beendet'); } break;
    case 'leave': if (game?.remote) { game.remote.f.isPlayer = false; game.remote = null; hud.notice('Dein Freund hat die Runde verlassen. Ein Bot übernimmt.'); } break;
  }
};
hud.onOnlineChange = () => { if (!online.role) hud.netPeer = null; };

/** Gast: Runde des Gastgebers übernehmen (gleiche Karte, gleiche Nummern) */
function startGuest(init: NetInit & { tod: number }) {
  if (admin.flying) admin.stop();
  renderer.endFly();
  game = new Game(generateMap(init.seed), hud.playerColor, init.mode, hud.playerLook);
  applyInit(game, init);
  netEvents = [];
  renderer.build(game, init.tod);
  renderer.resetShadowArea();
  hud.startRound(game);
}

function showMenu() {
  if (online.role === 'host' && online.connected && game) online.send({ t: 'end' });
  if (online.role === 'guest' && online.connected && game?.remoteView && !game.over) online.send({ t: 'leave' });
  game = null;
  const g = new Game(generateMap(Math.floor(Math.random() * 1e9)));
  menuMap = g.map;
  renderer.build(g);
  hud.showMenu();
}

function startRound() {
  if (admin.flying) admin.stop();
  renderer.endFly();
  if (online.role === 'guest' && online.connected) { showMenu(); hud.notice('Der Gastgeber startet die nächste Runde'); return; }
  const seed = Math.floor(Math.random() * 1e9), tod = Math.floor(Math.random() * 3);
  const friend = online.role === 'host' && online.connected ? hud.netPeer : null;
  game = new Game(generateMap(seed), hud.playerColor, friend ? 'duo' : hud.settings.mode, hud.playerLook, friend ? [] : hud.party, friend ?? undefined);
  if (friend && game.remote) { setHostName(hud.netName); online.send({ ...buildInit(game, seed), tod }); snapAt = 0; snapN = 0; }
  // Tageszeit zufällig: Mittag, Abendrot oder Morgen
  renderer.build(game, tod);
  fps.samples = [];
  renderer.resetShadowArea();
  hud.startRound(game);
}

// Admin-Freiflug: nutzt die schon aufgebaute Lobby-Welt (feste Karte), keine Ladezeit
const admin = new Admin(() => menuMap, () => renderer.renderer.domElement, () => hud.hideMenu(), () => { renderer.endFly(); hud.showMenu(); });

window.addEventListener('resize', () => renderer.resize());

let last = performance.now();
// automatische Grafik: bei dauerhaft niedriger Bildrate Schatten und Auflösung reduzieren
const fps = { samples: [] as number[], lowered: false };
function autoQuality(dt: number) {
  if (fps.lowered || hud.settings.quality !== 'auto' || !game || game.player.phase === 'plane') return;
  fps.samples.push(dt);
  if (fps.samples.length < 180) return;
  const avg = fps.samples.reduce((a, b) => a + b, 0) / fps.samples.length;
  fps.samples = [];
  if (avg > 1000 / 38) {
    fps.lowered = true;
    renderer.setQuality('low');
    hud.notice('Grafik automatisch reduziert, damit es flüssiger läuft');
  }
}
function frame(now: number) {
  const dt = now - last;
  last = now;
  if (game) {
    // Siegesbildschirm: Spiel bleibt stehen, im Hintergrund sieht man die angehaltene Szene
    const stop = hud.paused || hud.blocked() || hud.frozen;
    if (!stop) {
      hud.applyInput(game, renderer);
      if (game.remoteView && online.connected && now - inputAt > 33) {
        // Gast: Eingaben an den Gastgeber (ca. 30-mal pro Sekunde), einmalige Tasten danach zurücksetzen
        inputAt = now;
        online.send(packInput(game));
        game.input.jump = game.input.heal = game.input.reload = game.input.pickup = false;
      }
      game.update(dt);
      autoQuality(dt);
    }
    if (game.remote && online.connected) {
      // Gastgeber: Ereignisse sofort, Zustand ca. 15-mal pro Sekunde
      const me = game.remote.f;
      const evs = game.events.filter((e) => relevantFor(e, me)).map(packEvent);
      if (evs.length) online.send({ t: 'ev', e: evs });
      if (now - snapAt > 66) { snapAt = now; online.send(buildSnap(game, snapN++ % 15 === 0)); }
    }
    if (game.remoteView && netEvents.length) {
      for (const w of netEvents) {
        const e = unpackEvent(game, w);
        if (!e) continue;
        game.events.push(e);
        // eigener Spieler raus, Team kämpft weiter: zuschauen wie beim Gastgeber
        if (e.type === 'kill' && e.me && !game.over && game.teammates(game.player).some((m) => m.alive)) { game.spectate = game.teammates(game.player).find((m) => m.alive) ?? null; game.events.push({ type: 'playerOut' } as GameEvent); }
      }
      netEvents = [];
    }
    const events = game.events;
    game.events = [];
    renderer.fpp.on = hud.fppOn();
    renderer.fpp.yaw = hud.fppYaw;
    renderer.fpp.pitch = hud.fppPitch;
    renderer.handle(events, game);
    renderer.render(game, stop ? 0 : dt);
    hud.handle(events, game, renderer);
    hud.update(game, renderer);
  } else if (admin.flying) {
    const c = admin.update(dt);
    renderer.renderFly(dt, c.pos, c.yaw, c.pitch);
  } else {
    renderer.renderMenu(dt);
  }
  requestAnimationFrame(frame);
}

showMenu();
requestAnimationFrame(frame);
// Plüsch-Figuren im Hintergrund laden, danach Vorschau und Profilbild aktualisieren
loadPlush().then(() => hud.refreshLook());

// Für Tests/Debugging im Browser erreichbar
(window as unknown as { __zr: object }).__zr = { game: () => game, renderer, admin, menuMap: () => menuMap };
