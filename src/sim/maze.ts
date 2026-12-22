// SPDX-License-Identifier: AGPL-3.0-or-later
/** Mazes: reading them from text, checking them, asking questions about them. */
import { DX, DY, Pellet, Tile, type Cell, type Maze } from '../core/types';
import { generateRows, mazeName } from './generator';
import { TOUR_MAZES } from './mazes';

/**
 * '#' wall, '.' pellet, 'o' party cake, 'm' macaron, ' ' bare floor, 'P' start, 'F' friend spot (with a
 * pellet), 'T' treat spot, 'G' nook, '-' nook door.
 */
export interface MazeDef { id: string; name: string; rows: string[] }

export const MAZE_W = 19;
export const MIN_H = 17;
export const MAX_H = 21;

/** Marks something the text does not contain; validateMaze reports it. */
const MISSING: Cell = { x: -1, y: -1 };

export function parseMaze(def: MazeDef): Maze {
  const h = def.rows.length;
  const w = def.rows[0]?.length ?? 0;
  const tiles = new Uint8Array(w * h).fill(Tile.Wall);
  const pellets = new Uint8Array(w * h);
  const starts: Cell[] = [];
  const friendSpots: Cell[] = [];
  const nook: Cell[] = [];
  const tunnels: number[] = [];
  let treatSpot = MISSING;
  let nookExit = MISSING;
  def.rows.forEach((row, y) => {
    if (row.length !== w) throw new Error(`maze ${def.id}: row ${y} has ${row.length} cells instead of ${w}`);
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const c = row[x]!;
      if (c === '#') continue;
      if (c === 'G') { tiles[i] = Tile.Nook; nook.push({ x, y }); continue; }
      if (c === '-') { tiles[i] = Tile.Door; nookExit = { x, y: y - 1 }; continue; }
      tiles[i] = Tile.Floor;
      switch (c) {
        case ' ': break;
        case '.': pellets[i] = Pellet.Sugar; break;
        case 'm': pellets[i] = Pellet.Macaron; break;
        case 'o': pellets[i] = Pellet.Cake; break;
        case 'F': pellets[i] = Pellet.Sugar; friendSpots.push({ x, y }); break;
        case 'P': starts.push({ x, y }); break;
        case 'T': treatSpot = { x, y }; break;
        default: throw new Error(`maze ${def.id}: unknown sign "${c}" at ${x}, ${y}`);
      }
    }
    if (w > 0 && tiles[y * w] === Tile.Floor && tiles[y * w + w - 1] === Tile.Floor) tunnels.push(y);
  });
  return {
    id: def.id, name: def.name, w, h, tiles, pellets,
    starts: [starts[0] ?? MISSING, starts[1] ?? MISSING],
    friendSpots, treatSpot, nook, nookExit, tunnels,
  };
}

/** Brings x back into the maze: the seam lies half a cell outside the first and the last column. */
export function wrapX(m: Maze, x: number): number {
  if (x < -0.5) return x + m.w;
  if (x >= m.w - 0.5) return x - m.w;
  return x;
}

/** Walkable for chibis. Takes whole cells; x may be one step outside, the tunnels wrap round. */
export function isOpen(m: Maze, x: number, y: number): boolean {
  if (y < 0 || y >= m.h) return false;
  return m.tiles[y * m.w + wrapX(m, x)] === Tile.Floor;
}

/** Steps from the given cells to every floor cell, -1 where nobody can go. */
export function distances(m: Maze, from: readonly Cell[], out = new Int16Array(m.w * m.h)): Int16Array {
  out.fill(-1);
  const queue: number[] = [];
  for (const c of from) {
    const i = c.y * m.w + c.x;
    if (isOpen(m, c.x, c.y) && out[i] === -1) { out[i] = 0; queue.push(i); }
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const x = i % m.w;
    const y = (i - x) / m.w;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d]!;
      const ny = y + DY[d]!;
      if (!isOpen(m, nx, ny)) continue;
      const n = ny * m.w + wrapX(m, nx);
      if (out[n] !== -1) continue;
      out[n] = out[i]! + 1;
      queue.push(n);
    }
  }
  return out;
}

/**
 * Cells that are the only way into a part of the maze. A loop behind such a cell is a dead end in
 * disguise: a gloomy at its mouth locks the player in.
 */
function bottlenecks(m: Maze): Cell[] {
  const n = m.w * m.h;
  const seen = new Int16Array(n);
  const low = new Int16Array(n);
  const found = new Set<number>();
  let count = 0;
  const visit = (i: number, from: number): void => {
    seen[i] = low[i] = ++count;
    const x = i % m.w;
    const y = (i - x) / m.w;
    let branches = 0;
    for (let d = 0; d < 4; d++) {
      if (!isOpen(m, x + DX[d]!, y + DY[d]!)) continue;
      const j = (y + DY[d]!) * m.w + wrapX(m, x + DX[d]!);
      if (j === from) continue;
      if (seen[j] === 0) {
        branches++;
        visit(j, i);
        low[i] = Math.min(low[i]!, low[j]!);
        if (from !== -1 && low[j]! >= seen[i]!) found.add(i);
      } else low[i] = Math.min(low[i]!, seen[j]!);
    }
    if (from === -1 && branches > 1) found.add(i);
  };
  visit(m.starts[0].y * m.w + m.starts[0].x, -1);
  return [...found].map((i) => ({ x: i % m.w, y: Math.floor(i / m.w) }));
}

