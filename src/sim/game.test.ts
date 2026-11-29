import { describe, it, expect } from 'vitest';
import { Game, segRect, Fighter } from './game';
import { generateMap } from '../mapgen';
import { WEAPONS, weaponOf } from '../weapons';

/** Runde ohne Flugzeugphase: Spieler steht am Boden, alle Bots sind weg */
function groundGame(seed = 1234) {
  const g = new Game(generateMap(seed));
  g.time = 30000;
  for (const f of g.fighters) {
    f.phase = 'ground';
    f.z = 0;
    if (!f.isPlayer) { f.alive = false; f.x = 10; f.y = 10; }
  }
  const p = g.player;
  // Startpunkt mit freiem Weg nach rechts (nicht am Fluss oder an Wänden)
  let spot = g.findFreeNear(2000, 2000);
  // Startpunkt mit freiem Weg nach rechts (große Insel: mitten im Land suchen)
  outer: for (let x0 = 2600; x0 < 6500; x0 += 311) for (let y = 2500; y < 7000; y += 97) {
    let ok = true;
    for (let dx = 0; dx <= 500; dx += 30) if (!g.isFree(x0 + dx, y, 45)) { ok = false; break; }
    if (ok) { spot = { x: x0, y }; break outer; }
  }
  p.x = spot.x;
  p.y = spot.y;
  return { g, p };
}
const step = (g: Game, ms: number) => { for (let t = 0; t < ms; t += 16) g.update(16); };

describe('segRect', () => {
  it('erkennt Treffer und Fehlschüsse', () => {
    const r = { x: 10, y: 10, w: 10, h: 10 };
    expect(segRect(0, 15, 30, 15, r)).toBeCloseTo(1 / 3, 3);
    expect(segRect(0, 0, 30, 0, r)).toBeNull();
  });
});

describe('Kartengenerator', () => {
  it('legt am Anfang kein Loot übereinander', () => {
    for (const seed of [1, 2, 3]) {
      const m = generateMap(seed);
      for (let i = 0; i < m.loot.length; i++)
        for (let j = i + 1; j < m.loot.length; j++)
          expect(Math.hypot(m.loot[i].x - m.loot[j].x, m.loot[i].y - m.loot[j].y)).toBeGreaterThanOrEqual(80);
    }
  });
  it('stellt Loot-Kisten nur in Häuser', () => {
    const g = new Game(generateMap(7));
    const chests = g.obstacles.filter((o) => o.kind === 'chest');
    expect(chests.length).toBeGreaterThan(0);
    for (const c of chests) expect(g.houseAt(c.x, c.y)).toBeGreaterThanOrEqual(0);
    expect(g.obstacles.some((o) => o.kind === 'crate')).toBe(false);
  });
});

describe('Heilung', () => {
  it('wird bei vollen Leben nicht aufgehoben', () => {
    const { g, p } = groundGame();
    const l = g.spawnLoot(p.x, p.y, 'medkit');
    expect(g.tryPickup(p, l, false)).toBe(false);
  });
  it('heilt nach kurzer Nutzungszeit', () => {
    const { g, p } = groundGame();
    p.hp = 50;
    const l = g.spawnLoot(p.x + 500, p.y, 'medkit');
    expect(g.tryPickup(p, l, false)).toBe(true);
    expect(p.hp).toBe(50);
    step(g, 600);
    expect(p.hp).toBe(80);
  });
});

