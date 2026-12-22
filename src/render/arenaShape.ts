// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * From grid cells to smooth outlines, and from outlines to geometry.
 *
 * A set of cells is traced into closed loops (outer edges and holes). A `Curve` is such a loop, pulled
 * inwards a little and with rounded corners; everything that follows a wall (cake sides, icing, neon
 * tubes, ribbons, cushions) is a profile swept along a curve.
 */
import * as THREE from 'three';

interface Corner { x: number; z: number; ax: number; az: number; bx: number; bz: number; convex: boolean }
export interface Loop { island: number; hole: boolean; corners: Corner[] }
export interface Islands { label: Int32Array; count: number; loops: Loop[] }

/** Traces the union of all cells for which `inside` is true. Diagonal neighbours do not connect. */
export function traceIslands(w: number, h: number, inside: (x: number, y: number) => boolean): Islands {
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && inside(x, y);
  const label = new Int32Array(w * h).fill(-1);
  let count = 0;
  for (let i = 0; i < w * h; i++) {
    if (label[i] >= 0 || !solid(i % w, (i / w) | 0)) continue;
    const todo = [i];
    label[i] = count;
    while (todo.length) {
      const c = todo.pop()!;
      const x = c % w, y = (c / w) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (solid(nx, ny) && label[ny * w + nx] < 0) { label[ny * w + nx] = count; todo.push(ny * w + nx); }
      }
    }
    count++;
  }

  // Unit edges with the solid side on the right hand, keyed by their start vertex.
  interface Edge { x: number; y: number; dx: number; dz: number; island: number; used: boolean }
  const from = new Map<number, Edge[]>();
  const key = (x: number, y: number) => y * (w + 1) + x;
  const edges: Edge[] = [];
  const add = (x: number, y: number, dx: number, dz: number, island: number) => {
    const e: Edge = { x, y, dx, dz, island, used: false };
    edges.push(e);
    const k = key(x, y);
    (from.get(k) ?? from.set(k, []).get(k)!).push(e);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!solid(x, y)) continue;
    const id = label[y * w + x];
    if (!solid(x, y - 1)) add(x, y, 1, 0, id);
    if (!solid(x + 1, y)) add(x + 1, y, 0, 1, id);
    if (!solid(x, y + 1)) add(x + 1, y + 1, -1, 0, id);
    if (!solid(x - 1, y)) add(x, y + 1, 0, -1, id);
  }
  const loops: Loop[] = [];
  for (const start of edges) {
    if (start.used) continue;
    const corners: Corner[] = [];
    let area = 0;
    let e = start;
    do {
      e.used = true;
      const x = e.x + e.dx, y = e.y + e.dz;
      area += e.x * y - x * e.y;
      const options = from.get(key(x, y))!.filter((o) => !o.used || o === start);
      // A right turn first: where two cells touch at a corner only, stay with the same cell.
      const next: Edge = options.find((o) => o.dx === -e.dz && o.dz === e.dx) ?? options[0];
      if (next.dx !== e.dx || next.dz !== e.dz) {
        corners.push({ x: x - 0.5, z: y - 0.5, ax: e.dx, az: e.dz, bx: next.dx, bz: next.dz, convex: next.dx === -e.dz && next.dz === e.dx });
      }
      e = next;
    } while (e !== start);
    loops.push({ island: start.island, hole: area < 0, corners });
  }
  return { label, count, loops };
}

export interface CurvePoint { x: number; z: number; nx: number; nz: number }
interface Piece { s: number; len: number; x: number; z: number; dx: number; dz: number; arc: null | { cx: number; cz: number; r: number; ux: number; uz: number; vx: number; vz: number; sign: number } }

/** A closed, smooth outline with arc length `length`. Normals point away from the solid side. */
export class Curve {
  readonly island: number;
  readonly hole: boolean;
  readonly length: number;
  private readonly pieces: Piece[] = [];

