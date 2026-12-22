// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { ROSTER } from '../src/core/roster';
import { CHAR_IDS, Pellet, SIM_DT, SIM_HZ, type CharId, type Dir, type GloomyState, type PlayerInput } from '../src/core/types';
import { distances, isOpen } from '../src/sim/maze';
import { lagLeft } from '../src/sim/sim';
import { TOUR } from '../src/sim/stages';
import { DOWN, LEFT, NONE, PRESS, RIGHT, Stage, UP, check, go, inside } from './sim-helpers';

const SPEED = TOUR[0]!.tuning.playerSpeed;
const quiet = { gloomies: 0, friends: 0 };
/** All abilities are tried right after a full meter. */
const charged = (char: CharId, o: ConstructorParameters<typeof Stage>[0] = {}): Stage => {
  const t = new Stage({ chars: [char], ...o }).noFriends();
  t.s.players[0]!.sugar = 1;
  return t;
};

describe('phases', () => {
  it('starts with 2.2 s of ready, then go', () => {
    const t = new Stage({}, false);
    expect(t.of('ready')).toHaveLength(1);
    expect(t.s.phaseLeft).toBeCloseTo(2.2);
    t.run(2.2 - SIM_DT);
    expect(t.s.phase).toBe('ready');
    expect(t.s.players[0]!.status).toBe('ready');
    t.step();
    expect(t.s.phase).toBe('play');
    expect(t.s.players[0]!.status).toBe('run');
    expect(t.of('go')).toHaveLength(1);
    expect(t.s.time).toBe(0);
  });

  it('waits for the first key, and remembers one pressed during ready', () => {
    const t = new Stage({ tuning: quiet }).run(1);
    expect(t.s.players[0]).toMatchObject({ x: 8, y: 15, moving: false, speed: 0 });
    const u = new Stage({ tuning: quiet }, false).step(go(RIGHT)).run(2.5);
    expect(u.s.players[0]!.x).toBeGreaterThan(9);
  });

  it('clears the stage when the last sweet is gone and counts the bonus', () => {
    const t = new Stage({ tuning: { gloomies: 0 } }).noFriends();
    t.friend(0, 8, 15).step().run(0.8);
    expect(t.s.players[0]!.party).toHaveLength(1);
    t.eatAllBut(0);
    const before = t.s.score;
    t.step();
    expect(t.s.phase).toBe('clear');
    expect(t.s.phaseLeft).toBeCloseTo(2.4);
    expect(t.s.score - before).toBe(500 + 3000);
    expect(t.of('clear')[0]!.result).toMatchObject({ score: t.s.score, hearts: 3, heartsLost: 0, partySize: 1, hugs: 1, stars: [true, false, true] });
    t.run(3);
    expect(t.s.phase).toBe('clear');
    expect(t.s.phaseLeft).toBe(0);
    expect(t.of('clear')).toHaveLength(1);
  });

  it('gives all three stars for everybody in line and no heart lost', () => {
    const t = new Stage({ tuning: { gloomies: 0, friends: 2 } }).noFriends();
    t.friend(0, 8, 15).friend(1, 8, 15).run(2);
    t.eatAllBut(0).step();
    expect(t.of('clear')[0]!.result.stars).toEqual([true, true, true]);
  });

  it('is over when the last heart is lost', () => {
    const t = new Stage({ hearts: 1 }).noFriends();
    t.gloomy(0, 8, 15);
    t.step();
    expect(t.s.phase).toBe('bump');
    expect(t.of('over')).toHaveLength(0);
    t.run(1.4);
    expect(t.s.phase).toBe('over');
    expect(t.s.hearts).toBe(0);
    expect(t.of('over')[0]!.result).toMatchObject({ hearts: 0, heartsLost: 1, stars: [false, false, false] });
    t.run(5, go(LEFT));
    expect(t.s.phase).toBe('over');
    expect(t.of('over')).toHaveLength(1);
  });
});

