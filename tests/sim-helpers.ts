// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  DX, DY, SIM_HZ, type CharId, type Dir, type GloomyState, type Mode, type PlayerInput, type SimConfig, type SimEvent, type StageTuning,
} from '../src/core/types';
import { isOpen } from '../src/sim/maze';
import { Sim } from '../src/sim/sim';
import { TOUR } from '../src/sim/stages';

export const NONE: PlayerInput = { dir: null, ability: false };
export const go = (dir: Dir): PlayerInput => ({ dir, ability: false });
export const PRESS: PlayerInput = { dir: null, ability: true };
export const [UP, RIGHT, DOWN, LEFT] = [0, 1, 2, 3] as const;

export interface Setup { stage?: number; mode?: Mode; chars?: CharId[]; seed?: number; hearts?: number; score?: number; tuning?: Partial<StageTuning> }

export function config(o: Setup = {}): SimConfig {
  const stage = TOUR[o.stage ?? 0]!;
  return {
    mode: o.mode ?? 'tour', theme: stage.theme, maze: stage.maze, tuning: { ...stage.tuning, ...o.tuning },
    players: (o.chars ?? ['gemma']).map((char) => ({ char })), seed: o.seed ?? 1, hearts: o.hearts ?? 3, score: o.score ?? 0,
  };
}

/** The inner state of a gloomy, reached for from outside to set up a scene. */
interface Inside { gm: { where: string; walker: { settle(): void }; stun: number; calm: number; shy: boolean; lagIn: number }[]; fm: { walker: { settle(): void }; rest: number; stroll: number }[] }
export const inside = (sim: Sim): Inside => sim as unknown as Inside;

/** A game with a notebook: collects events and can put everybody where a test needs them. */
export class Stage {
  readonly sim: Sim;
  events: SimEvent[] = [];

  /** Starts right at "go" unless told otherwise. */
  constructor(o: Setup = {}, started = true) {
    this.sim = new Sim(config(o));
    if (started) while (this.s.phase === 'ready') this.sim.step([]);
    this.note();
  }

  get s(): Sim['state'] { return this.sim.state; }

  private note(): void { this.events.push(...this.sim.drainEvents()); }

  step(...inputs: PlayerInput[]): this {
    this.sim.step(inputs);
    this.note();
    return this;
  }

  run(seconds: number, ...inputs: PlayerInput[]): this {
    for (let k = Math.round(seconds * SIM_HZ); k > 0; k--) this.step(...inputs);
    return this;
  }

  until(done: () => boolean, limit = 30, ...inputs: PlayerInput[]): this {
    for (let k = limit * SIM_HZ; k > 0; k--) {
      if (done()) return this;
      this.step(...inputs);
    }
    throw new Error('it never happened');
  }

  of<T extends SimEvent['type']>(type: T): Extract<SimEvent, { type: T }>[] {
    return this.events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
  }

  put(x: number, y: number, player = 0): this {
    const p = this.s.players[player]!;
    p.x = p.px = x;
    p.y = p.py = y;
    return this;
  }

  /** Nobody wants a hug until `friend` puts her somewhere. */
  noFriends(): this {
    for (const f of inside(this.sim).fm) f.stroll = 1e9;
    return this;
  }

  friend(i: number, x: number, y: number): this {
    const f = this.s.friends[i]!;
    f.x = f.px = x;
    f.y = f.py = y;
    const mind = inside(this.sim).fm[i]!;
    mind.walker.settle();
    mind.rest = 1e9;
    mind.stroll = 0;
    return this;
  }

  gloomy(i: number, x: number, y: number, dir: Dir = LEFT): GloomyState {
    const g = this.s.gloomies[i]!;
    const mind = inside(this.sim).gm[i]!;
    g.x = g.px = x;
    g.y = g.py = y;
    g.dir = dir;
    g.status = 'chase';
    mind.where = 'out';
    mind.walker.settle();
    return g;
  }

  /** On top of the first sweet of this kind that is left; it is eaten in the next step. */
  onto(kind: number): this {
    const i = this.s.pellets.indexOf(kind);
    return this.put(i % 19, Math.floor(i / 19));
  }