describe('Waffen', () => {
  it('Minigun dreht erst hoch, bevor sie schießt', () => {
    const { g, p } = groundGame();
    p.weapon = WEAPONS.minigun;
    p.mag = WEAPONS.minigun.mag;
    g.input.aim = 0;
    g.input.firing = true;
    step(g, 300);
    expect(p.mag).toBe(WEAPONS.minigun.mag);
    step(g, 400);
    expect(p.mag).toBeLessThan(WEAPONS.minigun.mag);
  });
  it('nur eine Waffe: beim Aufheben fällt die alte auf den Boden', () => {
    const { g, p } = groundGame();
    expect(p.weapon.id).toBe('fists');
    g.tryPickup(p, g.spawnLoot(p.x, p.y, 'w:rifle:3'), true);
    expect(p.weapon.id).toBe('rifle');
    g.tryPickup(p, g.spawnLoot(p.x, p.y, 'w:smg:2'), true);
    expect(p.weapon.id).toBe('smg');
    expect(g.loot.some((l) => !l.taken && l.kind === 'w:rifle:3')).toBe(true);
  });

  it('Munition: fünf Sorten, Waffe gibt Startmenge, Maximum und Rest bleibt liegen', () => {
    const { g, p } = groundGame();
    g.tryPickup(p, g.spawnLoot(p.x, p.y, 'w:sniper:3'), true);
    expect(p.mag).toBe(4);
    expect(p.bag.heavy).toBe(4);
    expect(p.ammo).toBe(4);
    // fremde Sorte zählt nicht für das Gewehr
    g.tryPickup(p, g.spawnLoot(p.x, p.y, 'a:light'), false);
    expect(p.bag.light).toBe(30);
    expect(p.ammo).toBe(4);
    // großer Stapel: nur bis zum Maximum, der Rest bleibt liegen
    const big = g.spawnLoot(p.x, p.y, 'a:heavy'); big.amount = 20;
    g.tryPickup(p, big, false);
    expect(p.bag.heavy).toBe(16);
    expect(big.taken).toBe(false);
    expect(big.amount).toBe(8);
    expect(g.tryPickup(p, big, false)).toBe(false);
  });

  it('Munition: Besiegte lassen alle Sorten fallen, Truhen haben passende Munition', () => {
    const { g, p } = groundGame();
    const bot = g.fighters.find((f) => !f.isPlayer)!;
    bot.x = p.x + 200; bot.y = p.y; bot.phase = 'ground';
    bot.bag.light = 50; bot.bag.shells = 7;
    (g as any).kill(bot, p, 'Test');
    const drops = g.loot.filter((l) => !l.taken && l.kind.startsWith('a:') && Math.hypot(l.x - bot.x, l.y - bot.y) < 80);
    expect(drops.map((l) => [l.kind, l.amount]).sort()).toEqual([['a:light', 50], ['a:shells', 7]]);
  });
});

describe('Loot-Kisten', () => {
  it('Inhalt bleibt im Haus', () => {
    const { g } = groundGame(99);
    for (const c of g.obstacles.filter((o) => o.kind === 'chest')) {
      const before = g.loot.length;
      (g as unknown as { openCrate: (o: unknown) => void }).openCrate(c);
      const h = g.houses[g.houseAt(c.x, c.y)];
      for (const l of g.loot.slice(before)) {
        expect(Math.abs(l.x - h.x)).toBeLessThanOrEqual(h.s / 2);
        expect(Math.abs(l.y - h.y)).toBeLessThanOrEqual(h.s / 2);
      }
    }
  });
});

describe('Fäuste', () => {
  it('Schlag trifft nur Gegner direkt davor', () => {
    const { g, p } = groundGame();
    const e = g.fighters[1];
    e.alive = true; e.phase = 'ground'; e.armor = 0; e.hp = 100;
    e.x = p.x + 40; e.y = p.y;
    p.aim = 0;
    g.input.aim = 0;
    g.input.firing = true;
    g.update(16);
    expect(e.hp).toBeLessThan(100);
    const hp = e.hp;
    e.x = p.x + 200;
    for (let t = 0; t < 600; t += 16) g.update(16);
    expect(e.hp).toBe(hp);
  });
});

describe('Blickrichtung', () => {
  it('schaut in Laufrichtung, nur beim Schießen zum Ziel', () => {
    const { g, p } = groundGame();
    g.input.mx = 1; g.input.my = 0;      // nach rechts laufen
    g.input.aim = -Math.PI / 2;          // Maus zeigt nach oben
    g.input.firing = false;
    for (let t = 0; t < 600; t += 16) g.update(16);
    expect(Math.abs(Math.atan2(Math.sin(p.aim), Math.cos(p.aim)))).toBeLessThan(0.1);
    expect(p.vx).toBeGreaterThan(50);
    g.input.firing = true;               // schießen: zur Maus drehen, weiter nach rechts laufen
    g.update(16);
    expect(p.aim).toBeCloseTo(-Math.PI / 2, 2);
    expect(p.vx).toBeGreaterThan(50);
  });
});