describe('moving', () => {
  it('walks at the speed of the stage and stops at walls without a jitter', () => {
    const t = new Stage({ tuning: quiet }).step(go(LEFT));
    const x = t.s.players[0]!.x;
    t.run(1);
    expect(x - t.s.players[0]!.x).toBeCloseTo(SPEED);
    expect(t.s.players[0]).toMatchObject({ moving: true, speed: SPEED });
    t.run(2);
    for (let k = 0; k < 30; k++) {
      t.step(go(LEFT));
      expect(t.s.players[0]).toMatchObject({ x: 1, px: 1, y: 15, moving: false, speed: 0 });
    }
  });

  it('remembers an early turn until the next opening', () => {
    const t = new Stage({ tuning: quiet }).step(go(LEFT)).step(go(UP));
    expect(t.s.players[0]!.dir).toBe(LEFT);
    t.run(1.2);
    const p = t.s.players[0]!;
    expect(p.dir).toBe(UP);
    expect(p.x).toBe(5);
    expect(p.y).toBeLessThan(14.5);
  });

  it('takes an early turn although the old direction is still held down', () => {
    const held = (dir: Dir): PlayerInput => ({ dir, ability: false, held: true });
    for (const early of [0.2, 0.6, 1, 1.5]) {
      const t = new Stage({ tuning: quiet }).step(go(LEFT));
      t.put(5 + early, 15).step(go(UP));
      const p = t.s.players[0]!;
      t.run(early / SPEED + 0.05, held(LEFT));
      expect(p).toMatchObject({ dir: UP, x: 5 });
      // still held in the next opening, it counts again
      t.until(() => p.y < 13.3, 2, held(LEFT)).run(0.2, held(LEFT));
      expect(p.dir).toBe(LEFT);
    }
  });

  it('starts with a key held since before "Go!", and keeps the turn tapped after it', () => {
    const held = (dir: Dir): PlayerInput => ({ dir, ability: false, held: true });
    for (let stage = 0; stage < TOUR.length; stage++) {
      const t = new Stage({ stage, tuning: quiet }, false).step(go(LEFT)).step(go(UP));
      t.until(() => t.s.phase === 'play', 5, held(LEFT));
      const p = t.s.players[0]!;
      const x = p.x;
      t.run(0.3, held(LEFT));
      expect(p.x).toBeLessThan(x - 0.5);
      t.until(() => p.dir === UP, 3, held(LEFT));
    }
  });

  it('goes on with the held key after a look into a side corridor', () => {
    const held = (dir: Dir): PlayerInput => ({ dir, ability: false, held: true });
    const t = new Stage({ tuning: quiet }).step(go(LEFT));
    const p = t.s.players[0]!;
    t.put(5.4, 1).step(go(DOWN)).until(() => p.dir === DOWN && p.y > 1.9, 2, held(LEFT));
    t.step(go(UP)).run(0.25, held(UP)).run(0.8, held(LEFT));
    expect(p).toMatchObject({ dir: LEFT, y: 1 });
    expect(p.x).toBeLessThan(4);
  });

  it('replaces a remembered turn, also with the direction she already has', () => {
    const t = new Stage({ tuning: quiet }).step(go(LEFT)).step(go(UP)).step(go(LEFT)).run(1.4);
    expect(t.s.players[0]).toMatchObject({ dir: LEFT, y: 15 });
    expect(t.s.players[0]!.x).toBeLessThan(4);
  });

  it('cuts corners by 0.35 cells before and after the middle, not more', () => {
    const turn = (x: number): number => {
      const t = new Stage({ tuning: quiet }).step(go(LEFT));
      t.put(x, 15).step(go(UP));
      return t.s.players[0]!.dir;
    };
    expect(turn(5.34)).toBe(UP);
    expect(turn(4.66)).toBe(UP);
    expect(turn(5.36)).toBe(LEFT);
    expect(turn(4.64)).toBe(LEFT);
    const t = new Stage({ tuning: quiet }).step(go(LEFT));
    t.put(5.3, 15).step(go(UP));
    const p = t.s.players[0]!;
    expect(p.x).toBeLessThan(5.3);
    expect(p.y).toBeLessThan(15);
    t.run(0.1);
    expect(p.x).toBe(5);
  });

  it('turns round at once', () => {
    const t = new Stage({ tuning: quiet }).step(go(LEFT)).run(0.3);
    const p = t.s.players[0]!;
    const x = p.x;
    t.step(go(RIGHT));
    expect(p.dir).toBe(RIGHT);
    expect(p.x).toBeGreaterThan(x);
  });

  it('goes through the tunnel without a streak', () => {
    const t = new Stage({ tuning: quiet }).put(2, 7).step(go(LEFT));
    const p = t.s.players[0]!;
    t.until(() => {
      expect(Math.abs(p.x - p.px)).toBeLessThan(0.2);
      return p.x > 10;
    });
    expect(t.of('warp')).toHaveLength(1);
    const { x, toX } = t.of('warp')[0]!;
    expect(x - toX).toBeCloseTo(-19);
    t.run(0.5);
    expect(p).toMatchObject({ dir: LEFT, y: 7 });
    t.step(go(RIGHT)).until(() => p.x < 10);
    expect(t.of('warp')).toHaveLength(2);
  });

  it('stays out of the nook', () => {
    const t = new Stage({ tuning: quiet }).put(9, 5).step(go(DOWN)).run(1, go(DOWN));
    expect(t.s.players[0]).toMatchObject({ x: 9, y: 5 });
  });
});

