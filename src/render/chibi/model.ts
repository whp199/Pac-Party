// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Sculpting tools of the chibi kit. A ModelBuilder collects hair locks, accessories, arms and feet of
 * one character in a single geometry. Coordinates are R units (body radius = 1, body centre = origin,
 * +Z = the way she looks, +X = right as seen by somebody who looks at her face).
 */
import * as THREE from 'three';
import { BODY } from './shaders';

export type V3 = THREE.Vector3;
export const v = (x: number, y: number, z: number): V3 => new THREE.Vector3(x, y, z);
const RAD = Math.PI / 180;

/** Point on the body: azimuth (0 front, 90 right of the picture, 180 back), elevation, distance. */
export function sph(az: number, el: number, r = 1): V3 {
  const c = Math.cos(el * RAD);
  return v(r * c * Math.sin(az * RAD) * BODY.x, r * Math.sin(el * RAD) * BODY.y, r * c * Math.cos(az * RAD) * BODY.z);
}

/** Point of the body surface that is seen at (x, y) from the front. */
export function front(x: number, y: number, r = 1): V3 {
  return v(x * r, y * r, Math.sqrt(Math.max(0, 1 - (x / BODY.x) ** 2 - (y / BODY.y) ** 2)) * r);
}

/** Local frame: z along `normal`, y as far up as possible, then turned by `roll` degrees. */
export function frame(at: V3, normal: V3, roll = 0): THREE.Matrix4 {
  const z = normal.clone().normalize();
  const x = v(0, 1, 0).cross(z);
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
  x.normalize();
  const y = z.clone().cross(x);
  return new THREE.Matrix4().makeBasis(x, y, z).multiply(new THREE.Matrix4().makeRotationZ(roll * RAD)).setPosition(at);
}

/** Builds a part on both sides of the head: `make` gets a function that mirrors points, and the side. */
export function both(make: (m: (p: V3) => V3, side: 1 | -1) => void): void {
  make((p) => p, 1);
  make((p) => v(-p.x, p.y, p.z), -1);
}

/** plain: smooth and sugary. hair: strands and ring of light. scalp: the same for wide shells. */
export type SurfaceKind = 'plain' | 'hair' | 'stripes' | 'knit' | 'scalp';
const KIND: Record<SurfaceKind, number> = { plain: 0, hair: 1, stripes: 2, knit: 3, scalp: 4 };
export type Bone = 'head' | 'arm' | 'foot' | 'jaw' | 'ray';
const BONE: Record<Bone, number> = { head: 0, arm: 1, foot: 2, jaw: 3, ray: 4 };

/** Looks and motion of a part. */
export interface Look {
  color: string;
  /** Colours at the root and at the tip; default: `color`. */
  root?: string;
  tip?: string;
  /** Hair: the ring of light. Stripes and knit: the second colour. */
  hi?: string;
  kind?: SurfaceKind;
  /** Hair: how clearly single strands are drawn, 0..1, default 0.6. */
  strands?: number;
  /** Stripes and knit: number of colour pairs along the part. */
  count?: number;
  /** Sugary highlight of plain parts, 0..1. */
  gloss?: number;
  /** Light of its own, 0..1 (neon ribbons, light dots). */
  glow?: number;
  bone?: Bone;
  /** What the part turns about. Default: the root of a lock, else the middle of the part. */
  pivot?: V3;
  /** Bend at the tip: 0 stiff .. 1 trails freely. Jaw: how far it follows, default 1. */
  sway?: number;
  /** Where along the part the bend starts, 0..1. */
  swayFrom?: number;
  /** Ribbons: size of the travelling wave at the tip. */
  wave?: number;
  phase?: number;
  /** Width of the ink line, 1 = normal, 0 = none. */
  ink?: number;
}

export interface LockShape {
  /** Half the width at the widest place. */
  w: number;
  /** Half width at the root and at the tip as a fraction of `w`. tip 0 = pointed. */
  root?: number;
  tip?: number;
  /** Where it is widest, 0..1. */
  belly?: number;
  /** Thickness as a fraction of the width. */
  thick?: number;
  /** 1.2 = long thin point, 1.7 = leaf, 3 = full until shortly before the tip. */
  taper?: number;
  /** Closes like a fingertip instead of a point. */
  round?: boolean;
  segs?: number;
  /** Corners of the cross-section, default 6. */
  sides?: number;
  /** Cross-section round on all sides (arms, stems) instead of flat towards the head. */
  full?: boolean;
  /** Direction the flat side faces. Default: away from the middle of the head. */
  out?: V3 | ((p: V3) => V3);
}