describe('Bewegung', () => {
  it('beschleunigt weich statt sofort', () => {
    const { g, p } = groundGame();
    g.input.mx = 1;
    step(g, 32);
    const early = Math.hypot(p.vx, p.vy);
    step(g, 800);
    const later = Math.hypot(p.vx, p.vy);
    expect(early).toBeLessThan(later * 0.5);
    expect(later).toBeGreaterThan(100);
  });
  it('Zielen macht langsamer', () => {
    const { g, p } = groundGame();
    const normal = g.speedOf(p);
    p.aiming = true;
    expect(g.speedOf(p)).toBeCloseTo(normal * 0.7, 3);
  });
});

void Fighter;

describe('Team-Modi', () => {
  const teamGame = (mode: 'duo' | 'squad') => {
    const g = new Game(generateMap(42), 0xffd23f, mode);
    g.time = 30000;
    for (const f of g.fighters) { f.phase = 'ground'; f.z = 0; f.x = 3800; f.y = 3800; }
    // Platz mit viel Freiraum suchen (nicht an Wasser oder Wänden)
    let spot = g.findFreeNear(2000, 2000);
    outer: for (let y = 400; y < 3600; y += 83) for (let x = 400; x < 3600; x += 83) {
      if (g.isFree(x, y, 90)) { spot = { x, y }; break outer; }
    }
    g.player.x = spot.x; g.player.y = spot.y;
    return g;
  };
  it('bildet die richtige Anzahl Teams', () => {
    expect(teamGame('duo').teamCount()).toBe(50);
    expect(teamGame('squad').teamCount()).toBe(25);
    const sq = teamGame('squad');
    expect(sq.teammates(sq.player).length).toBe(3);
  });
  it('kein Eigenbeschuss und Niederschlagen statt sofortigem Tod', () => {
    const g = teamGame('duo');
    const mate = g.teammates(g.player)[0];
    mate.x = g.player.x + 35; mate.y = g.player.y;
    const enemy = g.fighters.find((f) => f.team !== g.player.team)!;
    // Spieler wird von Gegner auf 0 gebracht, Teamkamerad steht noch
    g.damage(g.player, 500, enemy, true, 'Test');
    expect(g.player.alive).toBe(true);
    expect(g.player.downed).toBe(true);
    // Teamkamerad steht daneben: nach 3,5 s wiederbelebt
    for (let t = 0; t < 3700; t += 16) g.update(16);
    expect(g.player.downed).toBe(false);
    expect(g.player.hp).toBe(30);
  });
  it('Team ist raus, wenn alle niedergeschlagen sind', () => {
    const g = teamGame('duo');
    const mate = g.teammates(g.player)[0];
    const enemy = g.fighters.find((f) => f.team !== g.player.team)!;
    g.damage(mate, 500, enemy, true, 'Test');
    expect(mate.downed).toBe(true);
    g.damage(g.player, 500, enemy, true, 'Test');
    expect(g.player.alive).toBe(false);
    expect(mate.alive).toBe(false);
    expect(g.over).toBe(true);
  });
});

describe('Fallschirm', () => {
  it('landet nie in einem Haus', () => {
    const g = new Game(generateMap(5));
    const p = g.player;
    const h = g.houses[0];
    g.time = 25000;
    p.phase = 'fall';
    p.z = 150;
    p.x = h.x;
    p.y = h.y;
    for (let t = 0; t < 4000 && (p.phase as string) !== 'ground'; t += 16) g.update(16);
    expect(p.phase).toBe('ground');
    expect(g.houseAt(p.x, p.y)).toBe(-1);
  });
});

describe('Loot-Kisten (Platzierung)', () => {
  it('kein Gegenstand landet in der Kiste', () => {
    for (const seed of [11, 12, 13]) {
      const g = new Game(generateMap(seed));
      for (const c of g.obstacles.filter((o) => o.kind === 'chest')) {
        const before = g.loot.length;
        (g as unknown as { openCrate: (o: unknown) => void }).openCrate(c);
        for (const l of g.loot.slice(before)) {
          const inside = Math.abs(l.x - c.x) < c.w / 2 + 10 && Math.abs(l.y - c.y) < c.h / 2 + 10;
          expect(inside).toBe(false);
        }
      }
    }
  });
});

