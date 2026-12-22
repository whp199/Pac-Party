// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Draws mazes for the endless and the cozy party.
 *
 * Only the left half is drawn, on a lattice of 5 x R nodes two cells apart; the fifth column is the
 * middle of the maze and shared by both halves. Corridors on a lattice are always one cell wide and can
 * never form open squares, so what is left to do is to connect everything and to get rid of dead ends.
 */
import { Rng, mixSeed } from './rng';

const W = 19;
const COLS = 5;
const MID = COLS - 1;
/** How many drawings compete per seed; the prettiest wins. */
const CANDIDATES = 5;

/** Lattice of the left half: which nodes exist and which neighbours are joined. */
interface Lattice {
  rows: number;
  nook: number;
  node: Uint8Array;
  /** Edge from a node to its right neighbour, and to the one below. */
  right: Uint8Array;
  down: Uint8Array;
  tunnel: Uint8Array;
}

const at = (r: number, c: number): number => r * COLS + c;

function degree(l: Lattice, r: number, c: number): number {
  const i = at(r, c);
  let n = 0;
  // whatever leaves the middle column to the left also leaves it to the right
  if (c > 0 && l.right[i - 1]) n += c === MID ? 2 : 1;
  if (c < MID && l.right[i]) n++;
  if (r > 0 && l.down[i - COLS]) n++;
  if (l.down[i]) n++;
  if (c === 0 && l.tunnel[r]) n++;
  return n;
}

interface Edge { a: number; b: number; list: 'right' | 'down'; i: number; weight: number }

function draw(rng: Rng): Lattice | null {
  const rows = 8 + rng.int(3);
  const nook = Math.floor(rows / 2) - 1 + (rows > 8 ? rng.int(2) : 0);
  const n = rows * COLS;
  const l: Lattice = {
    rows, nook, node: new Uint8Array(n).fill(1), right: new Uint8Array(n), down: new Uint8Array(n), tunnel: new Uint8Array(rows),
  };
  l.node[at(nook, MID)] = l.node[at(nook, MID - 1)] = 0;

  // a few missing nodes give thick, cake-like blocks between the corridors
  const keep = new Set([at(nook - 1, MID), at(nook - 1, MID - 1), at(nook + 1, MID), at(nook + 1, MID - 1), at(rows - 1, MID), at(rows - 1, MID - 1), at(1, 0), at(rows - 2, 0)]);
  for (let k = rng.int(5); k > 0; k--) {
    const i = rng.int(n);
    if (!keep.has(i)) l.node[i] = 0;
  }
  const tunnels = rng.pick([1, 1, 1, 2, 2, 0]);
  for (let k = 0; k < tunnels; k++) {
    const r = tunnels === 1 ? nook - 1 + rng.int(3) : k === 0 ? 1 + rng.int(nook - 1) : nook + 1 + rng.int(rows - nook - 2);
    if (l.node[at(r, 0)]) l.tunnel[r] = 1;
  }

  // a random spanning tree; the bias decides between long lanes and tall alleys
  const bias = 0.35 + rng.next() * 1.3;
  const edges: Edge[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = at(r, c);
      if (!l.node[i]) continue;
      if (c < MID && l.node[i + 1]) edges.push({ a: i, b: i + 1, list: 'right', i, weight: rng.next() * bias });
      if (r + 1 < rows && l.node[i + COLS]) edges.push({ a: i, b: i + COLS, list: 'down', i, weight: rng.next() });
    }
  }
  // the way out of the nook, the lane under it and the lane where the players start
  for (const r of [nook - 1, nook + 1, rows - 1]) edges.find((e) => e.list === 'right' && e.i === at(r, MID - 1))!.weight = -1;
  edges.sort((p, q) => p.weight - q.weight);
  const root = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]!]!; return i; };
  const spare: Edge[] = [];
  let parts = l.node.reduce((s, v) => s + v, 0);
  for (const e of edges) {
    const a = find(e.a);
    const b = find(e.b);
    if (a === b) { spare.push(e); continue; }
    root[a] = b;
    l[e.list][e.i] = 1;
    parts--;
  }
  if (parts !== 1) return null;

  // join dead ends to a neighbour, best of all to another dead end
  const isEnd = (i: number): boolean => degree(l, Math.floor(i / COLS), i % COLS) < 2;
  rng.shuffle(spare);
  for (const both of [true, false]) {
    for (const e of spare) {
      const a = isEnd(e.a);
      const b = isEnd(e.b);
      if (both ? a && b : a || b) l[e.list][e.i] = 1;
    }
  }
  for (let i = 0; i < n; i++) if (l.node[i] && isEnd(i)) return null;
  const extra = rng.next() * 0.22;
  for (const e of spare) if (rng.chance(extra)) l[e.list][e.i] = 1;
  return l;
}

