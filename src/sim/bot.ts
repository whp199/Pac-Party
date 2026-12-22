// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Plays by itself: for the title screen, for cozy mode when nobody touches the controls, and to try out
 * the difficulty of the stages. It looks at the maze once per cell it enters and only at things a player
 * can see, too.
 *
 * Two floods do the thinking. The first one spreads from the gloomies and notes when each cell stops
 * being safe. The second one spreads from the player, through cells she reaches well before that. What
 * the second flood reaches is worth going for; the best thing in it wins.
 */
import { ROSTER } from '../core/roster';
import { DX, DY, Pellet, opposite, type Dir, type GloomyState, type Maze, type PlayerInput, type PlayerState, type SimState } from '../core/types';
import { isOpen, wrapX } from './maze';
import { Rng, mixSeed } from './rng';
import { cellOf } from './walk';

const NEVER = 1e9;
/** How somebody plays. */
export interface BotStyle {
  /** Seconds by which she wants to be faster than a gloomy. */
  margin: number;
  /** Straight cells within which she keeps an eye on gloomies ... */
  sight: number;
  /** ... and while she only has eyes for the sweets, which happens this often per cell. */
  dreamySight: number;
  dreamy: number;
}

/** Plays like someone on the sofa with a friend next to her. */
export const CASUAL: BotStyle = { margin: 0, sight: 4, dreamySight: 0, dreamy: 0.3 };
/** Plays like someone who wants all three stars. */
export const CAREFUL: BotStyle = { margin: 0.1, sight: 6, dreamySight: 2, dreamy: 0.05 };

/** Cells she wants to be able to go on after a turn while someone is near. */
const ROOM = 7;
/** Turning round costs this many cells, so that she does not dither. */
const TURN_COST = 3;
/** ... and this many more if she has only just done so. */
const DITHER_COST = 9;
const DITHER_TIME = 2;
/** After so many seconds without a bite she becomes bolder, and is boldest this much later. */
const PATIENCE = 8;
const BOLDER = 12;
/** How attractive things are, in cells she would go further for them. */
const LIKES = { friend: 7, treat: 10, gloomy: 8, calm: 3, same: 1.5 };

class Flood {
  readonly dist: Int16Array;
  readonly first: Uint8Array;
  readonly queue: Int16Array;
  count = 0;
  /** Furthest cell reached per first step. */
  readonly depth = [0, 0, 0, 0];

  constructor(cells: number) {
    this.dist = new Int16Array(cells);
    this.first = new Uint8Array(cells);
    this.queue = new Int16Array(cells);
  }
}

/** Per player: what she is up to. */
class Mind {
  readonly out: PlayerInput = { dir: null, ability: false };
  cell = -1;
  party = false;
  thinkAt = 0;
  target = -1;
  dir: Dir = 3;
  readySince = -1;
  turnedAt = -99;
  dreamUntil = 0;
}

export class Bot {
  private readonly rng: Rng;
  private readonly minds = [new Mind(), new Mind()];
  private maze: Maze | null = null;
  private near = new Int16Array(0);
  /** Second at which a cell stops being safe. */
  private danger = new Float32Array(0);
  private steps = new Int16Array(0);
  private queue = new Int16Array(0);
  private ahead = new Flood(0);
  private behind = new Flood(0);

  constructor(seed: number, private readonly style: BotStyle = CASUAL) { this.rng = new Rng(mixSeed(seed, 2)); }

  /** Call as often as you like; it thinks only when the player has entered another cell. */
  input(s: SimState, player: number): PlayerInput {
    const p = s.players[player]!;
    const mind = this.minds[player]!;
    const { out } = mind;
    out.ability = false;
    if (s.phase === 'bump') mind.cell = -1;
    if (s.phase !== 'play' && s.phase !== 'ready') return out;
    if (this.maze !== s.cfg.maze) this.learn(s.cfg.maze);
    const { maze } = s.cfg;
    const cell = cellOf(p.y) * maze.w + wrapX(maze, cellOf(p.x));
    const party = s.cakeLeft > 0;
    if (cell === mind.cell && party === mind.party && s.time < mind.thinkAt) return out;
    mind.cell = cell;
    mind.party = party;
    // standing still, or a frame without a new cell: look again after a moment
    mind.thinkAt = s.time + 0.3;
    this.think(s, p, mind, cell);
    out.dir = mind.dir;
    return out;
  }