describe('Brücken', () => {
  it('man kann über jede Brücke laufen', () => {
    for (const seed of [21, 22, 23]) {
      const g = new Game(generateMap(seed));
      const p = g.player;
      for (const f of g.fighters) { f.phase = 'ground'; f.z = 0; if (!f.isPlayer) { f.alive = false; f.x = 10; f.y = 10; } }
      g.time = 30000;
      for (const b of g.map.river.bridges) {
        const n = b.angle + Math.PI / 2, off = g.map.river.width / 2 + 120;
        // nur Brücken prüfen, die nicht am Kartenrand liegen
        const sx = b.x + Math.cos(n) * off, sy = b.y + Math.sin(n) * off;
        if (sx < 150 || sy < 150 || sx > 3850 || sy > 3850) continue;
        p.x = sx; p.y = sy; p.vx = p.vy = 0;
        g.input.mx = -Math.cos(n); g.input.my = -Math.sin(n);
        for (let t = 0; t < 3500; t += 16) g.update(16);
        // auf der anderen Seite angekommen?
        const dx = p.x - b.x, dy = p.y - b.y;
        expect(dx * Math.cos(n) + dy * Math.sin(n)).toBeLessThan(-g.map.river.width / 2);
      }
      g.input.mx = 0; g.input.my = 0;
    }
  });
});