describe('sweets', () => {
  it('scores pellets, macarons and cakes', () => {
    const t = new Stage({ tuning: quiet }).put(5, 1).step(go(LEFT)).run(0.1);
    expect(t.of('bite').map((e) => [e.pellet, e.points])).toEqual([[Pellet.Sugar, 10]]);
    expect(t.s.pelletsLeft).toBe(t.s.pelletsTotal - 1);
    t.put(3, 15).run(0.1);
    expect(t.of('bite').at(-1)).toMatchObject({ pellet: Pellet.Macaron, points: 50, x: 3, y: 15 });
    t.put(1, 13).step(go(UP)).step();
    expect(t.of('bite').at(-1)).toMatchObject({ pellet: Pellet.Cake, points: 100 });
    expect(t.of('cake')).toHaveLength(1);
  });

  it('multiplies by one plus the friends in line', () => {
    const t = new Stage({ tuning: { gloomies: 0, friends: 2 } }).noFriends();
    t.friend(0, 8, 15).friend(1, 8, 15).run(2);
    expect(t.of('hugFriend').map((e) => [e.points, e.partySize])).toEqual([[250, 1], [500, 2]]);
    t.put(5, 1).step(go(LEFT)).run(0.1);
    expect(t.of('bite')[0]!.points).toBe(30);
  });

  it('builds a combo from bites less than 1.6 s apart and rewards every fiftieth', () => {
    const t = new Stage({ tuning: quiet }).put(5, 1).step(go(LEFT)).run(0.5);
    expect(t.s.combo).toBe(3);
    t.s.combo = 49;
    t.run(0.3);
    expect(t.of('comboMilestone')).toEqual([{ type: 'comboMilestone', player: 0, combo: 50, points: 500 }]);
    expect(t.s.bestCombo).toBeGreaterThanOrEqual(50);
    t.s.pellets.fill(0);
    t.s.pellets[13 * 19 + 1] = 1;
    t.s.pelletsLeft = 1;
    t.run(1.5);
    expect(t.s.combo).toBeGreaterThan(0);
    t.run(0.2);
    expect(t.s.combo).toBe(0);
  });

  it('fills the meter: 1 for a pellet, 5 for a macaron, 15 for a treat, of 55', () => {
    const t = new Stage({ tuning: quiet });
    const p = t.s.players[0]!;
    t.put(5, 1).step(go(LEFT));
    expect(p.sugar).toBeCloseTo(1 / 55);
    t.put(3, 15).step();
    expect(p.sugar).toBeCloseTo(6 / 55);
    t.s.treats.push({ id: 999, kind: 'cupcake', x: 9, y: 9, left: 5 });
    t.put(9, 9).step();
    expect(p.sugar).toBeCloseTo(t.of('bite').reduce((n, e) => n + (e.pellet === Pellet.Macaron ? 5 : 1), 15) / 55);
    p.sugar = 54 / 55;
    t.put(9, 1).step();
    expect(p.sugar).toBe(1);
    expect(t.of('abilityReady')).toHaveLength(1);
  });

  it('serves a treat after 35 % and 70 %, the second one the favourite', () => {
    const t = new Stage({ tuning: quiet, chars: ['kimi'] });
    t.eatAllBut(Math.ceil(t.s.pelletsTotal * 0.65) + 1).onto(Pellet.Sugar).step();
    expect(t.of('treatSpawn')).toHaveLength(0);
    t.onto(Pellet.Sugar).step();
    expect(t.of('treatSpawn')).toHaveLength(1);
    expect(t.s.treats[0]).toMatchObject({ x: 9, y: 9 });
    t.put(9, 9).step();
    const first = t.of('treat')[0]!;
    expect(first.points).toBe(first.favourite ? 1000 : 500);
    t.eatAllBut(Math.ceil(t.s.pelletsTotal * 0.3)).onto(Pellet.Sugar).step();
    expect(t.of('treatSpawn')[1]!.treat).toBe(ROSTER.kimi.favourite);
    t.put(9, 9).step();
    expect(t.of('treat')[1]).toMatchObject({ favourite: true, points: 1000 });
  });

  it('takes a treat away after 10 s, but not from under her nose', () => {
    const t = new Stage({ tuning: quiet });
    t.s.treats.push({ id: 999, kind: 'cupcake', x: 9, y: 9, left: SIM_DT / 2 });
    t.put(9, 9).step();
    expect(t.of('treat')).toHaveLength(1);
    expect(t.of('treatGone')).toHaveLength(0);
    t.s.treats.push({ id: 1000, kind: 'cupcake', x: 9, y: 9, left: 10 });
    t.put(1, 1).run(10.1);
    expect(t.of('treatGone')).toHaveLength(1);
    expect(t.s.treats).toHaveLength(0);
  });

  it('gives a heart at every 20 000 points, up to five', () => {
    const t = new Stage({ tuning: quiet, score: 19990 }).put(5, 1).step(go(LEFT));
    expect(t.s.hearts).toBe(4);
    expect(t.of('heartGained')).toEqual([{ type: 'heartGained', hearts: 4 }]);
    t.s.score = 39990;
    t.run(0.3);
    expect(t.s.hearts).toBe(5);
    t.s.score = 59990;
    t.run(0.3);
    expect(t.s.hearts).toBe(5);
    expect(t.of('heartGained')).toHaveLength(2);
    // the score carried over into an endless maze has already been paid
    expect(new Stage({ tuning: quiet, score: 60010 }).put(5, 1).step(go(LEFT)).s.hearts).toBe(3);
  });
});

describe('music drop', () => {
  it('lands 5 to 12 steps away, one at a time, not within 20 s of the last', () => {
    for (let seed = 0; seed < 30; seed++) {
      const t = new Stage({ tuning: quiet, seed });
      t.sim.musicDrop();
      t.step();
      const { treat, x, y } = t.of('treatSpawn')[0]!;
      expect(treat).toBe('giant_cake');
      expect(isOpen(t.s.cfg.maze, x, y)).toBe(true);
      const d = distances(t.s.cfg.maze, [{ x: 8, y: 15 }])[y * 19 + x]!;
      expect(d).toBeGreaterThanOrEqual(5);
      expect(d).toBeLessThanOrEqual(12);
      t.sim.musicDrop();
      expect(t.s.treats).toHaveLength(1);
    }
    const t = new Stage({ tuning: quiet });
    t.sim.musicDrop();
    t.run(12.1);
    expect(t.of('treatGone')).toHaveLength(1);
    t.sim.musicDrop();
    expect(t.s.treats).toHaveLength(0);
    t.run(8);
    t.sim.musicDrop();
    expect(t.s.treats).toHaveLength(1);
    const { x, y } = t.s.treats[0]!;
    t.put(x, y).step();
    expect(t.of('treat')[0]).toMatchObject({ treat: 'giant_cake', points: 1000 });
  });

  it('is ignored before go', () => {
    const t = new Stage({}, false);
    t.sim.musicDrop();
    expect(t.s.treats).toHaveLength(0);
  });
});

