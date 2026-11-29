import { describe, it, expect } from 'vitest';
import { Game } from './game';
import { generateMap } from '../mapgen';
import { buildInit, applyInit, buildSnap, applySnap, packEvent, unpackEvent, relevantFor, packInput, applyInput } from '../net/sync';

/** Zufallsspieler: läuft, zielt, schießt, lädt nach, hebt auf, wählt Landepunkte */
function randomInput(g: Game, rnd: () => number) {
  const i = g.input;
  if (rnd() < 0.05) { const a = rnd() * Math.PI * 2; i.mx = Math.cos(a); i.my = Math.sin(a); }
  if (rnd() < 0.02) { i.mx = 0; i.my = 0; }
  i.aim = rnd() < 0.5 ? rnd() * Math.PI * 2 : null;
  i.firing = rnd() < 0.3;
  i.reload = rnd() < 0.01; i.pickup = rnd() < 0.05; i.autoWeapon = true;
  if (g.player.phase === 'plane' && rnd() < 0.02) g.chooseDrop(1000 + rnd() * 7600, 1000 + rnd() * 7600);
}
const finite = (g: Game) => g.fighters.every((f) => Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.z) && Number.isFinite(f.aim) && Number.isFinite(f.hp));

describe('Belastungstest', () => {
  for (const mode of ['solo', 'duo', 'squad'] as const) {
    it(`${mode}: ganze Runde mit Zufallsspieler ohne Fehler`, () => {
      let s = mode.length * 7919;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const g = new Game(generateMap(11 + mode.length), undefined, mode);
      let t = 0;
      for (; t < 900000 && !g.over; t += 33) {
        randomInput(g, rnd);
        g.update(33);
        g.events = [];
        if (t % 3300 === 0) expect(finite(g)).toBe(true);
      }
      expect(finite(g)).toBe(true);
    });
  }
  it('Online: ganze Runde Gastgeber + Gast ohne Fehler', () => {
    let s = 99;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const look = { char: 'man' as const, chute: 'wing' as const, outfit: 'none' as const };
    const host = new Game(generateMap(77), undefined, 'duo', undefined, [], { name: 'Freund', color: 0x3d8cf0, look });
    const guest = new Game(generateMap(77), undefined, 'duo');
    applyInit(guest, JSON.parse(JSON.stringify(buildInit(host, 77))));
    let t = 0;
    for (; t < 900000 && !host.over; t += 33) {
      randomInput(host, rnd);
      randomInput(guest, rnd);
      if (t % 66 === 0) applyInput(host, JSON.parse(JSON.stringify(packInput(guest))));
      guest.input.jump = guest.input.reload = guest.input.pickup = false;
      host.update(33);
      const evs = host.events.filter((e) => host.remote && relevantFor(e, host.remote.f)).map((e) => JSON.parse(JSON.stringify(packEvent(e))));
      host.events = [];
      for (const w of evs) unpackEvent(guest, w);
      if (t % 66 === 0 && host.remote) applySnap(guest, JSON.parse(JSON.stringify(buildSnap(host, t % 990 === 0))));
      guest.update(33);
      guest.events = [];
    }
    expect(finite(host)).toBe(true);
    expect(finite(guest)).toBe(true);
    // Gast sieht dieselben Lebenden
    expect(guest.fighters.filter((f) => f.alive).length).toBe(host.fighters.filter((f) => f.alive).length);
  });
});