  private learn(maze: Maze): void {
    const n = maze.w * maze.h;
    this.maze = maze;
    this.near = new Int16Array(n * 4).fill(-1);
    for (let i = 0; i < n; i++) {
      const x = i % maze.w;
      const y = (i - x) / maze.w;
      if (!isOpen(maze, x, y)) continue;
      for (let d = 0; d < 4; d++) {
        if (isOpen(maze, x + DX[d]!, y + DY[d]!)) this.near[i * 4 + d] = (y + DY[d]!) * maze.w + wrapX(maze, x + DX[d]!);
      }
    }
    this.danger = new Float32Array(n);
    this.steps = new Int16Array(n);
    this.queue = new Int16Array(n);
    this.ahead = new Flood(n);
    this.behind = new Flood(n);
    for (const m of this.minds) m.cell = m.target = -1;
  }

  // ----------------------------------------------------------------------------------------- floods

  /** How long a gloomy stays harmless, or NEVER when it is no danger at all for now. */
  private harmlessFor(s: SimState, g: GloomyState): number {
    switch (g.status) {
      case 'scatter': case 'chase': return 0;
      case 'stunned': case 'calm': return g.timer;
      case 'shy': return s.cakeLeft;
      case 'leave': return 0.6;
      case 'nook': return g.timer < 1 ? g.timer + 1.2 : NEVER;
      case 'happy': return NEVER;
    }
  }

  private spreadDanger(s: SimState, p: PlayerState, sight: number, protectedFor: number): void {
    const { danger, steps, queue, near } = this;
    const { maze } = s.cfg;
    danger.fill(NEVER);
    for (const g of s.gloomies) {
      const wait = this.harmlessFor(s, g);
      if (wait >= NEVER || Math.hypot(g.x - p.x, g.y - p.y) > sight) continue;
      const inside = g.status === 'leave' || g.status === 'nook';
      const start = inside ? maze.nookExit.y * maze.w + maze.nookExit.x : cellOf(g.y) * maze.w + wrapX(maze, cellOf(g.x));
      const pace = 1 / (s.cfg.tuning.gloomySpeed * s.worldSpeed);
      steps.fill(-1);
      steps[start] = 0;
      danger[start] = Math.min(danger[start]!, Math.max(wait, protectedFor));
      let count = 0;
      for (let d = 0; d < 4; d++) {
        // they never turn straight back
        const n = near[start * 4 + d]!;
        if (n < 0 || (!inside && d === opposite(g.dir))) continue;
        steps[n] = 1;
        queue[count++] = n;
      }
      for (let head = 0; head < count; head++) {
        const i = queue[head]!;
        danger[i] = Math.min(danger[i]!, Math.max(wait + steps[i]! * pace, protectedFor));
        for (let d = 0; d < 4; d++) {
          const n = near[i * 4 + d]!;
          if (n >= 0 && steps[n] === -1) { steps[n] = steps[i]! + 1; queue[count++] = n; }
        }
      }
    }
  }