describe('friends', () => {
  it('are everybody but the players, each once, and wander', () => {
    const t = new Stage({ tuning: { gloomies: 0, friends: 7 }, chars: ['mini', 'inky'] });
    expect(t.s.friends.map((f) => f.char).sort()).toEqual(CHAR_IDS.filter((c) => c !== 'mini' && c !== 'inky').sort());
    const from = t.s.friends.map((f) => [f.x, f.y]);
    t.run(3);
    expect(t.s.friends.filter((f, i) => f.x !== from[i]![0] || f.y !== from[i]![1]).length).toBe(6);
  });

  it('get a hug that stops the world for 0.7 s and join the line', () => {
    const t = new Stage({ tuning: { friends: 1 } }).noFriends().friend(0, 8.6, 15);
    const g = t.gloomy(0, 1, 5);
    t.s.cakeLeft = t.s.cakeTotal = 3;
    t.step(go(LEFT));
    const { char } = t.s.friends[0]!;
    expect(t.s.phase).toBe('hug');
    expect(t.s.phaseLeft).toBeCloseTo(0.7);
    expect(t.s.hug).toMatchObject({ player: 0, with: { type: 'friend', char }, y: 15 });
    expect(t.s.friends[0]).toMatchObject({ status: 'follow', owner: 0, slot: 0 });
    expect(t.s.players[0]!.party).toEqual([char]);
    const before = [t.s.time, t.s.cakeLeft, g.x, t.s.players[0]!.x];
    t.run(0.7 - SIM_DT);
    expect([t.s.time, t.s.cakeLeft, g.x, t.s.players[0]!.x]).toEqual(before);
    expect(t.s.players[0]!.px).toBe(t.s.players[0]!.x);
    t.step();
    expect(t.s.phase).toBe('play');
    expect(t.s.hug).toBeNull();
  });

  it('follow her exact path, 0.85 apart, round corners and back, and through the tunnel', () => {
    const t = new Stage({ tuning: { gloomies: 0, friends: 3 } }).noFriends();
    t.friend(0, 8, 15).friend(1, 8, 15).friend(2, 8, 15).run(3);
    const p = t.s.players[0]!;
    const path: [number, number][] = [];
    // to the top left, back to the tunnel, and out on the other side
    for (const [dir, x, y] of [[LEFT, 5, 15], [UP, 5, 13], [LEFT, 3, 13], [UP, 3, 11], [LEFT, 1, 11], [UP, 1, 7], [DOWN, 1, 9], [UP, 1, 7], [LEFT, 15, 7]] as const) {
      t.until(() => {
        path.push([p.x, p.y]);
        for (const f of t.s.friends) {
          if (f.status !== 'follow') continue;
          const near = path.some(([a, b]) => Math.abs(a - f.x) < 0.1 && Math.abs(b - f.y) < 0.1);
          if (path.length > 60 && !near) throw new Error(`${f.char} left the path at ${f.x}, ${f.y}`);
          expect(Math.abs(f.x - f.px)).toBeLessThan(0.35);
        }
        check(t.sim);
        return Math.abs(p.x - x) < 0.2 && Math.abs(p.y - y) < 0.2;
      }, 10, go(dir));
    }
    t.run(0.3);
    const line = p.party.map((c) => t.s.friends.find((f) => f.char === c)!);
    line.forEach((f, i) => expect(Math.abs(((f.x - p.x + 28.5) % 19) - 9.5) + Math.abs(f.y - p.y)).toBeCloseTo(0.85 * (i + 1)));
  });
});

describe('bumps', () => {
  it('cost the last friend in line, not a heart', () => {
    const t = new Stage({ tuning: { friends: 2 } }).noFriends().friend(0, 8, 15).friend(1, 8, 15).run(2);
    const p = t.s.players[0]!;
    const [first, last] = p.party;
    const g = t.gloomy(0, 8, 15);
    t.step();
    expect(t.s.phase).toBe('play');
    expect(p.party).toEqual([first]);
    expect(t.of('friendLost')[0]).toMatchObject({ player: 0, friend: last });
    expect(p.safe).toBeCloseTo(2);
    expect(g.status).toBe('stunned');
    expect(g.timer).toBeCloseTo(1.5);
    const lost = t.s.friends.find((f) => f.char === last)!;
    expect(lost).toMatchObject({ status: 'poof', owner: -1 });
    const from = { x: lost.x, y: lost.y };
    t.gloomy(1, 8, 15);
    t.run(1.9);
    expect(p.party).toHaveLength(1);
    expect(t.s.hearts).toBe(3);
    expect(Math.abs(lost.x - from.x) + Math.abs(lost.y - from.y)).toBeGreaterThan(6);
    expect([lost.px, lost.py]).toEqual([lost.x, lost.y]);
    t.gloomy(0, 1, 1).status = 'nook';
    inside(t.sim).gm.forEach((m) => { m.where = 'home'; (m as unknown as { wait: number }).wait = 1e9; });
    t.until(() => lost.status === 'wander', 20);
  });

  it('cost a heart with nobody in line, and everybody starts again', () => {
    const t = new Stage().noFriends().run(4, go(LEFT));
    const { pelletsLeft } = t.s;
    const p = t.s.players[0]!;
    t.gloomy(0, p.x, p.y);
    t.step();
    expect(t.s).toMatchObject({ phase: 'bump', hearts: 2, heartsLost: 1, combo: 0 });
    expect(p.status).toBe('dizzy');
    expect(t.of('heartLost')[0]).toMatchObject({ player: 0, heartsLeft: 2 });
    expect(t.s.phaseLeft).toBeCloseTo(1.4);
    const friend = { ...t.s.friends[1]! };
    t.run(1.4);
    expect(t.s.phase).toBe('ready');
    expect(p).toMatchObject({ x: 8, y: 15, px: 8, py: 15, status: 'ready' });
    expect(t.s.gloomies.every((g) => g.status === 'nook')).toBe(true);
    expect(t.s.friends[1]).toMatchObject({ x: friend.x, y: friend.y });
    expect(t.s.pelletsLeft).toBeLessThanOrEqual(pelletsLeft);
    expect(t.of('ready')).toHaveLength(2);
    t.until(() => t.s.phase === 'play', 3);
    t.run(0.5);
    expect(p.moving).toBe(false);
  });

  it('lose against the last sweet: the stage is clear', () => {
    const t = new Stage().noFriends().eatAllBut(0);
    t.gloomy(0, 8, 15);
    t.step();
    expect(t.s.phase).toBe('clear');
    expect(t.s.hearts).toBe(3);
  });

  it('come after hugs: a new friend is hugged first and there is a moment to get away', () => {
    const t = new Stage({ tuning: { friends: 1 } }).noFriends().friend(0, 8, 15);
    t.gloomy(0, 8, 15);
    t.step();
    expect(t.s.phase).toBe('hug');
    t.run(0.7 + 0.3);
    expect(t.of('friendLost')).toHaveLength(0);
    expect(t.s.players[0]!.party).toHaveLength(1);
  });

  it('work across the seam of the tunnel', () => {
    const t = new Stage().noFriends().put(18.4, 7);
    t.gloomy(0, 0, 7);
    t.step(go(RIGHT));
    expect(t.s.phase).toBe('bump');
    const u = new Stage({ tuning: { friends: 1 } }).noFriends().friend(0, 0, 7).put(18.4, 7).step(go(LEFT));
    expect(u.s.phase).toBe('hug');
    expect(Math.min(Math.abs(u.s.hug!.x - 18.5), Math.abs(u.s.hug!.x + 0.5))).toBeLessThan(0.4);
  });

  it('do not happen to a dizzy player, and nobody hugs her', () => {
    const t = new Stage({ tuning: { friends: 1 } }).noFriends();
    t.gloomy(0, 8, 15);
    t.step();
    t.friend(0, 8, 15).run(1);
    expect(t.s.players[0]!.status).toBe('dizzy');
    expect(t.of('hugFriend')).toHaveLength(0);
    expect(t.of('heartLost')).toHaveLength(1);
    t.until(() => t.of('hugFriend').length === 1, 5);
  });

  it('end whatever was running', () => {
    const t = charged('dipsy');
    t.s.cakeLeft = t.s.cakeTotal = 3;
    t.step(PRESS);
    expect(t.s.worldSpeed).toBe(0.4);
    t.gloomy(0, 8, 15);
    inside(t.sim).gm[0]!.shy = false;
    t.step();
    expect(t.s).toMatchObject({ phase: 'bump', worldSpeed: 1, cakeLeft: 0 });
    expect(t.s.players[0]).toMatchObject({ abilityLeft: 0, abilityTotal: 0 });
    expect(t.of('abilityOver')).toHaveLength(1);
    expect(t.of('cakeOver')).toHaveLength(1);
  });
});