  /** Nobody can bump the players for the rest of the test. */
  safe(): this {
    for (const p of this.s.players) p.safe = 1e9;
    return this;
  }

  eatAllBut(left: number): this {
    const { s } = this;
    for (let i = 0; i < s.pellets.length && s.pelletsLeft > left; i++) if (s.pellets[i] !== 0) { s.pellets[i] = 0; s.pelletsLeft--; }
    return this;
  }
}

/** Throws when the state breaks one of the promises that hold after every single step. */
export function check(sim: Sim): void {
  const s = sim.state;
  const { maze, mode } = s.cfg;
  const fail = (what: string): never => { throw new Error(`${what} (seed ${s.cfg.seed}, maze ${maze.id}, tick ${s.tick}, phase ${s.phase})`); };
  const round = (v: number): number => Math.floor(v + 0.5);
  const near = (b: { x: number; y: number; px: number; py: number }, reach: number, who: string): void => {
    if (!Number.isFinite(b.x + b.y + b.px + b.py)) fail(`${who} is nowhere`);
    if (b.x < -0.5 || b.x >= maze.w - 0.5) fail(`${who} is outside at ${b.x}`);
    if (Math.abs(b.x - b.px) > reach || Math.abs(b.y - b.py) > reach) fail(`${who} jumped from ${b.px}, ${b.py} to ${b.x}, ${b.y}`);
  };
  const onFloor = (b: { x: number; y: number }, who: string): void => {
    if (!isOpen(maze, round(b.x), round(b.y))) fail(`${who} is in a wall at ${b.x}, ${b.y}`);
  };

  for (const p of s.players) {
    near(p, 0.2, p.char);
    onFloor(p, p.char);
    // beside the middle of a cell there must be a corridor on that side
    for (let d = 0; d < 4; d++) {
      const off = (p.x - round(p.x)) * DX[d]! + (p.y - round(p.y)) * DY[d]!;
      if (off > 1e-6 && !isOpen(maze, round(p.x) + DX[d]!, round(p.y) + DY[d]!)) fail(`${p.char} leans into a wall at ${p.x}, ${p.y}`);
    }
    if (p.sugar < 0 || p.sugar > 1 || p.safe < 0 || p.abilityLeft < 0 || p.abilityLeft > p.abilityTotal) fail(`${p.char} has odd numbers`);
    p.party.forEach((char, slot) => {
      const f = s.friends.find((v) => v.char === char);
      if (!f || f.status !== 'follow' || f.owner !== p.index || f.slot !== slot) fail(`${char} is not where she should be in line`);
    });
  }
  for (const f of s.friends) {
    near(f, 0.35, f.char);
    onFloor(f, f.char);
    if ((f.status === 'follow') !== (f.owner >= 0)) fail(`${f.char} has a wrong owner`);
    if (f.owner >= 0 && s.players[f.owner]!.party[f.slot] !== f.char) fail(`${f.char} follows nobody`);
  }
  for (const g of s.gloomies) {
    near(g, 0.2, g.kind);
    if (g.status !== 'nook' && g.status !== 'leave' && g.status !== 'happy') onFloor(g, g.kind);
    if (g.timer < 0) fail(`${g.kind} has odd numbers`);
  }
  let left = 0;
  for (const v of s.pellets) if (v !== 0) left++;
  if (left !== s.pelletsLeft) fail(`counted ${left} pellets instead of ${s.pelletsLeft}`);
  if (s.hearts < 0 || s.hearts > 5 || !Number.isInteger(s.hearts)) fail(`${s.hearts} hearts`);
  if (!Number.isInteger(s.score) || s.score < 0) fail(`score ${s.score}`);
  if (s.cakeLeft < 0 || s.cakeLeft > s.cakeTotal || s.comboLeft < 0 || s.phaseLeft < 0) fail('a clock runs backwards');
  if (s.treats.some((t) => t.left <= 0) || s.props.some((q) => q.left <= 0)) fail('something should be gone');
  if (s.phase === 'hug' && !s.hug) fail('a hug without anybody');
  if (mode === 'cozy' && (s.phase === 'clear' || s.phase === 'over' || s.phase === 'bump')) fail('cozy mode ended');
}