describe('Fluss', () => {
  it('niemand läuft durchs Wasser (außer über Brücken)', () => {
    const g = new Game(generateMap(31));
    const p = g.player;
    for (const f of g.fighters) { f.phase = 'ground'; f.z = 0; if (!f.isPlayer) { f.alive = false; f.x = 10; f.y = 10; } }
    g.time = 30000;
    const rv = g.map.river;
    // Startpunkt neben dem Fluss, weit weg von Brücken, dann quer zum Fluss laufen
    const pts = rv.water.filter((w, i) => i > 20 && i < rv.water.length - 40 && rv.bridges.every((b) => Math.hypot(b.x - w.x, b.y - w.y) > 600) && g.isFree(w.x + 160, w.y, 30) && g.isFree(w.x - 160, w.y, 30));
    const w = pts[Math.floor(pts.length / 2)];
    const i = rv.water.indexOf(w), nb = rv.water[i + 1];
    const ang = Math.atan2(nb.y - w.y, nb.x - w.x) + Math.PI / 2;
    p.x = w.x + Math.cos(ang) * 160; p.y = w.y + Math.sin(ang) * 160; p.vx = p.vy = 0;
    g.input.mx = -Math.cos(ang); g.input.my = -Math.sin(ang);
    for (let t = 0; t < 3000; t += 16) g.update(16);
    const minD = Math.min(...rv.water.map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
    expect(minD).toBeGreaterThan(rv.width / 2);
  });
});

describe('Brücke', () => {
  it('Geländer hält einen auf der Brücke', () => {
    for (const seed of [31, 7, 99]) {
      const g = new Game(generateMap(seed));
      const p = g.player;
      for (const f of g.fighters) { f.phase = 'ground'; f.z = 0; if (!f.isPlayer) { f.alive = false; f.x = 10; f.y = 10; } }
      g.time = 30000;
      const b = g.map.river.bridges[0];
      p.x = b.x; p.y = b.y; p.vx = p.vy = 0;
      // seitlich gegen das Geländer laufen (in Flussrichtung)
      g.input.mx = Math.cos(b.angle); g.input.my = Math.sin(b.angle);
      for (let t = 0; t < 2500; t += 16) g.update(16);
      const along = (p.x - b.x) * Math.cos(b.angle) + (p.y - b.y) * Math.sin(b.angle);
      expect(Math.abs(along)).toBeLessThan(60);
    }
  });
});

describe('Absprung', () => {
  it('landet am gewählten Punkt, Freifall vor dem Schirm', () => {
    const g = new Game(generateMap(5));
    g.update(16);
    // Landepunkt neben dem Stadtplatz (sicher an Land)
    const tx = g.map.town.x + 700, ty = g.map.town.y + 200;
    g.chooseDrop(tx, ty);
    let sawChute = false, sawJump = false;
    for (let t = 0; t < 40000 && g.player.phase !== 'ground'; t += 16) {
      g.update(16);
      for (const e of g.events) { if (e.type === 'chute' && e.f.isPlayer) sawChute = true; if (e.type === 'jump' && e.f.isPlayer) sawJump = true; }
      g.events = [];
    }
    expect(sawJump && sawChute).toBe(true);
    expect(g.player.phase).toBe('ground');
    expect(Math.hypot(g.player.x - tx, g.player.y - ty)).toBeLessThan(250);
  });
});

describe('Wiederbeleben im Team', () => {
  it('nur einer belebt, die anderen sichern mit Abstand', () => {
    const g = new Game(generateMap(12), undefined, 'squad');
    for (const f of g.fighters) { f.phase = 'ground'; f.z = 0; }
    g.time = 30000;
    const team = g.fighters.filter((f) => f.team === 1);
    for (const f of g.fighters) if (f.team !== 1) { f.alive = false; f.x = 10; f.y = 10; }
    const [down, ...rest] = team;
    // freier Platz (Dorfplatz neben dem Brunnen, nie in einem Haus)
    const c = { x: g.map.town.x + 120, y: g.map.town.y };
    down.x = c.x; down.y = c.y; down.downed = true; down.downHp = 100;
    rest.forEach((m, i) => { m.x = c.x + 300 + i * 30; m.y = c.y + 200; m.hp = 100; });
    // 4 s: Sicherungsposten sind angekommen, das Wiederbeleben (3,5 s) läuft noch
    for (let t = 0; t < 4000; t += 16) g.update(16);
    const near = rest.filter((m) => Math.hypot(m.x - down.x, m.y - down.y) < 70);
    expect(near.length).toBe(1);
  });
});

describe('Countdown', () => {
  for (const mode of ['solo', 'duo', 'squad'] as const) {
    it(`${mode}: 15 Sekunden, dann springen alle gleichzeitig`, () => {
      const g = new Game(generateMap(3), undefined, mode);
      expect(g.dropLeft()).toBe(15);
      for (let t = 0; t < 14900; t += 50) g.update(50);
      expect(g.fighters.every((f) => f.phase === 'plane')).toBe(true);
      expect(Math.ceil(g.dropLeft())).toBe(1);
      for (let t = 0; t < 200; t += 50) g.update(50);
      expect(g.fighters.every((f) => f.phase === 'fall')).toBe(true);
    });
  }
});

describe('Wasser neben Brücken', () => {
  it('vom Ufer neben der Brücke kommt man nicht ins Wasser', () => {
    for (const seed of [31, 7, 99, 5]) {
      const g = new Game(generateMap(seed));
      const p = g.player;
      for (const f of g.fighters) { f.phase = 'ground'; f.z = 0; if (!f.isPlayer) { f.alive = false; f.x = 10; f.y = 10; } }
      g.time = 30000;
      const rv = g.map.river;
      for (const b of rv.bridges) for (const side of [-1, 1]) for (const off of [75, 100, 130]) {
        // am Ufer neben der Brücke starten und quer in den Fluss laufen
        const ca = Math.cos(b.angle), sa = Math.sin(b.angle);
        const across = (rv.width / 2 + 40) * side;
        p.x = b.x + ca * off - sa * across; p.y = b.y + sa * off + ca * across; p.vx = p.vy = 0;
        g.input.mx = sa * side; g.input.my = -ca * side;
        for (let t = 0; t < 1500; t += 16) g.update(16);
        const minD = Math.min(...rv.pts.slice(0, -1).map((a, i) => {
          const c = rv.pts[i + 1], vx = c.x - a.x, vy = c.y - a.y, l2 = vx * vx + vy * vy;
          const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2));
          return Math.hypot(p.x - a.x - vx * t, p.y - a.y - vy * t);
        }));
        if (!g.onBridge(p.x, p.y)) expect(minD).toBeGreaterThanOrEqual(rv.width / 2);
      }
    }
  });
});

