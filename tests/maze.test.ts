// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { Pellet, Tile } from '../src/core/types';
import { distances, generateMaze, isOpen, parseMaze, validateMaze, wrapX, type MazeDef } from '../src/sim/maze';
import { TOUR_MAZES } from '../src/sim/mazes';
import { TOUR, cozyStage, endlessStage } from '../src/sim/stages';

/** The first maze with some signs changed. */
const changed = (...edits: [x: number, y: number, sign: string][]): string[] => {
  const rows = TOUR_MAZES[0]!.rows.map((r) => [...r]);
  for (const [x, y, sign] of edits) rows[y]![x] = sign;
  return validateMaze(parseMaze({ id: 'x', name: 'x', rows: rows.map((r) => r.join('')) }));
};

describe('tour mazes', () => {
  it.each(TOUR_MAZES.map((d) => [d.name, d] as [string, MazeDef]))('%s is good', (_, def) => {
    expect(validateMaze(parseMaze(def))).toEqual([]);
  });

  it('has twelve different ones with short names', () => {
    expect(TOUR_MAZES).toHaveLength(12);
    expect(new Set(TOUR_MAZES.map((d) => d.rows.join())).size).toBe(12);
    for (const d of TOUR_MAZES) expect(d.name.length).toBeLessThanOrEqual(20);
  });
});

describe('parseMaze', () => {
  const m = parseMaze(TOUR_MAZES[0]!);

  it('reads every sign', () => {
    expect([m.w, m.h]).toEqual([19, 17]);
    expect(m.starts).toEqual([{ x: 8, y: 15 }, { x: 10, y: 15 }]);
    expect(m.treatSpot).toEqual({ x: 9, y: 9 });
    expect(m.nookExit).toEqual({ x: 9, y: 5 });
    expect(m.nook.map((c) => c.x)).toEqual([7, 8, 9, 10, 11]);
    expect(m.tunnels).toEqual([7]);
    expect(m.tiles[6 * 19 + 9]).toBe(Tile.Door);
    expect(m.pellets[3 * 19 + 1]).toBe(Pellet.Cake);
    expect(m.pellets[1 * 19 + 1]).toBe(Pellet.Sugar);
    expect(m.pellets[15 * 19 + 8]).toBe(Pellet.None);
  });

  it('refuses what it cannot read', () => {
    expect(() => parseMaze({ id: 'x', name: 'x', rows: ['###', '##'] })).toThrow(/row 1/);
    expect(() => parseMaze({ id: 'x', name: 'x', rows: ['#?#'] })).toThrow(/unknown sign/);
  });

  it('wraps tunnels and nothing else', () => {
    expect(isOpen(m, -1, 7)).toBe(true);
    expect(isOpen(m, 19, 7)).toBe(true);
    expect(isOpen(m, -1, 5)).toBe(false);
    expect(isOpen(m, 9, 6)).toBe(false);
    expect(isOpen(m, 9, 7)).toBe(false);
    expect(isOpen(m, 1, -1)).toBe(false);
    expect(isOpen(m, 1, 17)).toBe(false);
    expect(wrapX(m, -1)).toBe(18);
    expect(wrapX(m, 19)).toBe(0);
    expect(wrapX(m, 18.5)).toBe(-0.5);
    expect(wrapX(m, 4.25)).toBe(4.25);
  });

  it('measures steps through the tunnel', () => {
    expect(distances(m, [{ x: 0, y: 7 }])[7 * 19 + 18]).toBe(1);
  });
});