describe('party cakes', () => {
  const eatCake = (o: ConstructorParameters<typeof Stage>[0] = {}): Stage => {
    const t = new Stage(o).noFriends();
    t.s.gloomies.forEach((_, i) => t.gloomy(i, 15, 1 + 2 * i));
    return t.onto(Pellet.Cake).step();
  };

  it('make gloomies shy, slow and turn them round', () => {
    const t = eatCake({ stage: 0 });
    expect(t.of('cake')[0]).toMatchObject({ seconds: 8, x: 1, y: 3 });
    expect(t.s.cakeLeft).toBeCloseTo(8, 1);
    expect(t.s.gloomies.map((g) => g.status)).toEqual(['shy', 'shy']);
    const g = t.s.gloomies[0]!;
    t.run(0.2);
    expect(Math.abs(g.x - g.px) + Math.abs(g.y - g.py)).toBeCloseTo(t.s.cfg.tuning.gloomySpeed * 0.55 * SIM_DT, 5);
  });

  it('warn two seconds before the end', () => {
    const t = eatCake().run(5.9);
    expect(t.of('cakeEnding')).toHaveLength(0);
    t.run(0.2);
    expect(t.of('cakeEnding')).toHaveLength(1);
    t.run(2);
    expect(t.of('cakeOver')).toHaveLength(1);
    expect(t.s.cakeLeft).toBe(0);
    expect(t.s.gloomies.some((g) => g.status === 'shy')).toBe(false);
  });

  it('allow hugs worth 200, 400, 800, 1600 and a group hug', () => {
    const t = eatCake({ stage: 11 });
    const p = t.s.players[0]!;
    for (let i = 0; i < 4; i++) {
      const g = t.s.gloomies[i]!;
      t.put(g.x, g.y).step();
      expect(t.s.phase).toBe('hug');
      expect(t.s.phaseLeft).toBeCloseTo(0.45);
      expect(g.status).toBe('happy');
      t.run(0.45);
    }
    expect(p.party).toHaveLength(0);
    expect(t.of('hugGloomy').map((e) => [e.points, e.chain])).toEqual([[200, 1], [400, 2], [800, 3], [1600, 4]]);
    expect(t.of('groupHug')).toEqual([{ type: 'groupHug', player: 0, points: 3000 }]);
    expect(t.s.gloomyHugs).toBe(4);
  });

  it('start the chain again with the next cake', () => {
    const t = eatCake();
    const g = t.s.gloomies[0]!;
    t.put(g.x, g.y).step().run(0.45);
    t.onto(Pellet.Cake).step();
    expect(t.s.cakeHugs).toBe(0);
    expect(t.s.cakeLeft).toBeGreaterThan(7.8);
    const h = t.s.gloomies[1]!;
    t.put(h.x, h.y).step();
    expect(t.of('hugGloomy').map((e) => e.points)).toEqual([200, 200]);
  });

  it('send hugged gloomies home, and out again after 3 s, gloomy as ever', () => {
    const t = eatCake();
    const g = t.s.gloomies[0]!;
    t.put(g.x, g.y).step().put(1, 1);
    t.until(() => t.of('gloomyHome').length === 1, 6);
    expect(g.status).toBe('nook');
    const at = t.s.time;
    t.until(() => g.status === 'leave', 5);
    expect(t.s.time - at).toBeCloseTo(3, 1);
    t.until(() => g.status !== 'leave', 5);
    expect(['scatter', 'chase']).toContain(g.status);
    expect(t.s.cakeLeft).toBeGreaterThan(0);
    expect([g.x, Math.round(g.y)]).toEqual([9, 5]);
  });

  it('keep the clock still during a hug', () => {
    const t = eatCake();
    t.s.cakeLeft = SIM_DT * 1.5;
    const g = t.s.gloomies[0]!;
    t.put(g.x, g.y).step();
    expect(t.s.phase).toBe('hug');
    t.run(0.45);
    expect(t.s.cakeLeft).toBeCloseTo(SIM_DT / 2);
    t.step();
    expect(t.of('cakeOver')).toHaveLength(1);
  });

  it('also reach gloomies who are still at home', () => {
    const t = new Stage({ stage: 11 }).noFriends().onto(Pellet.Cake).step();
    expect(t.of('cake')).toHaveLength(1);
    t.until(() => t.s.gloomies[0]!.status === 'shy', 3);
  });
});

