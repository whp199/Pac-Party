// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { CHAR_IDS, SIM_HZ, type Dir, type Mode, type PlayerInput, type SimConfig, type SimEvent } from '../src/core/types';
import { Rng } from '../src/sim/rng';
import { Sim } from '../src/sim/sim';
import { TOUR, cozyStage, endlessStage } from '../src/sim/stages';
import { check } from './sim-helpers';

const MODES: readonly Mode[] = ['tour', 'endless', 'cozy'];
/** The longest a phase may last, in seconds. Play and the two endings are up to the players. */
const LONGEST = { ready: 2.2, hug: 0.7, bump: 1.4 };

function randomGame(seed: number): { cfg: SimConfig; rng: Rng } {
  const rng = new Rng(seed);
  const mode = MODES[seed % 3]!;
  const stage = mode === 'tour' ? TOUR[rng.int(12)]! : mode === 'endless' ? endlessStage(rng.int(30), seed) : cozyStage(rng.pick(['pastel_bakery', 'neon_arcade', 'tea_garden'] as const), seed);
  const players = rng.shuffle([...CHAR_IDS]).slice(0, 1 + rng.int(2)).map((char) => ({ char }));
  return { cfg: { mode, theme: stage.theme, maze: stage.maze, tuning: stage.tuning, players, seed, hearts: 1 + rng.int(5), score: rng.int(40000) }, rng };
}

/** Wild key presses, often nonsense, with plenty of abilities and music. */
function wild(sim: Sim, rng: Rng): void {
  if (rng.chance(0.002)) sim.musicDrop();
  for (const p of sim.state.players) if (rng.chance(0.004)) p.sugar = 1;
  sim.step(sim.state.players.map((): PlayerInput => ({ dir: rng.chance(0.12) ? rng.int(4) as Dir : null, ability: rng.chance(0.05) })));
}

describe('wild games', () => {
  // two seconds on a fast computer that has nothing else to do
  it('keep every promise after every step', { timeout: 30_000 }, () => {
    const seen = new Set<SimEvent['type']>();
    let ended = 0;
    for (let seed = 0; seed < 180; seed++) {
      const { cfg, rng } = randomGame(seed);
      const sim = new Sim(cfg);
      let { phase } = sim.state;
      let since = 0;
      for (let k = 0; k < 70 * SIM_HZ; k++) {
        wild(sim, rng);
        check(sim);
        for (const e of sim.drainEvents()) seen.add(e.type);
        const s = sim.state;
        since = s.phase === phase ? since + 1 : 0;
        ({ phase } = s);
        if (phase in LONGEST && since > LONGEST[phase as keyof typeof LONGEST] * SIM_HZ + 1) throw new Error(`${phase} does not end (seed ${seed})`);
        if ((phase === 'over' || phase === 'clear') && since > 3 * SIM_HZ) { ended++; break; }
      }
    }
    expect(ended).toBeGreaterThan(40);
    for (const type of ['bite', 'cake', 'cakeOver', 'hugFriend', 'hugGloomy', 'friendLost', 'heartLost', 'treat', 'treatGone', 'warp', 'ability', 'abilityOver', 'over', 'gloomyHome', 'heartGained'] as const) expect(seen).toContain(type);
  });

  it('go the same way with the same seed and keys, and another way with another seed', () => {
    const play = (seed: number, keys: number): string => {
      const sim = new Sim({ ...randomGame(seed).cfg, seed: keys });
      const rng = new Rng(99);
      const events: SimEvent[] = [];
      for (let k = 0; k < 30 * SIM_HZ; k++) { wild(sim, rng); events.push(...sim.drainEvents()); }
      return JSON.stringify([{ ...sim.state, cfg: null }, events]);
    };
    for (let seed = 0; seed < 9; seed++) {
      expect(play(seed, 5)).toBe(play(seed, 5));
      expect(play(seed, 5)).not.toBe(play(seed, 6));
    }
  });

  it('never touch the maze they were given', () => {
    const { cfg, rng } = randomGame(3);
    const before = JSON.stringify(cfg);
    const sim = new Sim(cfg);
    for (let k = 0; k < 20 * SIM_HZ; k++) wild(sim, rng);
    expect(JSON.stringify(cfg)).toBe(before);
  });
});
