import { it, expect } from 'vitest';
import { Game } from '../sim/game';
import { generateMap } from '../mapgen';
import { buildInit, applyInit, buildSnap, applySnap, packEvent, unpackEvent, relevantFor, packInput, applyInput } from './sync';

it('Online-Duo: Gast übernimmt die Runde des Gastgebers und steuert seine Figur', () => {
  const seed = 4242;
  const look = { char: 'woman' as const, chute: 'round' as const, outfit: 'none' as const };
  const host = new Game(generateMap(seed), 0xffd23f, 'duo', undefined, [], { name: 'Freund', color: 0x3d8cf0, look });
  const init = JSON.parse(JSON.stringify(buildInit(host, seed)));
  const guest = new Game(generateMap(seed), 0xff0000, 'duo');
  applyInit(guest, init);
  // gleiche Nummern für Kämpfer, Loot und Kisten
  expect(guest.player.id).toBe(host.remote!.f.id);
  expect(guest.fighters.map((f) => f.id)).toEqual(host.fighters.map((f) => f.id));
  expect(guest.loot.slice(0, 50).map((l) => l.id + l.kind)).toEqual(host.loot.slice(0, 50).map((l) => l.id + l.kind));
  expect(guest.player.team).toBe(host.player.team);
  const pump = () => {
    const evs = host.events.filter((e) => relevantFor(e, host.remote!.f)).map((e) => JSON.parse(JSON.stringify(packEvent(e))));
    host.events = [];
    for (const w of evs) { const e = unpackEvent(guest, w); if (e) guest.events.push(e); }
    guest.events = [];
    applySnap(guest, JSON.parse(JSON.stringify(buildSnap(host, true))));
    for (let i = 0; i < 4; i++) guest.update(16);
  };
  // bis zur Landung
  for (let t = 0; t < 40000; t += 50) { host.update(50); if (t % 200 === 0) pump(); }
  pump();
  const hf = host.remote!.f;
  expect(hf.phase).toBe('ground');
  expect(guest.player.phase).toBe('ground');
  // Gast läuft nach rechts: beim Gastgeber bewegt sich seine Figur
  const x0 = hf.x;
  guest.input.mx = 1; guest.input.my = 0;
  for (let t = 0; t < 1500; t += 50) { applyInput(host, JSON.parse(JSON.stringify(packInput(guest)))); host.update(50); pump(); }
  expect(hf.x).toBeGreaterThan(x0 + 60);
  expect(Math.abs(guest.player.x - hf.x)).toBeLessThan(40);
  // Zone und Zeit stimmen überein
  expect(guest.zoneCur.r).toBeCloseTo(host.zoneCur.r, -1);
  expect(Math.abs(guest.time - host.time)).toBeLessThan(200);
});