const tmpColor = new THREE.Color();

function facing(p: V3): V3 {
  return v(p.x, Math.max(0, p.y), p.z);
}

export class ModelBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private col: number[] = [];
  private hi: number[] = [];
  private surf: number[] = [];
  private root: number[] = [];
  private swayA: number[] = [];
  private index: number[] = [];
  private seed = 1;

  /**
   * Skins rings of points. Every ring has the same number of points; `capA` / `capB` close the ends in
   * a point. `across` gives -1..1 around a ring, `along` 0..1 for each ring.
   */
  skin(rings: V3[][], look: Look, o: { capA?: V3; capB?: V3; open?: boolean; across?: (j: number) => number; along?: (i: number) => number; pivots?: V3[] } = {}): void {
    const base = this.pos.length / 3;
    const m = rings[0].length;
    const pts: V3[] = rings.flat();
    const alongOf = o.along ?? ((i: number) => i / Math.max(1, rings.length - 1));
    const acrossOf = o.across ?? ((j: number) => Math.cos((j / m) * Math.PI * 2));
    const vs: number[] = [];
    const us: number[] = [];
    rings.forEach((r, i) => r.forEach((_, j) => { vs.push(alongOf(i)); us.push(acrossOf(j)); }));
    const tris: number[] = [];
    const around = o.open ? m - 1 : m;
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < around; j++) {
        const a = i * m + j, b = i * m + ((j + 1) % m), c = (i + 1) * m + j, d = (i + 1) * m + ((j + 1) % m);
        tris.push(a, b, c, b, d, c);
      }
    }
    if (o.capA) {
      const k = pts.push(o.capA) - 1; vs.push(0); us.push(0);
      for (let j = 0; j < around; j++) tris.push(k, (j + 1) % m, j);
    }
    if (o.capB) {
      const k = pts.push(o.capB) - 1; vs.push(1); us.push(0);
      const s = (rings.length - 1) * m;
      for (let j = 0; j < around; j++) tris.push(k, s + j, s + ((j + 1) % m));
    }
    // outward faces, whatever the order of the points was
    const mid = v(0, 0, 0);
    for (const p of pts) mid.addScaledVector(p, 1 / pts.length);
    const ab = v(0, 0, 0), ac = v(0, 0, 0), q = v(0, 0, 0);
    let vol = 0;
    for (let i = 0; i < tris.length; i += 3) {
      ab.subVectors(pts[tris[i + 1]], pts[tris[i]]); ac.subVectors(pts[tris[i + 2]], pts[tris[i]]);
      vol += ab.cross(ac).dot(q.subVectors(pts[tris[i]], mid));
    }
    if (vol < 0) for (let i = 0; i < tris.length; i += 3) { const x = tris[i + 1]; tris[i + 1] = tris[i + 2]; tris[i + 2] = x; }
    // points at the same place share one normal, so that the ink hull never tears at a seam
    const shared = new Map<string, V3>();
    const ns = pts.map((p) => {
      const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
      let n = shared.get(key);
      if (!n) shared.set(key, (n = v(0, 0, 0)));
      return n;
    });
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]];
      ab.subVectors(pts[b], pts[a]); ac.subVectors(pts[c], pts[a]);
      ab.cross(ac);
      ns[a].add(ab); ns[b].add(ab); ns[c].add(ab);
    }
    for (let i = 0; i < pts.length; i++) {
      const pivot = o.pivots?.[Math.min(rings.length - 1, Math.floor(i / m))];
      this.vertex(pts[i], ns[i].lengthSq() > 0 ? q.copy(ns[i]).normalize() : q.set(0, 1, 0), us[i], vs[i], look, look.pivot ?? pivot ?? mid);
    }
    for (const t of tris) this.index.push(base + t);
    this.seed++;
  }

  private vertex(p: V3, n: V3, across: number, along: number, l: Look, pivot: V3): void {
    const kind = l.kind ?? 'plain';
    this.pos.push(p.x, p.y, p.z);
    this.nrm.push(n.x, n.y, n.z);
    // root colour in the first third, tip colour in the last half
    const c = tmpColor.set(l.color);
    const a = Math.max(0, 1 - along / 0.35), b = Math.max(0, (along - 0.5) / 0.5);
    if (l.root && a > 0) c.lerp(new THREE.Color(l.root), a);
    if (l.tip && b > 0) c.lerp(new THREE.Color(l.tip), b);
    this.col.push(c.r, c.g, c.b);
    c.set(l.hi ?? '#ffffff');
    // the fraction carries the strands of hair
    this.hi.push(c.r, c.g, c.b, KIND[kind] + (kind === 'hair' || kind === 'scalp' ? 0.4 * (l.strands ?? 0.6) : 0));
    this.surf.push(kind === 'plain' ? (l.gloss ?? 0.35) : across, along, kind === 'stripes' || kind === 'knit' ? (l.count ?? 4) : ((this.seed * 0.618034) % 1), l.glow ?? 0);
    this.root.push(pivot.x, pivot.y, pivot.z, BONE[l.bone ?? 'head']);
    const bone = l.bone ?? 'head';
    const from = l.swayFrom ?? 0;
    const w = bone === 'jaw' || bone === 'ray' ? (l.sway ?? 1) : (l.sway ?? 0) * Math.max(0, (along - from) / (1 - from)) ** 1.25;
    this.swayA.push(w, l.phase ?? (this.seed * 2.39996) % 6.283, (l.wave ?? 0) * along * along, l.ink ?? 1);
  }

  /** A tapering, slightly flattened lock along a smooth curve through `path` (root first). */
  lock(path: V3[], s: LockShape, look: Look): void {
    const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
    const segs = s.segs ?? 9, sides = s.sides ?? 6;
    const rootW = s.root ?? 0.55, belly = s.belly ?? 0.35, tip = s.tip ?? 0, taper = s.taper ?? 1.7, thick = s.thick ?? 0.36;
    const rings: V3[][] = [];
    const vs: number[] = [];
    // round on the outside; the side towards the head is a single flat ridge that nobody sees
    const section: [number, number][] = s.full
      ? Array.from({ length: sides }, (_, j) => [Math.cos((j / sides) * Math.PI * 2), Math.sin((j / sides) * Math.PI * 2)])
      : [...Array.from({ length: sides - 1 }, (_, j): [number, number] => [Math.cos((j / (sides - 2)) * Math.PI), Math.sin((j / (sides - 2)) * Math.PI)]), [0, -0.6]];
    const outFn = typeof s.out === 'function' ? s.out : s.out ? () => s.out as V3 : facing;
    for (let i = 0; i < segs; i++) {
      // rings crowd towards a round end, where the outline curves most
      const q = i / (segs - 1);
      const t = s.round ? 0.985 * (1 - (1 - q) ** 1.6) : (0.965 + 0.025 * tip) * (1 - (1 - q) ** 1.45);
      const x = Math.max(0, (t - belly) / (1 - belly));
      const k = t < belly ? rootW + (1 - rootW) * Math.sin((Math.PI / 2) * (t / belly))
        : s.round ? Math.sqrt(Math.max(0, 1 - x ** (taper * 1.6))) * (1 - (1 - (tip || 0.75)) * x) : tip + (1 - tip) * (1 - x ** taper);
      const p = curve.getPointAt(t), tan = curve.getTangentAt(t);
      const n = outFn(p).clone();
      n.addScaledVector(tan, -n.dot(tan)).normalize();
      const side = tan.clone().cross(n);
      const w = s.w * k, h = Math.max(0.018, w * thick);
      rings.push(section.map(([x0, y0]) => p.clone().addScaledVector(side, x0 * w).addScaledVector(n, y0 * h)));
      vs.push(t);
    }
    this.skin(rings, { kind: 'hair', pivot: path[0].clone(), ...look }, { capA: curve.getPointAt(0), capB: curve.getPointAt(1), along: (i) => vs[i], across: (j) => section[j][0] });
  }

  /**
   * Hair shell around the head from the crown down to `hairline(az)` degrees elevation. `range` limits
   * it to a part of the circle, for hair in two colours.
   */
  scalp(hairline: (az: number) => number, look: Look, o: { r?: number; azSegs?: number; elSegs?: number; range?: [number, number] } = {}): void {
    const { r = 1.04, azSegs = 32, elSegs = 5, range: [from, to] = [-180, 180] } = o;
    const rings: V3[][] = [];
    for (let i = 1; i <= elSegs + 1; i++) {
      const ring: V3[] = [];
      const tuck = i > elSegs;
      for (let j = 0; j <= azSegs; j++) {
        const az = from + (j / azSegs) * (to - from);
        const end = hairline(az);
        ring.push(tuck ? sph(az, end, 0.97) : sph(az, 90 - (90 - end) * (i / elSegs), r));
      }
      rings.push(ring);
    }
    this.skin(rings, { kind: 'scalp', ...look }, { capA: sph(0, 90, r), open: true, across: (j) => ((from + (j / azSegs) * (to - from)) / 40) });
  }

  /** Ellipsoid; `m` places it. */
  ball(at: V3, radii: V3 | number, look: Look, m?: THREE.Matrix4, segs = 12, rows = 7): void {
    const r = typeof radii === 'number' ? v(radii, radii, radii) : radii;
    const place = (p: V3) => (m ? p.applyMatrix4(m) : p).add(at);
    const rings: V3[][] = [];
    for (let i = 1; i < rows; i++) {
      const a = (i / rows) * Math.PI;
      rings.push(Array.from({ length: segs }, (_, j) => {
        const b = (j / segs) * Math.PI * 2;
        return place(v(Math.sin(a) * Math.cos(b) * r.x, Math.cos(a) * r.y, Math.sin(a) * Math.sin(b) * r.z));
      }));
    }
    this.skin(rings, look, { capA: place(v(0, r.y, 0)), capB: place(v(0, -r.y, 0)), along: (i) => (i + 1) / rows });
  }

  /** Turned shape: `profile` is a list of [radius, height] from bottom to top; `bend` may deform it. */
  lathe(profile: [number, number][], look: Look, m: THREE.Matrix4, segs = 24, bend?: (p: V3) => void): void {
    const place = (p: V3) => { bend?.(p); return p.applyMatrix4(m); };
    const rings = profile.filter(([r]) => r > 0).map(([r, y]) => Array.from({ length: segs }, (_, j) => {
      const b = (j / segs) * Math.PI * 2;
      return place(v(Math.cos(b) * r, y, Math.sin(b) * r));
    }));
    const first = profile[0], last = profile[profile.length - 1];
    this.skin(rings, look, { capA: first[0] === 0 ? place(v(0, first[1], 0)) : undefined, capB: last[0] === 0 ? place(v(0, last[1], 0)) : undefined });
  }

  /** Round cord along a curve. `closed` makes a ring. Each piece turns about its own middle. */
  cord(path: V3[], radius: number | ((t: number) => number), look: Look, o: { closed?: boolean; segs?: number; sides?: number; flat?: number } = {}): void {
    const curve = new THREE.CatmullRomCurve3(path, o.closed ?? false, 'centripetal');
    const segs = o.segs ?? 24, sides = o.sides ?? 7, flat = o.flat ?? 1;
    const rings: V3[][] = [];
    const pivots: V3[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = curve.getPointAt(t), tan = curve.getTangentAt(t);
      const out = facing(p); out.addScaledVector(tan, -out.dot(tan)).normalize();
      const side = tan.clone().cross(out);
      const r = typeof radius === 'number' ? radius : radius(t);
      rings.push(Array.from({ length: sides }, (_, j) => {
        const a = (j / sides) * Math.PI * 2;
        return p.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(out, Math.sin(a) * r * flat);
      }));
      pivots.push(p);
    }
    this.skin(rings, look, { pivots, along: (i) => i / segs, capA: o.closed ? undefined : curve.getPointAt(0), capB: o.closed ? undefined : curve.getPointAt(1) });
  }

  /** Flat coloured shape (a badge print, a petal) in the plane z = `z` of `m`. No ink line. */
  plate(outline: [number, number][], look: Look, m: THREE.Matrix4, z = 0): void {
    const base = this.pos.length / 3;
    const pts = outline.map(([x, y]) => new THREE.Vector2(x, y));
    if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
    const n = v(0, 0, 1).transformDirection(m);
    const pivot = look.pivot ?? v(0, 0, z).applyMatrix4(m);
    for (const p of pts) this.vertex(v(p.x, p.y, z).applyMatrix4(m), n, 0, 0, { gloss: 0, ink: 0, ...look }, pivot);
    for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) this.index.push(base + t[0], base + t[1], base + t[2]);
    this.seed++;
  }

  /**
   * Ribbon bow in the frame `m` (knot at its origin, facing +z): two loops, a knot, two tails.
   * `size` is the distance from the knot to the end of a loop.
   */
  bow(m: THREE.Matrix4, size: number, look: Look, o: { tails?: number; spread?: number; plump?: number; knot?: Look } = {}): void {
    const at = (x: number, y: number, z: number) => v(x * size, y * size, z * size).applyMatrix4(m);
    const out = v(0, 0, 1).transformDirection(m);
    const pivot = look.pivot ?? at(0, 0, 0);
    const l: Look = { kind: 'plain', ...look, pivot };
    const tails = o.tails ?? 0.95, spread = o.spread ?? 0.42, plump = o.plump ?? 0.5;
    for (const s of [-1, 1]) {
      if (tails > 0) {
        this.lock([at(0, -0.04, 0), at(s * spread * 0.6, -0.5 * tails, 0.03), at(s * spread * 1.25, -tails, 0.02)], { w: size * 0.24, root: 0.3, belly: 0.9, tip: 0.9, thick: 0.24, out, segs: 5 }, l);
      }
      this.lock([at(s * 0.02, 0, 0.06), at(s * 0.5, 0.1, 0.14), at(s, 0.08, 0.04)], { w: size * 0.44, root: 0.26, belly: 0.72, tip: 0.86, round: true, taper: 3, thick: plump, out, segs: 8, sides: 6 }, l);
    }
    this.ball(at(0, 0, 0.12), size * 0.19, { ...l, ...o.knot, pivot }, new THREE.Matrix4().extractRotation(m).scale(v(0.95, 1.1, 0.9)), 8, 6);
  }

  /** Two stubby arms: hand and sleeve, with an optional cuff. */
  arms(o: { sleeve: Look; hand: Look; cuff?: Look; at?: V3; length?: number; r?: number; droop?: number }): void {
    const at = o.at ?? v(0.86, -0.24, 0.14), len = o.length ?? 0.42, r = o.r ?? 0.135, droop = (o.droop ?? 38) * RAD;
    for (const s of [-1, 1]) {
      const pivot = v(at.x * s, at.y, at.z);
      const dir = v(Math.cos(droop) * s, -Math.sin(droop), 0.12).normalize();
      const p = (d: number) => pivot.clone().addScaledVector(dir, d);
      const shape = { thick: 1, full: true, out: v(0, 0, 1), sides: 8 };
      const bone = { bone: 'arm' as const, pivot };
      this.lock([p(len * 0.5), p(len * 0.8), p(len + r * 0.45)], { w: r * 0.92, root: 0.9, belly: 0.4, round: true, tip: 0.9, segs: 6, ...shape }, { kind: 'plain', gloss: 0, ...o.hand, ...bone });
      this.lock([p(-0.04), p(len * 0.3), p(len * 0.66)], { w: r * 1.12, root: 0.95, belly: 0.55, tip: 0.96, segs: 3, ...shape }, { kind: 'plain', gloss: 0, ...o.sleeve, ...bone });
      if (o.cuff) this.lock([p(len * 0.52), p(len * 0.62), p(len * 0.74)], { w: r * 1.2, root: 0.96, belly: 0.5, tip: 0.97, segs: 3, ...shape }, { kind: 'plain', gloss: 0, ...o.cuff, ...bone });
    }
  }

  /** Two little feet: ankle and shoe. The soles stand on the ground at y = -1.1. */
  feet(o: { leg: Look; shoe: Look; at?: V3; size?: number; toe?: Look }): void {
    const at = o.at ?? v(0.36, -0.98, 0.1), k = o.size ?? 1;
    for (const s of [-1, 1]) {
      const pivot = v(at.x * s, at.y + 0.16, at.z);
      const bone = { bone: 'foot' as const, pivot };
      this.ball(v(at.x * s, at.y + 0.07, at.z - 0.03), v(0.155 * k, 0.17, 0.155 * k), { gloss: 0, ...o.leg, ...bone }, undefined, 8, 5);
      this.ball(v(at.x * s * 1.03, at.y - 0.03, at.z + 0.05), v(0.185 * k, 0.1, 0.235 * k), { gloss: 0.4, ...o.shoe, ...bone }, undefined, 10, 5);
      if (o.toe) this.ball(v(at.x * s * 1.03, at.y - 0.02, at.z + 0.17), v(0.14 * k, 0.085, 0.13 * k), { ...o.toe, ...bone }, undefined, 8, 5);
    }
  }

  get triangles(): number { return this.index.length / 3; }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const set = (name: string, a: number[], n: number) => g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(a), n));
    set('position', this.pos, 3); set('normal', this.nrm, 3); set('color', this.col, 3);
    set('aHi', this.hi, 4); set('aSurf', this.surf, 4); set('aRoot', this.root, 4); set('aSway', this.swayA, 4);
    g.setIndex(this.index);
    // room for hair that swings out
    g.boundingSphere = new THREE.Sphere(v(0, 0, 0), 2.6);
    return g;
  }
}