describe('gloomies', () => {
  it('leave the nook at 0, 3, 7 and 12 s', () => {
    const t = new Stage({ stage: 11 }).safe();
    const left: number[] = [];
    for (let k = 0; k < 13 * SIM_HZ; k++) {
      t.step();
      t.s.gloomies.forEach((g, i) => { if (left[i] === undefined && g.status !== 'nook') left[i] = t.s.time; });
    }
    expect(left.map((v) => Math.round(v))).toEqual([0, 3, 7, 12]);
  });

  it('take turns between scatter and chase and turn round in between', () => {
    const t = new Stage({ tuning: { gloomies: 1, waves: [2, 3, 2] } }).noFriends().safe();
    const g = t.gloomy(0, 5, 5, LEFT);
    t.step();
    expect(g.status).toBe('scatter');
    t.until(() => g.status === 'chase', 3);
    expect(t.s.time).toBeCloseTo(2, 1);
    t.until(() => g.status === 'scatter', 4);
    expect(t.s.time).toBeCloseTo(5, 1);
    t.until(() => g.status === 'chase', 3);
    t.run(20);
    expect(g.status).toBe('chase');
  });

  /** The way a gloomy takes from the crossing at 9, 13 with the player somewhere. */
  const way = (i: number, player: [number, number], dir: typeof LEFT | typeof RIGHT | typeof UP | typeof DOWN, from: [number, number], heading: typeof LEFT | typeof RIGHT | typeof UP | typeof DOWN, setup?: (t: Stage) => void): number => {
    const t = new Stage({ stage: 0, tuning: { gloomies: 4, waves: [0.01] } }).noFriends().run(0.1);
    t.put(...player);
    t.s.players[0]!.dir = dir;
    const g = t.gloomy(i, ...from, heading);
    inside(t.sim).gm[i]!.lagIn = 99;
    setup?.(t);
    t.step();
    return g.dir;
  };

  it('Oomi comes straight for her, ties go up, left, down, right', () => {
    expect(way(0, [17, 1], LEFT, [5, 5], RIGHT)).toBe(RIGHT);
    expect(way(0, [1, 1], LEFT, [5, 5], RIGHT)).toBe(DOWN);
    // two ways, equally far
    expect(way(0, [9, 1], LEFT, [9, 3], UP)).toBe(UP);
    expect(way(0, [9, 13], LEFT, [9, 9], DOWN)).toBe(DOWN);
    expect(way(0, [9, 5], LEFT, [9, 1], UP)).toBe(LEFT);
    expect(way(0, [9, 15], LEFT, [9, 11], UP)).toBe(LEFT);
  });

  it('Loopy aims four cells ahead of her', () => {
    expect(way(1, [9, 13], RIGHT, [11, 13], RIGHT)).toBe(RIGHT);
    expect(way(1, [9, 13], LEFT, [7, 13], LEFT)).toBe(LEFT);
    expect(way(0, [9, 13], RIGHT, [11, 13], RIGHT)).not.toBe(LEFT);
  });

  it('Laggy aims at the mirror image of Oomi', () => {
    const oomi = (x: number, y: number) => (t: Stage): void => { t.gloomy(0, x, y); };
    expect(way(2, [9, 13], LEFT, [11, 13], RIGHT, oomi(1, 13))).toBe(RIGHT);
    expect(way(2, [9, 9], LEFT, [5, 9], LEFT, oomi(9, 15))).toBe(UP);
    expect(way(2, [9, 9], LEFT, [5, 9], LEFT, oomi(9, 1))).toBe(DOWN);
  });

  it('Slop loses interest within six cells', () => {
    expect(way(3, [17, 5], LEFT, [5, 13], RIGHT)).toBe(RIGHT);
    expect(way(3, [9, 11], LEFT, [5, 13], RIGHT)).toBe(DOWN);
  });

  it('Laggy stops for 0.6 s, then dashes', () => {
    const t = new Stage({ stage: 0, tuning: { gloomies: 3 } }).noFriends().put(1, 1).safe();
    const g = t.gloomy(2, 9, 13);
    inside(t.sim).gm[2]!.lagIn = 1;
    const speeds: number[] = [];
    let lag = 0;
    for (let k = 0; k < 3.6 * SIM_HZ; k++) {
      t.step();
      speeds.push((Math.abs(g.x - g.px) + Math.abs(g.y - g.py)) / SIM_DT);
      if (lagLeft(g) > 0) lag++;
      t.put(1, 1 + (k % 2));
    }
    const { gloomySpeed } = t.s.cfg.tuning;
    const count = (v: number): number => speeds.filter((s) => Math.abs(s - v) < 0.01).length;
    expect(lag / SIM_HZ).toBeCloseTo(0.6, 1);
    expect(count(0) / SIM_HZ).toBeCloseTo(0.6, 1);
    expect(count(gloomySpeed * 1.35) / SIM_HZ).toBeCloseTo(1.6, 1);
  });
});