describe('validateMaze finds', () => {
  const both = (x: number, y: number, sign: string): [number, number, string][] => [[x, y, sign], [18 - x, y, sign]];
  it('a wrong size', () => {
    expect(validateMaze(parseMaze({ id: 'x', name: 'x', rows: ['####', '####'] })).join()).toMatch(/19 cells wide.*17 to 21 rows/);
  });
  it('a missing mirror image', () => expect(changed([1, 1, '#']).join()).toMatch(/not mirrored/));
  it('an open border', () => expect(changed(...both(3, 0, '.')).join()).toMatch(/border is not closed/));
  it('a dead end', () => expect(changed(...both(2, 1, '#')).join()).toMatch(/dead end/));
  it('an open square', () => expect(changed(...both(2, 2, '.')).join()).toMatch(/2 x 2/));
  it('a cell nobody can reach', () => expect(changed(...both(2, 1, '#'), ...both(1, 2, '#')).join()).toMatch(/cannot be reached/));
  it('a loop with a single way in', () => expect(changed(...both(3, 4, '#')).join()).toMatch(/only way into/));
  it('missing starts', () => expect(changed([8, 15, '.']).join()).toMatch(/two starts/));
  it('missing cakes', () => expect(changed([1, 3, '.']).join()).toMatch(/four party cakes/));
  it('a missing treat spot', () => expect(changed([9, 9, '.']).join()).toMatch(/treat spot/));
  it('too few friend spots', () => expect(changed(...both(1, 1, '.'), ...both(1, 11, '.')).join()).toMatch(/friend spots/));
  it('a nook without a door', () => expect(changed([9, 6, '#']).join()).toMatch(/nook/));
  it('an open nook', () => expect(changed(...both(6, 7, '.')).join()).toMatch(/open to chibis/));
  it('a nook gloomies cannot leave', () => expect(changed(...both(8, 7, '#')).join()).toMatch(/cannot leave/));
});

describe('generateMaze', () => {
  it('always returns a good maze, quickly, and the same one for the same seed', () => {
    const seen = new Set<string>();
    const start = performance.now();
    for (let seed = 0; seed < 400; seed++) {
      const m = generateMaze(seed);
      const bad = validateMaze(m);
      if (bad.length > 0) throw new Error(`seed ${seed}: ${bad.join(', ')}`);
      seen.add(m.tiles.join(''));
    }
    expect((performance.now() - start) / 400).toBeLessThan(20);
    expect(seen.size).toBeGreaterThan(390);
    expect(generateMaze(77)).toEqual(generateMaze(77));
    for (const odd of [-5, 1.5, 2 ** 40, 0xffffffff]) expect(validateMaze(generateMaze(odd))).toEqual([]);
  });
});

describe('stages', () => {
  it('has three worlds of four, getting harder', () => {
    expect(TOUR.map((s) => s.id)).toEqual(['1-1', '1-2', '1-3', '1-4', '2-1', '2-2', '2-3', '2-4', '3-1', '3-2', '3-3', '3-4']);
    expect(TOUR.map((s) => s.theme)).toEqual([...Array(4).fill('pastel_bakery'), ...Array(4).fill('neon_arcade'), ...Array(4).fill('tea_garden')]);
    const pace = TOUR.map((s) => s.tuning.gloomySpeed / s.tuning.playerSpeed);
    pace.forEach((p, i) => { if (i > 0) expect(p).toBeGreaterThan(pace[i - 1]!); });
    expect(pace[0]).toBeCloseTo(0.7);
    expect(pace[11]).toBeCloseTo(0.95);
    expect(TOUR[0]!.tuning).toMatchObject({ gloomies: 2, cakeTime: 8 });
    expect(TOUR[11]!.tuning).toMatchObject({ gloomies: 4, cakeTime: 4.2 });
  });

  it('endless changes the world every two mazes and gets harder without end', () => {
    const stages = Array.from({ length: 40 }, (_, n) => endlessStage(n, 5));
    for (const s of stages) expect(validateMaze(s.maze)).toEqual([]);
    expect(stages.slice(0, 7).map((s) => s.world)).toEqual([0, 0, 1, 1, 2, 2, 0]);
    stages.forEach((s, n) => {
      if (n === 0) return;
      expect(s.tuning.gloomySpeed).toBeGreaterThan(stages[n - 1]!.tuning.gloomySpeed);
      expect(s.tuning.cakeTime).toBeLessThan(stages[n - 1]!.tuning.cakeTime);
    });
    expect(stages[39]!.tuning.cakeTime).toBeGreaterThan(2);
    expect(stages[39]!.tuning.gloomySpeed).toBeLessThan(stages[39]!.tuning.playerSpeed * 1.05);
    expect(endlessStage(3, 9)).toEqual(endlessStage(3, 9));
  });

  it('cozy has friends and no gloomies', () => {
    const s = cozyStage('tea_garden', 3);
    expect(s.tuning).toMatchObject({ gloomies: 0, friends: 7 });
    expect(validateMaze(s.maze)).toEqual([]);
  });
});
