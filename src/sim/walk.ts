// SPDX-License-Identifier: AGPL-3.0-or-later
/** Ways to move: walkers go from cell to cell, trails are followed by the party line. */
import { DX, DY, opposite, type Dir, type Maze } from '../core/types';
import { isOpen, wrapX } from './maze';

/** Whatever has a place in the maze and in the step before. */
export interface Body { x: number; y: number; px: number; py: number; dir: Dir }

export const cellOf = (v: number): number => Math.floor(v + 0.5);

/** Shortest way from `from` to `to` along x, through the tunnel if that is shorter. */
export function gapX(m: Maze, from: number, to: number): number {
  const d = to - from;
  return d > m.w / 2 ? d - m.w : d < -m.w / 2 ? d + m.w : d;
}

export function apart(m: Maze, a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(gapX(m, a.x, b.x), b.y - a.y);
}

/** After a warp the previous place moves along, so that drawing in between never streaks across the maze. */
export function mendSeam(m: Maze, b: Body): void {
  const d = b.x - b.px;
  if (d > m.w / 2) b.px += m.w;
  else if (d < -m.w / 2) b.px -= m.w;
}

/** Puts a body somewhere else at once. */
export function place(b: Body, x: number, y: number): void {
  b.x = b.px = x;
  b.y = b.py = y;
}

/**
 * Moves a body from cell centre to cell centre. Works with the distance left to the next centre instead
 * of comparing positions, so nothing is ever overshot or rounded.
 */
export class Walker {
  /** The cell it walks to, and how far that still is (0 .. 1). */
  tx = 0;
  ty = 0;
  rem = 0;
  /** Leftover distance to the lane, fades away. */
  private ox = 0;
  private oy = 0;

  constructor(private readonly maze: Maze, private readonly body: Body) { this.settle(); }

  /** Takes over the body where it is, even a little beside the lane. */
  settle(): void {
    const { body } = this;
    this.tx = wrapX(this.maze, cellOf(body.x));
    this.ty = cellOf(body.y);
    this.rem = 0;
    this.ox = gapX(this.maze, this.tx, body.x);
    this.oy = body.y - this.ty;
  }

  advance(dist: number, choose: (x: number, y: number) => Dir): void {
    const { body, maze } = this;
    let left = dist;
    while (left > 0) {
      if (this.rem <= 0) {
        body.dir = choose(this.tx, this.ty);
        this.tx = wrapX(maze, this.tx + DX[body.dir]!);
        this.ty += DY[body.dir]!;
        this.rem = 1;
      }
      const d = Math.min(left, this.rem);
      this.rem -= d;
      left -= d;
    }
    this.ox = fade(this.ox, dist);
    this.oy = fade(this.oy, dist);
    body.x = wrapX(maze, this.tx - DX[body.dir]! * this.rem + this.ox);
    body.y = this.ty - DY[body.dir]! * this.rem + this.oy;
    mendSeam(maze, body);
  }

  turnRound(): void {
    const { body } = this;
    if (this.rem > 0) {
      this.tx = wrapX(this.maze, this.tx - DX[body.dir]!);
      this.ty -= DY[body.dir]!;
      this.rem = 1 - this.rem;
    }
    body.dir = opposite(body.dir);
  }
}

/** Takes `by` off a distance, towards 0. */
export const fade = (v: number, by: number): number => (v > by ? v - by : v < -by ? v + by : 0);

const POINTS = 1024;

/**
 * The exact path a player took, measured in walked distance. x is stored without wrapping, so the path
 * has no gap at the tunnels.
 */
export class Trail {
  private readonly xs = new Float64Array(POINTS);
  private readonly ys = new Float64Array(POINTS);
  private readonly at = new Float64Array(POINTS);
  private head = 0;
  private count = 0;
  /** Result of `sample`. */
  x = 0;
  y = 0;

  constructor(private readonly maze: Maze) {}

  /** Starts over at a place, with a plausible path of `cells` cells leading there from behind. */
  reset(x: number, y: number, dir: Dir, cells: number): void {
    const path: [number, number][] = [[x, y]];
    let back = opposite(dir);
    let cx = x;
    let cy = y;
    for (let k = 0; k < cells; k++) {
      let next = back;
      for (const d of [back, 0, 3, 2, 1] as Dir[]) {
        if (d !== opposite(back) && isOpen(this.maze, wrapX(this.maze, this.lap(cx) + DX[d]!), cy + DY[d]!)) { next = d; break; }
      }
      back = next;
      cx += DX[back]!;
      cy += DY[back]!;
      path.push([cx, cy]);
    }
    this.head = this.count = 0;
    for (let k = path.length - 1; k >= 0; k--) this.push(path[k]![0], path[k]![1], k === path.length - 1 ? 0 : 1);
  }

  private push(x: number, y: number, length: number): void {
    const last = this.head;
    this.head = (this.head + 1) % POINTS;
    this.xs[this.head] = x;
    this.ys[this.head] = y;
    this.at[this.head] = this.count === 0 ? 0 : this.at[last]! + length;
    this.count = Math.min(this.count + 1, POINTS);
  }

  /** The player moved by this much. */
  move(dx: number, dy: number, length: number): void { this.push(this.xs[this.head]! + dx, this.ys[this.head]! + dy, length); }

  /** Where the player was `lag` cells ago; the answer is in `x` and `y`. */
  sample(lag: number): void {
    const want = this.at[this.head]! - lag;
    let lo = 0;                    // steps back from the head: at(lo) >= want > at(hi)
    let hi = this.count - 1;
    const idx = (back: number): number => (this.head - back + POINTS) % POINTS;
    if (want <= this.at[idx(hi)]!) lo = hi;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.at[idx(mid)]! >= want) lo = mid; else hi = mid;
    }
    const a = idx(lo);
    const b = idx(hi);
    const span = this.at[a]! - this.at[b]!;
    const k = span > 0 ? Math.min(1, Math.max(0, (this.at[a]! - want) / span)) : 0;
    this.x = this.lap(this.xs[a]! + (this.xs[b]! - this.xs[a]!) * k);
    this.y = this.ys[a]! + (this.ys[b]! - this.ys[a]!) * k;
  }

  /** Back into the maze, after any number of rounds through the tunnels. */
  private lap(x: number): number {
    const { w } = this.maze;
    const v = (x + 0.5) % w;
    return (v < 0 ? v + w : v) - 0.5;
  }
}