describe('abilities', () => {
  /** Puts a gloomy somewhere, chasing. */
  const chasing = (t: Stage, i: number, x: number, y: number): GloomyState => t.gloomy(i, x, y);

  it('need a full meter and one press', () => {
    const t = new Stage({ chars: ['neon'], tuning: quiet }).step(PRESS);
    expect(t.of('ability')).toHaveLength(0);
    t.s.players[0]!.sugar = 1;
    t.step();
    expect(t.of('ability')).toHaveLength(0);
    t.step(PRESS);
    expect(t.of('ability')).toHaveLength(1);
    expect(t.s.players[0]!.sugar).toBe(0);
    t.step(PRESS);
    expect(t.of('ability')).toHaveLength(1);
  });

  it('pressed during a hug work right after it', () => {
    const t = charged('neon', { tuning: { friends: 1 } }).friend(0, 8, 15).step();
    expect(t.s.phase).toBe('hug');
    t.step(PRESS).run(0.75);
    expect(t.of('ability')).toHaveLength(1);
  });

  it.each(CHAR_IDS.filter((c) => ROSTER[c].ability.seconds > 0))('%s: lasts as long as the roster says', (char) => {
    const t = charged(char, { tuning: quiet }).step(PRESS);
    const { seconds } = ROSTER[char].ability;
    expect(t.s.players[0]).toMatchObject({ abilityLeft: seconds, abilityTotal: seconds });
    t.run(seconds - 0.05);
    expect(t.of('abilityOver')).toHaveLength(0);
    t.run(0.1);
    expect(t.of('abilityOver')).toEqual([{ type: 'abilityOver', player: 0, char }]);
  });

  it('Gemma stuns everybody within 6 cells for 4 s', () => {
    const t = charged('gemma');
    const near = chasing(t, 0, 3, 13);
    const far = chasing(t, 1, 1, 13);
    t.step(PRESS);
    expect(near.status).toBe('stunned');
    expect(near.timer).toBeCloseTo(4, 1);
    expect(far.status).not.toBe('stunned');
    const { x } = near;
    t.run(3.8);
    expect(near.x).toBe(x);
    t.run(0.3);
    expect(near.status).not.toBe('stunned');
    expect(t.of('abilityOver')).toHaveLength(0);
  });

  it('stunned gloomies are harmless', () => {
    const t = charged('gemma');
    chasing(t, 0, 8, 13);
    t.step(PRESS).put(8, 13).run(1);
    expect(t.s.phase).toBe('play');
    expect(t.s.hearts).toBe(3);
  });

  it('Neon is fast, cannot be touched and leaves light', () => {
    const t = charged('neon').step({ dir: LEFT, ability: true });
    const p = t.s.players[0]!;
    expect(p.speed).toBeCloseTo(SPEED * 1.7);
    chasing(t, 0, p.x, p.y);
    t.step().run(0.4);
    expect(t.s.phase).toBe('play');
    expect(t.s.props.filter((q) => q.kind === 'trail').length).toBeGreaterThan(1);
    t.run(5);
    expect(t.s.props).toHaveLength(0);
  });

  it('Neon gets a moment to leave when the ride ends on top of someone', () => {
    const t = charged('neon', { tuning: { gloomies: 1 } }).step(PRESS).run(2.99);
    const g = chasing(t, 0, 8, 15);
    inside(t.sim).gm[0]!.stun = 0.1;
    t.run(0.2);
    expect(g.status).not.toBe('stunned');
    expect(t.s.phase).toBe('play');
  });

  it('keeps a press during "Ready?" from wasting the move', () => {
    const t = charged('gemma', { tuning: { gloomies: 1 } });
    t.s.phase = 'ready';
    t.s.phaseLeft = 0.5;
    t.step(PRESS).run(1);
    expect(t.s.phase).toBe('play');
    expect(t.s.players[0]!.sugar).toBe(1);
    t.step(PRESS);
    expect(t.of('ability')).toHaveLength(1);
  });

  it('Mini leaves a decoy that puzzles the gloomies who catch it, and stays', () => {
    const t = charged('mini', { tuning: { gloomies: 1 } }).step(PRESS);
    expect(t.s.props).toMatchObject([{ kind: 'decoy', char: 'mini', x: 8, y: 15, total: 6 }]);
    t.put(1, 1);
    chasing(t, 0, 5, 13).dir = RIGHT;
    t.until(() => t.s.gloomies[0]!.status === 'stunned', 5);
    expect(t.s.props).toHaveLength(1);
    expect(t.s.players[0]!.abilityLeft).toBeGreaterThan(0);
    const u = charged('mini', { tuning: quiet }).step(PRESS).run(5.9);
    expect(u.s.props).toHaveLength(1);
    u.run(0.2);
    expect(u.s.props).toHaveLength(0);
    expect(u.of('abilityOver')).toHaveLength(1);
  });

  it('Dipsy slows everything but herself to 0.4', () => {
    const t = charged('dipsy', { tuning: { gloomies: 1 } });
    const g = chasing(t, 0, 5, 1);
    t.step({ dir: LEFT, ability: true });
    expect(t.s.worldSpeed).toBe(0.4);
    expect(t.s.players[0]!.speed).toBe(SPEED);
    expect(Math.abs(g.x - g.px) + Math.abs(g.y - g.py)).toBeCloseTo(t.s.cfg.tuning.gloomySpeed * 0.4 * SIM_DT, 5);
    t.run(5.1);
    expect(t.s.worldSpeed).toBe(1);
  });

  it('Kimi pulls sweets from five cells down every corridor, ring by ring, but no cakes', () => {
    const t = charged('kimi', { tuning: quiet }).put(5, 13).step(PRESS);
    expect(t.of('bite').map((e) => [e.x, e.y])).toEqual([[5, 13], [6, 13], [5, 14], [4, 13]]);
    t.run(0.12 * 4 + 0.05);
    const eaten = t.of('bite').map((e) => `${e.x},${e.y}`);
    for (const c of ['10,13', '9,13', '2,13', '3,13', '5,15']) expect(eaten).toContain(c);
    for (const c of ['11,13', '1,13', '5,11', '3,12']) expect(eaten).not.toContain(c);
    expect(t.of('cake')).toHaveLength(0);
    expect(t.s.players[0]!.sugar).toBe(0);
  });

  it('Chonk hugs whoever touches her, with a chain', () => {
    const t = charged('chonk').step(PRESS);
    for (const i of [0, 1]) {
      chasing(t, i, 8.7, 15);
      t.step();
      expect(t.s.phase).toBe('hug');
      t.run(0.45);
    }
    expect(t.of('hugGloomy').map((e) => e.points)).toEqual([200, 400]);
    expect(t.of('groupHug')).toHaveLength(1);
    expect(t.s.hearts).toBe(3);
  });

  it('Inky leaves puddles that hold one gloomy each for 2.5 s', () => {
    const t = charged('inky', { tuning: { gloomies: 1 } }).step({ dir: LEFT, ability: true }).run(1.2);
    const ink = t.s.props.filter((q) => q.kind === 'ink');
    expect(ink.length).toBeGreaterThan(3);
    expect(ink[0]).toMatchObject({ x: 8, y: 15, total: 7 });
    const g = chasing(t, 0, 8, 15);
    t.step();
    expect(g.status).toBe('stunned');
    expect(g.timer).toBeCloseTo(2.5, 1);
    expect(t.s.props.some((q) => q.x === 8 && q.y === 15)).toBe(false);
    t.put(1, 1).safe().run(12);
    expect(t.s.props).toHaveLength(0);
  });

  it('Claude calms everybody within 7 cells for 6 s; hugging them is worth 200', () => {
    const t = charged('claude');
    const near = chasing(t, 0, 2, 13);
    const far = chasing(t, 1, 1, 9);
    t.step(PRESS);
    expect([near.status, far.status]).toEqual(['calm', 'scatter']);
    expect(near.timer).toBeCloseTo(6, 1);
    t.run(1);
    t.put(near.x, near.y).step();
    expect(t.of('hugGloomy')[0]).toMatchObject({ points: 200, chain: 1 });
    expect(near.status).toBe('happy');
    expect(t.s.cakeHugs).toBe(0);
    t.run(6);
    expect(t.of('abilityOver')).toHaveLength(1);
  });

  it('shy, calm and stunned at once: stunned shows, the cake counts', () => {
    const t = charged('claude');
    const g = chasing(t, 0, 5, 13);
    t.step(PRESS);
    t.put(1, 13).step(go(UP)).step();
    expect(g.status).toBe('shy');
    inside(t.sim).gm[0]!.stun = 1;
    t.step();
    expect(g.status).toBe('stunned');
    t.put(g.x, g.y).step();
    expect(t.of('hugGloomy')[0]).toMatchObject({ points: 200, chain: 1 });
    expect(t.s.cakeHugs).toBe(1);
  });

  it('end with the stage', () => {
    const t = charged('dipsy').step(PRESS).eatAllBut(0).step();
    expect(t.s).toMatchObject({ phase: 'clear', worldSpeed: 1 });
    const kinds = t.events.map((e) => e.type);
    expect(kinds.indexOf('abilityOver')).toBeLessThan(kinds.indexOf('clear'));
  });
});