describe('Raketenwerfer', () => {
  it('eigene Explosion trifft einen selbst', () => {
    const g = new Game(generateMap(8));
    const p = g.player;
    for (const f of g.fighters) { f.phase = 'ground'; f.z = 0; if (!f.isPlayer) { f.alive = false; f.x = 10; f.y = 10; } }
    g.time = 30000;
    const o = g.obstacles.find((q) => q.kind === 'wall' && q.w > 120)!;
    p.x = o.x; p.y = o.rect.y - 22; p.vx = p.vy = 0; p.armor = 0; p.hp = 100;
    p.weapon = weaponOf('rocket', 4); p.mag = 1; p.ammo = 0;
    g.input.aim = Math.PI / 2; g.input.firing = true;
    for (let t = 0; t < 600; t += 16) g.update(16);
    expect(p.hp).toBeLessThan(60);
  });

  it('Mitspieler lassen dir eine bessere Waffe liegen und spielen nach deinem Tod als Team weiter', () => {
    const g = new Game(generateMap(1234), undefined, 'squad');
    g.time = 30000;
    for (const f of g.fighters) { f.phase = 'ground'; f.z = 0; if (f.team !== g.player.team) { f.alive = false; f.x = 10; f.y = 10; } }
    const p = g.player;
    const s = g.findFreeNear(4800, 4800);
    p.x = s.x; p.y = s.y;
    const mates = g.teammates(p);
    const m = mates[0];
    m.x = p.x + 60; m.y = p.y; m.weapon = p.weapon;
    const l = g.spawnLoot(p.x + 40, p.y, 'w:rifle:3');
    for (let t = 0; t < 3000; t += 16) { g.update(16); m.x = p.x + 60; m.y = p.y; }
    expect(l.taken).toBe(false);
    // Spieler tot: ein Mitspieler führt das Team
    p.alive = false;
    expect((g as any).teamLead(mates[1])).toBe(mates[0]);
  });

  it('Bots sehen wie du: auch hinter sich, aber nicht außerhalb des Bildschirms', () => {
    const { g, p } = groundGame();
    const bot = g.fighters.find((f) => !f.isPlayer)!;
    bot.alive = true; bot.phase = 'ground'; bot.weapon = weaponOf('rifle', 3); bot.mag = 25;
    bot.style = 'aggro'; bot.persona = 'normal';
    bot.x = p.x + 150; bot.y = p.y; bot.aim = 0; // schaut vom Spieler weg
    const ft = (g as any).findTarget.bind(g);
    expect(ft(bot, g.time)).toBe(p);
    expect(g.sees(bot, { x: bot.x + 600, y: bot.y }, g.time)).toBe(false);
    expect(g.sees(bot, { x: bot.x, y: bot.y - 300 }, g.time)).toBe(true);
    expect(g.sees(bot, { x: bot.x, y: bot.y + 300 }, g.time)).toBe(true);
    expect(g.sees(bot, { x: bot.x, y: bot.y + 400 }, g.time)).toBe(false);
  });

  it('Bots schießen schon aus mittlerer Entfernung (nicht erst ganz nah)', () => {
    const { g, p } = groundGame();
    const bot = g.fighters.find((f) => !f.isPlayer)!;
    bot.alive = true; bot.phase = 'ground'; bot.weapon = weaponOf('rifle', 3); bot.mag = 25; bot.bag.medium = 100;
    bot.style = 'normal'; bot.persona = 'normal'; bot.skill = 1; bot.engageBase = bot.engageNow = 1; bot.engageUntil = 1e12;
    bot.x = p.x + 330; bot.y = p.y; bot.lastX = bot.x; bot.lastY = bot.y;
    const startD = Math.hypot(bot.x - p.x, bot.y - p.y);
    let firstShotD = -1;
    for (let t = 0; t < 4000 && firstShotD < 0; t += 16) {
      g.update(16);
      if (bot.lastShot > 0) firstShotD = Math.hypot(bot.x - p.x, bot.y - p.y);
    }
    expect(firstShotD).toBeGreaterThan(startD - 120);
  });
});