/** Everything the rest of the game relies on. Returns the problems in words; [] means the maze is good. */
export function validateMaze(m: Maze): string[] {
  const bad: string[] = [];
  const { w, h } = m;
  const tile = (x: number, y: number): number => m.tiles[y * w + x]!;
  const at = (c: Cell): string => `${c.x}, ${c.y}`;
  if (w !== MAZE_W) bad.push(`must be ${MAZE_W} cells wide, is ${w}`);
  if (h < MIN_H || h > MAX_H) bad.push(`must be ${MIN_H} to ${MAX_H} rows high, is ${h}`);
  if (m.tiles.length !== w * h || m.pellets.length !== w * h) bad.push('tiles or pellets have the wrong length');
  if (bad.length > 0) return bad;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w >> 1; x++) {
      if (tile(x, y) !== tile(w - 1 - x, y)) bad.push(`not mirrored at ${x}, ${y}`);
    }
    const open = tile(0, y) === Tile.Floor;
    if (open !== m.tunnels.includes(y)) bad.push(`tunnel list is wrong for row ${y}`);
    if (!open && tile(0, y) !== Tile.Wall) bad.push(`border is not closed in row ${y}`);
    if (open && tile(1, y) !== Tile.Floor) bad.push(`tunnel in row ${y} leads nowhere`);
  }
  for (let x = 0; x < w; x++) {
    if (tile(x, 0) !== Tile.Wall || tile(x, h - 1) !== Tile.Wall) bad.push(`border is not closed in column ${x}`);
  }

  let floor = 0;
  let cakes = 0;
  const cakeCorners = new Set<number>();
  const corner = (c: Cell): number => (c.x * 2 < w - 1 ? 0 : 1) + (c.y * 2 < h - 1 ? 0 : 2);
  const dist = distances(m, [m.starts[0]]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (tile(x, y) !== Tile.Floor) {
        if (m.pellets[i] !== Pellet.None) bad.push(`pellet inside a wall at ${x}, ${y}`);
        continue;
      }
      floor++;
      if (dist[i] === -1) bad.push(`cannot be reached: ${x}, ${y}`);
      let ways = 0;
      for (let d = 0; d < 4; d++) if (isOpen(m, x + DX[d]!, y + DY[d]!)) ways++;
      if (ways < 2) bad.push(`dead end at ${x}, ${y}`);
      // the wrapped neighbour counts too: two tunnels in neighbouring rows would make a square at the seam
      if (isOpen(m, x + 1, y) && isOpen(m, x, y + 1) && isOpen(m, x + 1, y + 1)) bad.push(`open 2 x 2 block at ${x}, ${y}`);
      if (m.pellets[i] === Pellet.Cake) { cakes++; cakeCorners.add(corner({ x, y })); }
    }
  }
  if (isOpen(m, m.starts[0].x, m.starts[0].y)) for (const c of bottlenecks(m)) bad.push(`the only way into a part of the maze: ${at(c)}`);
  if (floor < 90) bad.push(`only ${floor} floor cells`);
  if (cakes !== 4 || cakeCorners.size !== 4) bad.push('needs four party cakes, one near each corner');

  const [a, b] = m.starts;
  if (!isOpen(m, a.x, a.y) || !isOpen(m, b.x, b.y) || (a.x === b.x && a.y === b.y)) bad.push('needs two starts');
  if (!isOpen(m, m.treatSpot.x, m.treatSpot.y)) bad.push('needs a treat spot');
  if (m.friendSpots.length < 6) bad.push(`needs at least 6 friend spots, has ${m.friendSpots.length}`);
  if (m.friendSpots.some((c) => !isOpen(m, c.x, c.y))) bad.push('a friend spot is inside a wall');
  if (new Set(m.friendSpots.map(corner)).size < 4) bad.push('friend spots are not spread over the maze');
  for (const c of m.friendSpots) {
    if (dist[c.y * w + c.x]! < 4) bad.push(`friend spot too close to the start at ${at(c)}`);
  }

  const { nook, nookExit } = m;
  const doorY = nookExit.y + 1;
  if (nook.length === 0 || nookExit.x < 0) return [...bad, 'needs a nook with a door'];
  if (m.tiles.reduce((n, t) => n + (t === Tile.Door ? 1 : 0), 0) !== 1) bad.push('needs exactly one nook door');
  if (!isOpen(m, nookExit.x, nookExit.y)) bad.push('the nook door must open upwards onto the floor');
  if (Math.abs(nookExit.x - (w - 1) / 2) > 1 || Math.abs(doorY + 1 - (h - 1) / 2) > 3) bad.push('the nook must be near the middle');
  // gloomies walk sideways to the door column, then up
  const under = nook.find((c) => c.x === nookExit.x && c.y === doorY + 1);
  if (!under) bad.push('there must be a nook cell under the door');
  else {
    for (const c of nook) {
      for (let x = Math.min(c.x, under.x); x <= Math.max(c.x, under.x); x++) {
        if (c.y !== under.y || tile(x, c.y) !== Tile.Nook) { bad.push(`gloomies cannot leave from ${at(c)}`); break; }
      }
    }
  }
  for (const c of nook) {
    for (let d = 0; d < 4; d++) {
      if (tile(c.x + DX[d]!, c.y + DY[d]!) === Tile.Floor) bad.push(`the nook is open to chibis at ${at(c)}`);
    }
  }
  return bad;
}

/** A new maze for every seed; the same seed gives the same maze. It always passes validateMaze. */
export function generateMaze(seed: number): Maze {
  const id = `gen-${Math.floor(seed) >>> 0}`;
  const name = mazeName(seed);
  for (let attempt = 0; attempt < 40; attempt++) {
    const rows = generateRows(seed, attempt);
    if (!rows) continue;
    const m = parseMaze({ id, name, rows });
    if (validateMaze(m).length === 0) return m;
  }
  // not seen in thousands of seeds, but a party must never fail to start
  return parseMaze({ id, name, rows: TOUR_MAZES[0]!.rows });
}