  constructor(loop: Loop, inset: number, convexRadius: number, concaveRadius: number) {
    this.island = loop.island;
    this.hole = loop.hole;
    let s = 0;
    const cs = loop.corners.map((c) => {
      const nax = -c.az, naz = c.ax, nbx = -c.bz, nbz = c.bx;       // inward normals before and after
      const qx = c.x + inset * (nax + nbx), qz = c.z + inset * (naz + nbz);
      const r = c.convex ? convexRadius : concaveRadius;
      const sign = c.convex ? -1 : 1;
      return {
        c, r, sign, nax, naz, nbx, nbz,
        cx: qx - sign * r * (nax + nbx), cz: qz - sign * r * (naz + nbz),
        sx: qx - r * c.ax, sz: qz - r * c.az, ex: qx + r * c.bx, ez: qz + r * c.bz,
      };
    });
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i], b = cs[(i + 1) % cs.length];
      const arcLen = a.r * Math.PI / 2;
      this.pieces.push({ s, len: arcLen, x: 0, z: 0, dx: 0, dz: 0, arc: { cx: a.cx, cz: a.cz, r: a.r, ux: a.nax, uz: a.naz, vx: a.nbx, vz: a.nbz, sign: a.sign } });
      s += arcLen;
      const len = Math.max(0, (b.sx - a.ex) * a.c.bx + (b.sz - a.ez) * a.c.bz);
      this.pieces.push({ s, len, x: a.ex, z: a.ez, dx: a.c.bx, dz: a.c.bz, arc: null });
      s += len;
    }
    this.length = s;
  }

  at(s: number, out: CurvePoint): CurvePoint {
    s = ((s % this.length) + this.length) % this.length;
    let lo = 0, hi = this.pieces.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.pieces[mid].s <= s) lo = mid; else hi = mid - 1;
    }
    const p = this.pieces[lo];
    const t = Math.min(p.len, s - p.s);
    if (p.arc) {
      const a = p.arc, th = t / a.r;
      const dx = a.ux * Math.cos(th) + a.vx * Math.sin(th), dz = a.uz * Math.cos(th) + a.vz * Math.sin(th);
      out.x = a.cx + a.sign * a.r * dx; out.z = a.cz + a.sign * a.r * dz;
      out.nx = -dx; out.nz = -dz;
    } else {
      out.x = p.x + p.dx * t; out.z = p.z + p.dz * t;
      out.nx = p.dz; out.nz = -p.dx;
    }
    return out;
  }

  /** Arc lengths to sample: every arc in `arcSegments` steps, straights in steps of at most `step`. */
  stops(arcSegments: number, step = Infinity): number[] {
    const out: number[] = [];
    for (const p of this.pieces) {
      if (p.len < 1e-6) continue;
      const n = p.arc ? arcSegments : Math.max(1, Math.ceil(p.len / step));
      for (let i = 0; i < n; i++) out.push(p.s + p.len * i / n);
    }
    return out;
  }
}

/** Colours are linear RGB triples. */
export type RGB = readonly [number, number, number];
export const rgb = (c: THREE.ColorRepresentation): RGB => { const k = new THREE.Color(c); return [k.r, k.g, k.b]; };
export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** One point of a profile: `e` is the distance inwards from the curve, `y` the height. */
export interface ProfilePoint { e: number; y: number; c?: RGB }

/** Collects triangles with position, colour and an optional `aSide` (arc length, height share) attribute. */
export class MeshBuilder {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly side: number[] = [];
  readonly index: number[] = [];
  private readonly up: number[] = [];

  get count(): number { return this.pos.length / 3; }

  vertex(x: number, y: number, z: number, c: RGB, u = 0, v = 0): number {
    this.pos.push(x, y, z); this.col.push(c[0], c[1], c[2]); this.side.push(u, v);
    return this.count - 1;
  }

  /** Sweeps a profile (outside bottom first) along a curve. Returns the first index of the last ring. */
  sweep(curve: Curve, stops: number[], rows: number, profile: (s: number, j: number) => ProfilePoint, color: RGB, closedProfile = false): number {
    const first = this.count;
    const p: CurvePoint = { x: 0, z: 0, nx: 0, nz: 0 };
    for (let j = 0; j < rows; j++) for (const s of stops) {
      curve.at(s, p);
      const q = profile(s, j);
      this.vertex(p.x - p.nx * q.e, q.y, p.z - p.nz * q.e, q.c ?? color, s, j / (rows - 1));
    }
    const n = stops.length;
    for (let j = 0; j < (closedProfile ? rows : rows - 1); j++) for (let i = 0; i < n; i++) {
      const k = (i + 1) % n, jj = (j + 1) % rows;
      const a = first + j * n + i, b = first + j * n + k, c = first + jj * n + k, d = first + jj * n + i;
      this.index.push(a, d, c, a, c, b);
    }
    return first + (rows - 1) * n;
  }