  /** Spreads from the player's cell, either only straight back or every other way. */
  private spread(f: Flood, cell: number, back: Dir, backwards: boolean, pace: number, margin: number): void {
    const { near, danger } = this;
    f.dist.fill(-1);
    f.dist[cell] = 0;
    f.count = 0;
    f.depth.fill(0);
    for (let d = 0; d < 4; d++) {
      const n = near[cell * 4 + d]!;
      if (n < 0 || (d === back) !== backwards || danger[n]! <= pace + margin || f.dist[n] !== -1) continue;
      f.dist[n] = 1;
      f.first[n] = d;
      f.queue[f.count++] = n;
    }
    for (let head = 0; head < f.count; head++) {
      const i = f.queue[head]!;
      const steps = f.dist[i]! + 1;
      const first = f.first[i]!;
      f.depth[first] = steps - 1;
      for (let d = 0; d < 4; d++) {
        const n = near[i * 4 + d]!;
        if (n < 0 || f.dist[n] !== -1 || danger[n]! <= steps * pace + margin) continue;
        f.dist[n] = steps;
        f.first[n] = first;
        f.queue[f.count++] = n;
      }
    }
  }

  // --------------------------------------------------------------------------------------- thinking

  private think(s: SimState, p: PlayerState, mind: Mind, cell: number): void {
    const { style } = this;
    const { maze, tuning } = s.cfg;
    const speed = tuning.playerSpeed;
    const untouchable = p.abilityLeft > 0 && (p.char === 'neon' || p.char === 'chonk') ? p.abilityLeft : 0;
    const bold = Math.min(1, Math.max(0, Math.min(p.sinceBite, s.time) - PATIENCE) / BOLDER);
    if (s.time > mind.dreamUntil && this.rng.chance(style.dreamy)) mind.dreamUntil = s.time + 0.5 + this.rng.next();
    this.spreadDanger(s, p, s.time < mind.dreamUntil ? style.dreamySight : style.sight * (1 - bold / 2), Math.max(p.safe, untouchable));
    const back = opposite(p.dir);
    const turnCost = p.status !== 'run' ? 0 : TURN_COST + (s.time - mind.turnedAt < DITHER_TIME ? DITHER_COST : 0);
    const margin = style.margin * (1 - bold);
    const room = ROOM * (1 - bold);
    this.spread(this.ahead, cell, back, false, 1 / speed, margin);
    this.spread(this.behind, cell, back, true, 1 / speed, margin);

    let threat = NEVER;            // steps between her and the closest one who means it
    let threats = 0;
    for (const g of s.gloomies) {
      if (g.status !== 'chase' && g.status !== 'scatter') continue;
      const d = Math.abs(g.x - p.x) + Math.abs(g.y - p.y);
      threat = Math.min(threat, d);
      if (d < 7) threats++;
    }

    let best = NEVER;
    let target = -1;
    let dir: Dir | null = null;
    // she has only just entered this cell: first the bite in the middle of it, then turning back
    const onward = s.pellets[cell] !== Pellet.None && this.ahead.count > 0;
    const floods = onward ? [this.ahead] : [this.ahead, this.behind];
    const offer = (i: number, bonus: number): void => {
      for (const f of floods) {
        const steps = f.dist[i]!;
        if (steps <= 0) continue;
        const first = f.first[i]! as Dir;
        // never into a place without a way on, except for the cake that solves the problem
        if (threats > 0 && f.depth[first]! < room && s.pellets[i] !== Pellet.Cake && this.waysOn(f, i) < 2) continue;
        const cost = steps - bonus + (f === this.behind ? turnCost : 0) - (i === mind.target ? LIKES.same : 0);
        if (cost < best) { best = cost; target = i; dir = first; }
      }
    };

    const hungry = bold > 0 || s.pelletsLeft < s.pelletsTotal * 0.12;
    for (const f of floods) {
      for (let k = 0; k < f.count; k++) {
        const i = f.queue[k]!;
        const pellet = s.pellets[i];
        if (pellet === Pellet.None) continue;
        if (pellet !== Pellet.Cake) offer(i, pellet === Pellet.Macaron ? 1.5 : 0);
        else if (s.gloomies.length === 0) offer(i, 0);
        // cakes are kept for when they are needed
        else if (threats > 0 && s.cakeLeft < 0.5) offer(i, threat < 5 ? 9 : 3);
        else offer(i, hungry ? -4 : -14);
      }
    }
    const at = (x: number, y: number): number => cellOf(y) * maze.w + wrapX(maze, cellOf(x));
    const reach = (i: number): number => {
      const a = this.ahead.dist[i]!;
      const b = this.behind.dist[i]!;
      return a > 0 && b > 0 ? Math.min(a, b) : Math.max(a, b);
    };
    for (const f of s.friends) if (f.status === 'wander') offer(at(f.x, f.y), LIKES.friend);
    for (const t of s.treats) if (reach(at(t.x, t.y)) / speed < t.left - 0.2) offer(at(t.x, t.y), LIKES.treat);
    for (const g of s.gloomies) {
      const i = at(g.x, g.y);
      if (g.status === 'shy' && reach(i) / (speed - tuning.gloomySpeed * 0.5) < s.cakeLeft - 0.6) offer(i, LIKES.gloomy);
      if (g.status === 'calm' && reach(i) / speed < g.timer - 0.6) offer(i, LIKES.calm);
    }

    const trapped = dir === null;
    mind.dir = dir ?? this.flee(floods, cell, 1 / speed);
    if (mind.dir === back) mind.turnedAt = s.time;
    mind.target = target;
    mind.out.ability = this.wantsAbility(s, p, mind, threat, threats, trapped);
  }