describe('two players', () => {
  const two = (o: ConstructorParameters<typeof Stage>[0] = {}): Stage => new Stage({ chars: ['gemma', 'kimi'], ...o }).noFriends();

  it('start side by side and share hearts and score', () => {
    const t = two({ tuning: quiet });
    expect(t.s.players.map((p) => [p.x, p.y])).toEqual([[8, 15], [10, 15]]);
    t.run(0.5, go(LEFT), go(RIGHT));
    expect(new Set(t.of('bite').map((e) => e.player))).toEqual(new Set([0, 1]));
    expect(t.s.score).toBe(t.of('bite').reduce((n, e) => n + e.points, 0));
  });

  it('hug each other without a stop, at most every 20 s', () => {
    const t = two({ tuning: quiet }).put(5, 5).put(5.5, 5, 1).step();
    expect(t.s.phase).toBe('play');
    expect(t.of('hugFriend')).toHaveLength(1);
    expect(t.of('hugFriend')[0]).toMatchObject({ player: 0, friend: 'kimi', points: 250 });
    expect(t.s.hug).toMatchObject({ player: 0, with: { type: 'player', player: 1 } });
    t.run(1);
    expect(t.s.hug).toBeNull();
    t.run(18.5);
    expect(t.of('hugFriend')).toHaveLength(1);
    t.run(1);
    expect(t.of('hugFriend')).toHaveLength(2);
  });

  it('are chased by the nearest rule, and the other keeps her line after a lost heart', () => {
    const t = two({ tuning: { friends: 1, gloomies: 1, waves: [0.01] } }).friend(0, 10, 15).run(1);
    const [a, b] = t.s.players;
    expect(b!.party).toHaveLength(1);
    t.put(1, 1).put(17, 15, 1);
    const g = t.gloomy(0, 13, 13, RIGHT);
    t.step();
    expect(g.dir).toBe(RIGHT);
    t.gloomy(0, 1, 1);
    t.step();
    expect(a!.status).toBe('dizzy');
    t.run(1.5);
    expect(t.s.phase).toBe('ready');
    expect(b!.party).toHaveLength(1);
    expect(t.s.friends[0]!.status).toBe('follow');
    check(t.sim);
  });

  it('one of them may stand still for ever', () => {
    const t = two({ seed: 4 });
    for (let k = 0; k < 40 * SIM_HZ && t.s.phase !== 'over'; k++) { t.step(go(((k / 40) | 0) % 4 as 0), NONE); check(t.sim); }
  });

  it('put the friends of both in the result', () => {
    const t = two({ tuning: { gloomies: 0, friends: 2 } }).friend(0, 8, 15).friend(1, 10, 15).run(2);
    expect(t.s.players.map((p) => p.party.length)).toEqual([1, 1]);
    t.eatAllBut(0).step();
    expect(t.of('clear')[0]!.result).toMatchObject({ partySize: 2, stars: [true, true, true] });
  });
});

describe('cozy mode', () => {
  it('refills the maze and lets the friends go for a stroll', () => {
    const t = new Stage({ mode: 'cozy', tuning: { gloomies: 0, friends: 2, cakeTime: 5 } }).noFriends().friend(0, 8, 15).run(1);
    expect(t.s.players[0]!.party).toHaveLength(1);
    t.eatAllBut(0).step();
    expect(t.s.phase).toBe('play');
    expect(t.of('refill')).toHaveLength(1);
    expect(t.s.pelletsVersion).toBe(1);
    expect(t.s.pelletsLeft).toBe(t.s.pelletsTotal);
    expect(t.s.players[0]!.party).toHaveLength(0);
    t.run(3);
    expect(t.of('hugFriend')).toHaveLength(1);
    check(t.sim);
  });

  it('has no hearts to win or lose', () => {
    const t = new Stage({ mode: 'cozy', score: 19990, tuning: quiet }).put(5, 1).step(go(LEFT));
    expect(t.s.hearts).toBe(3);
    expect(t.of('heartGained')).toHaveLength(0);
  });
});