  /** Closes an island on top. `rings` are first index and length of its outer ring and holes. */
  cap(outer: { start: number; n: number }, holes: { start: number; n: number }[], color: RGB, y?: number): void {
    const take = (r: { start: number; n: number }) => {
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i < r.n; i++) pts.push(new THREE.Vector2(this.pos[(r.start + i) * 3], this.pos[(r.start + i) * 3 + 2]));
      return pts;
    };
    const contour = take(outer), inner = holes.map(take);
    const base = this.count;
    const all = [contour, ...inner].flat();
    const h = y ?? this.pos[outer.start * 3 + 1];
    for (const v of all) { this.up.push(this.vertex(v.x, h, v.y, color, 0, 2)); }
    for (const r of [outer, ...holes]) for (let i = 0; i < r.n; i++) this.up.push(r.start + i);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, inner)) {
      const A = all[a], B = all[b], C = all[c];
      const n = (B.y - A.y) * (C.x - A.x) - (B.x - A.x) * (C.y - A.y);
      if (n > 0) this.index.push(base + a, base + b, base + c); else this.index.push(base + a, base + c, base + b);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(this.side, 2));
    g.setIndex(this.index);
    g.computeVertexNormals();
    // The rim of a cap belongs to the flat top: no shading seam between bevel and lid.
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    for (const i of this.up) n.setXYZ(i, 0, 1, 0);
    return g;
  }
}

/** Curves of one island: the outer edge first, then its holes. */
export function curvesByIsland(isl: Islands, inset: number, convexRadius: number, concaveRadius: number): Curve[][] {
  const out: Curve[][] = Array.from({ length: isl.count }, () => []);
  for (const l of isl.loops) {
    const c = new Curve(l, inset, convexRadius, concaveRadius);
    if (l.hole) out[l.island].push(c); else out[l.island].unshift(c);
  }
  return out;
}

/** Sweeps one profile along every curve of every island and closes the top. */
export function sweepSolid(
  b: MeshBuilder, islands: Curve[][], stops: (c: Curve) => number[], rows: number,
  profile: (c: Curve, s: number, j: number) => ProfilePoint, color: (island: number) => RGB, capColor?: (island: number) => RGB,
): void {
  islands.forEach((curves, k) => {
    const rings = curves.map((c) => {
      const st = stops(c);
      return { start: b.sweep(c, st, rows, (s, j) => profile(c, s, j), color(k)), n: st.length };
    });
    if (rings.length) b.cap(rings[0], rings.slice(1), (capColor ?? color)(k));
  });
}

/** Two "colours" for the islands so that neighbours across a corridor differ wherever possible. */
export function twoTone(isl: Islands, w: number, h: number): Uint8Array {
  const near = Array.from({ length: isl.count }, () => new Map<number, number>());
  const size = new Int32Array(isl.count);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = isl.label[y * w + x];
    if (a < 0) continue;
    size[a]++;
    for (const [dx, dy] of [[2, 0], [0, 2], [1, 1], [-1, 1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= w || ny >= h) continue;
      const b = isl.label[ny * w + nx];
      if (b < 0 || b === a) continue;
      near[a].set(b, (near[a].get(b) ?? 0) + 1);
      near[b].set(a, (near[b].get(a) ?? 0) + 1);
    }
  }
  const tone = new Uint8Array(isl.count).fill(255);
  for (const i of [...size.keys()].sort((p, q) => size[q] - size[p])) {
    let zero = 0, one = 0;
    for (const [n, v] of near[i]) { if (tone[n] === 0) zero += v; else if (tone[n] === 1) one += v; }
    tone[i] = zero > one ? 1 : 0;
  }
  return tone;
}