  /** Safe cells next to one that is safe itself; fewer than two means she could only come back. */
  private waysOn(f: Flood, i: number): number {
    let ways = 0;
    for (let d = 0; d < 4; d++) {
      const n = this.near[i * 4 + d]!;
      if (n >= 0 && f.dist[n]! >= 0) ways++;
    }
    return ways;
  }

  /** Nothing worth having can be reached safely: go where there is the most time left. */
  private flee(floods: Flood[], cell: number, pace: number): Dir {
    let best = -Infinity;
    let dir: Dir = 0;
    for (const f of floods) {
      for (let k = 0; k < f.count; k++) {
        const i = f.queue[k]!;
        const spare = Math.min(12, this.danger[i]! - f.dist[i]! * pace) + f.dist[i]! * pace;
        if (spare > best) { best = spare; dir = f.first[i]! as Dir; }
      }
    }
    if (best > -Infinity) return dir;
    for (let d = 0; d < 4; d++) {
      const n = this.near[cell * 4 + d]!;
      if (n >= 0 && this.danger[n]! > best) { best = this.danger[n]!; dir = d as Dir; }
    }
    return dir;
  }

  private wantsAbility(s: SimState, p: PlayerState, mind: Mind, threat: number, threats: number, trapped: boolean): boolean {
    if (p.sugar < 1 || p.abilityLeft > 0 || s.phase !== 'play') { mind.readySince = -1; return false; }
    if (mind.readySince < 0) mind.readySince = s.time + 1 + this.rng.next() * 3;
    if (p.char === 'kimi') return this.sweetsInSight(s, p) >= (s.pelletsLeft < 40 ? 4 : 9);
    // with nobody to worry about it is just for fun
    if (s.gloomies.length === 0) return s.time > mind.readySince;
    if (s.cakeLeft > 0.5) return false;
    if (trapped && threat < 6) return true;
    const { seconds } = ROSTER[p.char].ability;
    return threat < (seconds === 0 || seconds > 4 ? 4.5 : 3) || threats > 1;
  }

  private sweetsInSight(s: SimState, p: PlayerState): number {
    const { maze } = s.cfg;
    let n = 0;
    const cell = cellOf(p.y) * maze.w + wrapX(maze, cellOf(p.x));
    for (let d = 0; d < 4; d++) {
      let i = cell;
      for (let k = 0; k < 5; k++) {
        i = this.near[i * 4 + d]!;
        if (i < 0) break;
        if (s.pellets[i] === Pellet.Sugar || s.pellets[i] === Pellet.Macaron) n++;
      }
    }
    return n;
  }
}
