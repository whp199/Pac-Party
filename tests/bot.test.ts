// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CHAR_IDS, SIM_HZ, opposite, type SimEvent } from '../src/core/types';
import { Bot } from '../src/sim/bot';
import { Sim } from '../src/sim/sim';
import { cozyStage } from '../src/sim/stages';
import { check, config } from './sim-helpers';

/** One bot, one stage. Returns true when it is cleared. */
function clears(stage: number, seed: number): boolean {
  const sim = new Sim(config({ stage, seed, chars: [CHAR_IDS[seed % CHAR_IDS.length]!] }));
  const bot = new Bot(seed);
  for (let k = 0; k < 300 * SIM_HZ; k++) {
    sim.step([bot.input(sim.state, 0)]);
    if (sim.state.phase === 'clear') return true;
    if (sim.state.phase === 'over') return false;
  }
  throw new Error(`stage ${stage + 1} never ended with seed ${seed}`);
}

const share = (stage: number, runs: number): number => {
  let n = 0;
  for (let seed = 0; seed < runs; seed++) if (clears(stage, seed)) n++;
  return n / runs;
};

describe('the bot', () => {
  it('clears the first stage nearly always and the last one less often', () => {
    expect(share(0, 40)).toBeGreaterThanOrEqual(0.95);
    expect(share(11, 40)).toBeLessThan(0.8);
  });

  it.each([1, 2])('gives a pretty cozy party with %i in it: always eating, hugging, never dithering', (count) => {
    for (let seed = 1; seed <= 6; seed++) {
      const stage = cozyStage('tea_garden', seed);
      const chars = CHAR_IDS.slice(seed - 1, seed - 1 + count);
      const sim = new Sim({ mode: 'cozy', theme: stage.theme, maze: stage.maze, tuning: stage.tuning, players: chars.map((char) => ({ char })), seed, hearts: 3, score: 0 });
      const bots = chars.map((_, i) => new Bot(seed + i));
      const seen = new Map<SimEvent['type'], number>();
      const dirs = sim.state.players.map((p) => p.dir);
      const turns = chars.map(() => 0);
      const still = chars.map(() => 0);
      const minutes = 3;
      for (let k = 0; k < minutes * 60 * SIM_HZ; k++) {
        sim.step(bots.map((b, i) => b.input(sim.state, i)));
        check(sim);
        for (const e of sim.drainEvents()) seen.set(e.type, (seen.get(e.type) ?? 0) + 1);
        sim.state.players.forEach((p, i) => {
          if (p.dir === opposite(dirs[i]!)) turns[i]!++;
          dirs[i] = p.dir;
          if (sim.state.phase === 'play' && !p.moving) still[i]!++;
        });
      }
      for (const n of turns) expect(n / minutes).toBeLessThan(12);
      for (const n of still) expect(n / SIM_HZ).toBeLessThan(2);
      expect(seen.get('refill')).toBeGreaterThanOrEqual(1);
      expect(seen.get('hugFriend')).toBeGreaterThanOrEqual(7);
      expect(seen.get('treat')).toBeGreaterThanOrEqual(1);
      expect(seen.get('ability')).toBeGreaterThanOrEqual(1);
    }
  });

  it('plays the same game twice', () => {
    const play = (): string => {
      const sim = new Sim(config({ stage: 5, chars: ['inky', 'claude'] }));
      const bots = [new Bot(3), new Bot(4)];
      for (let k = 0; k < 40 * SIM_HZ; k++) sim.step(bots.map((b, i) => b.input(sim.state, i)));
      return JSON.stringify({ ...sim.state, cfg: null });
    };
    expect(play()).toBe(play());
  });

  it('is cheap enough to run beside the game', () => {
    const sim = new Sim(config({ stage: 11, mode: 'tour' }));
    const bot = new Bot(1);
    const steps = 60 * SIM_HZ;
    const start = performance.now();
    for (let k = 0; k < steps; k++) sim.step([bot.input(sim.state, 0)]);
    // a frame has 16 ms; this must not even be a tenth of one
    expect((performance.now() - start) / steps).toBeLessThan(1);
  });
});