function paint(l: Lattice): string[][] {
  const h = l.rows * 2 + 1;
  const g = Array.from({ length: h }, () => Array.from({ length: W }, () => '#'));
  const open = (x: number, y: number): void => { g[y]![x] = g[y]![W - 1 - x] = '.'; };
  for (let r = 0; r < l.rows; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = at(r, c);
      if (!l.node[i]) continue;
      open(1 + 2 * c, 1 + 2 * r);
      if (l.right[i]) open(2 + 2 * c, 1 + 2 * r);
      if (l.down[i]) open(1 + 2 * c, 2 + 2 * r);
    }
    if (l.tunnel[r]) g[1 + 2 * r]![0] = g[1 + 2 * r]![W - 1] = ' ';
  }
  const y = 2 * l.nook;
  g[y]![9] = '-';
  for (let x = 7; x <= 11; x++) g[y + 1]![x] = 'G';
  return g;
}

/** Lower is prettier: neither a bare grid of pillars nor one endless snake, and no lane without a corner. */
function ugliness(g: string[][]): number {
  const h = g.length;
  const open = (x: number, y: number): boolean => g[y]![(x + W) % W] === '.' || g[y]![(x + W) % W] === ' ';
  let junctions = 0;
  let pillars = 0;
  let straight = 0;
  for (let y = 1; y < h - 1; y++) {
    let run = 0;
    for (let x = 0; x < W; x++) {
      const n = (open(x - 1, y) ? 1 : 0) + (open(x + 1, y) ? 1 : 0) + (open(x, y - 1) ? 1 : 0) + (open(x, y + 1) ? 1 : 0);
      if (open(x, y)) {
        run++;
        if (n > 2) junctions++;
      } else {
        run = 0;
        if (x > 0 && x < W - 1 && n === 4) pillars++;
      }
      if (run > 13) straight++;
    }
  }
  return Math.abs(junctions - 28) * 0.7 + Math.max(0, pillars - 2) * 2 + straight * 0.5;
}

/** Puts start, treat, cakes, friends and macarons on the finished corridors. */
function furnish(g: string[][], nook: number, rng: Rng): boolean {
  const h = g.length;
  const free = (x: number, y: number): boolean => g[y]![x] === '.';
  const both = (x: number, y: number, c: string): void => { g[y]![x] = g[y]![W - 1 - x] = c; };
  both(8, h - 2, 'P');
  g[h - 2]![9] = ' ';
  const treatY = 2 * nook + 3;
  g[treatY]![9] = 'T';
  for (const top of [true, false]) {
    let best: [number, number] | null = null;
    let bestD = 99;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < 6; x++) {
        const d = x - 1 + Math.abs(y - (top ? 3 : h - 4));
        if (free(x, y) && d < bestD) { bestD = d; best = [x, y]; }
      }
    }
    if (!best || bestD > 4) return false;
    both(best[0], best[1], 'o');
  }
  // friends stand as far from the players and from each other as possible
  const placed: [number, number][] = [[8, h - 2]];
  const lane: [number, number][] = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < 9; x++) if (free(x, y)) lane.push([x, y]);
  const far = (count: number, sign: string): boolean => {
    for (let k = 0; k < count; k++) {
      let best: [number, number] | null = null;
      let bestD = 0;
      for (const [x, y] of lane) {
        if (!free(x, y)) continue;
        let d = 99;
        for (const [px, py] of placed) d = Math.min(d, Math.hypot(px - x, py - y));
        d += rng.next() * 1.2;
        if (d > bestD) { bestD = d; best = [x, y]; }
      }
      if (!best || (k === 0 && bestD < 4)) return false;
      placed.push(best);
      both(best[0], best[1], sign);
    }
    return true;
  };
  return far(4, 'F') && far(2 + rng.int(2), 'm');
}

/** One drawing in text form, or null when this attempt did not work out. */
export function generateRows(seed: number, attempt: number): string[] | null {
  const rng = new Rng(mixSeed(seed, attempt));
  let best: string[][] | null = null;
  let nook = 0;
  let bestScore = Infinity;
  for (let k = 0; k < CANDIDATES; k++) {
    const l = draw(rng);
    if (!l) continue;
    const g = paint(l);
    const score = ugliness(g);
    if (score < bestScore) { bestScore = score; best = g; nook = l.nook; }
  }
  if (!best || !furnish(best, nook, rng)) return null;
  return best.map((row) => row.join(''));
}

const FIRST = ['Sprinkle', 'Marzipan', 'Caramel', 'Vanilla', 'Cherry', 'Nougat', 'Biscuit', 'Honey', 'Peach', 'Cocoa', 'Sherbet', 'Toffee', 'Plum', 'Mochi', 'Waffle', 'Cinnamon'];
const SECOND = ['Corner', 'Lane', 'Garden', 'Square', 'Alley', 'Bend', 'Parade', 'Arcade', 'Steps', 'Terrace', 'Promenade', 'Crossing'];

export function mazeName(seed: number): string {
  const rng = new Rng(mixSeed(seed, 977));
  return `${rng.pick(FIRST)} ${rng.pick(SECOND)}`;
}
