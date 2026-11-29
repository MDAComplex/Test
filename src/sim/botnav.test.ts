import { it, expect } from 'vitest';
import { Game } from './game';
import { generateMap } from '../mapgen';

/** Bots laufen von draußen in Häuser und quer über den Fluss, ohne an Wänden hängen zu bleiben */
it('Bots finden Wege um Wände herum in Häuser und über Brücken', () => {
  const g = new Game(generateMap(7));
  g.time = 30000;
  const bots = g.fighters.filter((f) => !f.isPlayer);
  g.player.alive = false; g.player.x = 10; g.player.y = 10;
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const goals: { x: number; y: number }[] = [];
  const used = bots.slice(0, 50);
  used.forEach((f, i) => {
    // Ziel: Mitte eines Hauses; Start: auf der Rückseite (ohne Tür) bzw. jeder Zweite weit weg
    const h = g.houses[Math.floor(rnd() * g.houses.length)];
    const a = rnd() * Math.PI * 2, r = i % 2 ? h.s / 2 + 120 : 900 + rnd() * 500;
    const s = g.findFreeNear(h.x + Math.cos(a) * r, h.y + Math.sin(a) * r);
    f.phase = 'ground'; f.z = 0; f.x = f.lastX = s.x; f.y = f.lastY = s.y; f.weapon = f.weapon; f.persona = 'normal';
    const d = h.doors[0];
    const gx = d.x - d.nx * 80 + d.ny * 30, gy = d.y - d.ny * 80 + d.nx * 30;
    f.campX = gx; f.campY = gy; f.campUntil = 1e12;
    goals.push({ x: gx, y: gy });
  });
  for (const f of bots.slice(50)) { f.alive = false; f.x = 10; f.y = 10; }
  g.zoneCur.r = 20000; g.zoneNext = { ...g.zoneCur }; g.phaseStart = 1e12; (g as any).nextAirdrop = 1e12;
  for (const f of g.fighters) f.team = 99;
  const t0 = performance.now();
  for (let t = 0; t < 40000; t += 16) {
    for (const f of used) f.hp = 100;
    g.update(16);
  }
  const ms = performance.now() - t0;
  const reached = used.filter((f, i) => Math.hypot(f.x - goals[i].x, f.y - goals[i].y) < 70).length;
  console.log(`erreicht: ${reached}/${used.length}, Rechenzeit ${Math.round(ms)} ms für 40 s`);
  expect(reached / used.length).toBeGreaterThan(0.92);
});
