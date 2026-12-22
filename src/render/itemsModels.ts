// SPDX-License-Identifier: AGPL-3.0-or-later
/** Recipes for every sweet in the game. Sizes are world units, the floor is y = 0. */
import * as THREE from 'three';
import type { TreatKind } from '../core/types';
import { rng } from './toon';
import { TAU, Parts, ball, clamp01, gradient, heart, inkPart, lerp, revolve, rounded, smooth, surface, tube, type Paint, type Vec3 } from './itemsKit';

const CREAM = '#fff4ea';
const CREAM_SHADE = '#f2cfc6';
const SPONGE = '#ffd892';
const SPONGE_EDGE = '#e9ab5c';
const PINK = '#ff9cc4';
const PINK_DEEP = '#ff6fa6';
const BERRY = '#f4304e';
const DOUGH = '#f2b868';
const DOUGH_EDGE = '#d98c40';
const CHOCO = '#6a3826';
const GOLD = '#ffcf4d';
const SPRINKLES = ['#5fe3f5', '#ffe45a', '#ff5fae', '#7fe88f', '#ffffff', '#a98bff'];

// parts that several recipes use; one unit wide, built once
const once = <T>(make: () => T): (() => T) => { let v: T | null = null; return () => (v ??= make()); };
const bead = once(() => ball(1, 10, 7));
const seedGeo = once(() => ball(1, 5, 4));
const sprinkle = once(() => tube((t, o) => o.set((t - 0.5) * 2, 0, 0), 1, 0.34, 6));
const berryBody = once(() => revolve(
  // tip up, as patissiers set them on a cake
  [[0, 1], [0.13, 0.97], [0.27, 0.86], [0.4, 0.68], [0.5, 0.46], [0.53, 0.26], [0.46, 0.1], [0.28, 0.02], [0, 0]], 14,
));
const dollopGeo = once(() => surface(18, 9, (u, v, o) => {
  // whipped cream: fluted, twisted, with a small peak
  const a = u * TAU;
  const y = Math.pow(1 - v, 1.35);
  const r = (0.5 * Math.pow(Math.sin(Math.min(1, v * 1.12) * Math.PI * 0.5), 0.9)) * (v > 0.92 ? 1 - (v - 0.92) * 7 : 1);
  const flute = 1 + 0.13 * Math.cos(6 * (a + y * 1.6)) * Math.min(1, v * 3);
  o.set(Math.sin(a) * r * flute, y * 0.72, Math.cos(a) * r * flute);
}));
const leafGeo = once(() => surface(12, 6, (u, v, o) => {
  const a = u * TAU, b = v * Math.PI, s = Math.sin(b);
  const w = 0.32 * Math.pow(Math.abs(Math.sin(a)), 0.8) * Math.sign(Math.sin(a));
  const x = Math.cos(a) * 0.5 * s + 0.5;
  o.set(x, Math.cos(b) * 0.05 + 0.24 * Math.sin(x * Math.PI * 0.8), w * s);
}));

function strawberry(p: Parts, at: Vec3, size: number, rot: Vec3 = [0, 0, 0], seeds = 16): void {
  p.add(berryBody(), gradient('#d91f45', '#ff5560', 0, 0.9), { at, rot, scale: size, gloss: 0.75 });
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot));
  const v = new THREE.Vector3();
  for (let i = 0; i < seeds; i++) {
    const k = (i + 0.5) / seeds;
    const y = lerp(0.12, 0.86, k), a = i * 2.4;
    const r = 0.54 * Math.pow(1 - Math.pow(Math.max(0, y - 0.24) / 0.79, 1.75), 0.62);
    v.set(Math.sin(a) * r, y, Math.cos(a) * r).applyMatrix4(m).multiplyScalar(size);
    p.add(seedGeo(), '#ffe08a', {
      at: [at[0] + v.x, at[1] + v.y, at[2] + v.z], rot: [rot[0], rot[1] + a, rot[2]],
      scale: [0.026 * size, 0.055 * size, 0.022 * size], gloss: 0, ink: false,
    });
  }
}

const dollop = (p: Parts, at: Vec3, size: number, paint: Paint = gradient(CREAM_SHADE, CREAM, 0, 0.3), yaw = 0): void => {
  p.add(dollopGeo(), paint, { at, scale: size, rot: [0, yaw, 0], gloss: 0.12 });
};

/** Striped birthday candle; returns where the flame sits. */
function candle(p: Parts, at: Vec3, h: number, r: number, stripe: string): Vec3 {
  const a = new THREE.Color('#fffdf6'), b = new THREE.Color(stripe);
  const body = revolve(rounded([[0, 1], [1, 1, 0.3], [1, 0]], 3).concat([[0, 0]]), 10);
  // rows for the stripes to wind around
  const rod = surface(12, 14, (u, v, o) => {
    const e = v < 0.04 ? v / 0.04 : 1;
    o.set(Math.sin(u * TAU) * r * e, h * (1 - v), Math.cos(u * TAU) * r * e);
  });
  p.add(rod, (q, out) => {
    const s = (Math.atan2(q.x, q.z) / TAU + (q.y / h) * 2.6 + 4) % 1;
    out.copy(a).lerp(b, smooth(0.42, 0.5, s) * (1 - smooth(0.92, 1, s)));
  }, { at, gloss: 0.3 });
  p.add(body, '#5b3a3a', { at: [at[0], at[1] + h, at[2]], scale: [r * 0.22, r * 0.9, r * 0.22], gloss: 0, ink: false });
  return [at[0], at[1] + h + r * 0.35, at[2]];
}

/** Icing that lies on a round cake and runs down its side in plump drips. */
function icing(
  p: Parts, r: number, top: number, drips: number, length: number, paint: Paint, seed: number,
  o: { thick?: number; segments?: number; gloss?: number } = {},
): void {
  const rand = rng(seed);
  const lens = Array.from({ length: drips }, () => 0.35 + 0.65 * rand());
  const thick = o.thick ?? 0.022;
  const edge = (a: number) => {
    const x = (a / TAU) * drips, k = Math.floor(x) % drips, f = x - Math.floor(x);
    const lobe = Math.pow(Math.sin(Math.PI * f), 0.55);
    return top - length * (0.18 + 0.82 * lobe * lens[k]);
  };
  const rows = 12;
  p.add(surface(o.segments ?? Math.max(32, drips * 8), rows, (u, v, out) => {
    const a = u * TAU;
    const low = edge(a);
    const j = Math.round(v * rows);
    let y: number, rr: number;
    if (j <= 2) { const k = j / 2; rr = k * r * 0.76; y = top + thick + r * 0.055 * (1 - k * k); }
    else if (j <= 5) {                                      // rounded shoulder
      const b = ((j - 3) / 2) * Math.PI / 2;
      rr = r - 0.03 + Math.sin(b) * (0.03 + thick); y = top - 0.03 + Math.cos(b) * (0.03 + thick);
    } else if (j <= 8) {                                    // side, a little fatter at the drop
      const k = (j - 5) / 3;
      rr = r + thick * (1 + 0.55 * Math.sin(k * Math.PI * 0.9)); y = lerp(top - 0.03, low + thick * 0.7, k);
    } else if (j <= 10) {                                   // round lower lip
      const b = ((j - 8) / 2) * Math.PI / 2;
      rr = r + thick * (0.35 + 0.8 * Math.cos(b)); y = low + thick * 0.7 * (1 - Math.sin(b));
    } else { rr = r - 0.02; y = low + (j - 10) * 0.004; }
    out.set(Math.sin(a) * rr, y, Math.cos(a) * rr);
  }), paint, { gloss: o.gloss ?? 0.45 });
}

const layer = (p: Parts, r: number, y0: number, y1: number, paint: Paint, segments = 36, round = 0.022): void => {
  p.add(revolve(rounded([[0, y1], [r, y1, round], [r, y0, round], [0, y0]], 4), segments), paint, { gloss: 0.06 });
};

const plate = (p: Parts, r: number, paint: Paint = '#f1e4f0', gloss = 0.35): void => {
  p.add(revolve(rounded([[0, 0.026], [r * 0.7, 0.026, 0.02], [r, 0.05, 0.012], [r, 0.036, 0.01], [r * 0.66, 0.0, 0.02], [0, 0]], 3), 40), paint, { gloss });
};

/** Two domed shells with ruffled feet and a cream filling, lying flat, centre at the origin. */
export function macaron(p: Parts, shell: THREE.ColorRepresentation, o: { at?: Vec3; rot?: Vec3; size?: number; tag?: number; segments?: number } = {}): void {
  const size = o.size ?? 1, n = o.segments ?? 38;
  const c = new THREE.Color(shell), dark = c.clone().multiplyScalar(0.86);
  const dome = revolve([[0, 0.36], [0.14, 0.355], [0.27, 0.325], [0.38, 0.27], [0.455, 0.19], [0.475, 0.13], [0.46, 0.105], [0, 0.1]], n);
  const frills = Math.round(n * 0.55);
  const feet = surface(frills * 5, 4, (u, v, out) => {
    const a = u * TAU, b = lerp(-1.7, 1.7, v);
    const r = 0.44 + 0.056 * Math.cos(b) * (0.88 + 0.12 * Math.cos(a * frills));
    out.set(Math.sin(a) * r, 0.105 + 0.034 * Math.sin(b), Math.cos(a) * r);
  });
  const cream = revolve([[0, 0.075], [0.4, 0.07], [0.445, 0.035], [0.45, 0], [0.445, -0.035], [0.4, -0.07], [0, -0.075]], n);
  const at = o.at ?? [0, 0, 0], rot = o.rot ?? [0, 0, 0];
  const upside = new THREE.Euler().setFromQuaternion(
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)));
  const tag = o.tag ?? 0;
  for (const r of [rot, [upside.x, upside.y, upside.z] as Vec3]) {
    p.add(dome, c, { at, rot: r, scale: size, gloss: 0.55, tag });
    p.add(feet, dark, { at, rot: r, scale: size, gloss: 0, tag });
  }
  p.add(cream, CREAM, { at, rot, scale: size, gloss: 0 });
}

// ------------------------------------------------------------------------------------ pieces in the maze

/** Height of the flame foot of the party cake. */
export const PARTY_FLAME: Vec3 = [0.0, 0.5, -0.033];
const PARTY_SCALE = 1.1;

export function partyCake(): THREE.BufferGeometry {
  const p = new Parts();
  layer(p, 0.225, 0, 0.1, gradient(SPONGE_EDGE, SPONGE, 0, 0.09), 26);
  layer(p, 0.215, 0.085, 0.135, CREAM, 26, 0.02);
  layer(p, 0.225, 0.12, 0.215, gradient(SPONGE_EDGE, SPONGE, 0.12, 0.2), 26);
  icing(p, 0.225, 0.215, 9, 0.12, gradient('#ff5f9c', '#ff8cbc', 0.1, 0.23), 4, { segments: 54, gloss: 0.3 });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    dollop(p, [Math.sin(a) * 0.172, 0.232, Math.cos(a) * 0.172], 0.105, undefined, a);
  }
  strawberry(p, [0.02, 0.232, 0.075], 0.19, [0.3, 0, -0.1], 9);
  const at = candle(p, [0, 0.22, -0.03], 0.225, 0.034, '#4fc7f0');
  PARTY_FLAME.forEach((v, i) => { if (Math.abs(v - at[i] * PARTY_SCALE) > 0.02) throw new Error('party cake flame moved'); });
  return p.build().scale(PARTY_SCALE, PARTY_SCALE, PARTY_SCALE);
}

export function fieldMacaron(): THREE.BufferGeometry {
  const p = new Parts();
  // white shells, tinted per piece; tilted so that the filling shows from above
  macaron(p, '#ffffff', { size: 0.335, rot: [0.5, 0, 0.12], tag: 1, segments: 20 });
  return p.build();
}

// ------------------------------------------------------------------------------------------ bonus treats

export interface TreatShape {
  geometry: THREE.BufferGeometry;
  /** What the outline is made of. */
  ink: THREE.BufferGeometry;
  flames: Vec3[];
  flameSize: number;
  /** Fixed tilt towards the camera. */
  tilt: number;
  /** Turns all the way round, or only sways so that its best side stays in view. */
  sway: boolean;
  /** Radius of the light disc. */
  disc: number;
  lift: number;
}

type Recipe = (p: Parts) => Partial<Omit<TreatShape, 'geometry' | 'ink'>>;

const shortcake: Recipe = (p) => {
  const r = 0.29;
  plate(p, 0.37);
  layer(p, r, 0.03, 0.12, gradient(SPONGE_EDGE, SPONGE, 0.03, 0.1));
  layer(p, r - 0.012, 0.11, 0.205, CREAM, 36, 0.03);
  layer(p, r, 0.195, 0.285, gradient('#f0b56a', SPONGE, 0.195, 0.27));
  for (let i = 0; i < 9; i++) {                            // strawberry halves pressed into the cream
    const a = (i / 9) * TAU + 0.2, s = Math.sin(a), c = Math.cos(a);
    const rr = r - 0.012;
    p.add(bead(), '#f2425c', { at: [s * rr, 0.158, c * rr], rot: [0, a, 0], scale: [0.066, 0.05, 0.024], gloss: 0.5 });
    p.add(bead(), '#ffb3bd', { at: [s * (rr + 0.016), 0.153, c * (rr + 0.016)], rot: [0, a, 0], scale: [0.033, 0.026, 0.013], gloss: 0, ink: false });
  }
  icing(p, r, 0.285, 10, 0.08, gradient('#ff8db6', '#ffb7d0', 0.2, 0.31), 7, { gloss: 0.7 });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.45;
    dollop(p, [Math.sin(a) * 0.2, 0.302, Math.cos(a) * 0.2], 0.17, undefined, a);
  }
  strawberry(p, [0.01, 0.31, 0.06], 0.25, [0.28, 0.3, -0.12]);
  strawberry(p, [-0.115, 0.31, -0.06], 0.17, [-0.2, 0, 0.3], 10);
  const f = candle(p, [0.07, 0.31, -0.07], 0.27, 0.03, '#58c8f2');
  return { flames: [f], flameSize: 0.15 };
};

/** `skip`: the sprinkle colour that would not show on this glaze. */
const donut = (glaze: Paint, skip: string, seed: number): Recipe => (p) => {
  const R = 0.215, tubeR = 0.125;
  const torus = (r: number, from: (a: number) => number, to: (a: number) => number, squash: number, rows: number) =>
    surface(44, rows, (u, v, o) => {
      const a = u * TAU, b = lerp(from(a), to(a), v);
      const rr = R + Math.cos(b) * r;
      o.set(Math.sin(a) * rr, Math.sin(b) * r * squash, Math.cos(a) * rr);
    });
  const c0 = new THREE.Color(DOUGH_EDGE), c1 = new THREE.Color(DOUGH), c2 = new THREE.Color('#ffe2ac');
  // a pale ring where the dough floated in the oil
  p.add(torus(tubeR, () => 0, () => TAU, 0.86, 18), (q, o) => {
    o.copy(c0).lerp(c1, smooth(-0.09, -0.01, q.y)).lerp(c2, 0.75 * (1 - smooth(0.0, 0.028, Math.abs(q.y - 0.004))));
  }, { at: [0, 0.11, 0], gloss: 0.1 });
  const wave = (a: number, k: number) => 0.2 * Math.sin(a * 6 + k) + 0.1 * Math.sin(a * 11 + k * 2.1);
  const r = tubeR + 0.017;
  const shell = surface(72, 14, (u, v, o) => {
    const a = u * TAU;
    const b0 = 0.2 + wave(a, seed), b1 = Math.PI + 0.1 - wave(a, seed + 2);
    const j = Math.round(v * 14);
    // rolled lips at both ends so that the glaze looks thick
    const k = (Math.min(12, Math.max(2, j)) - 2) / 10;
    let rad = r, b = lerp(b0, b1, k);
    if (j < 2) { rad = r - 0.02 + j * 0.008; b = b0 - 0.05 + j * 0.02; }
    if (j > 12) { rad = r - 0.02 + (14 - j) * 0.008; b = b1 + 0.05 - (14 - j) * 0.02; }
    const rr = R + Math.cos(b) * rad;
    o.set(Math.sin(a) * rr, Math.sin(b) * rad * 0.9, Math.cos(a) * rr);
  });
  p.add(shell, glaze, { at: [0, 0.112, 0], gloss: 0.85 });
  const rand = rng(seed * 77 + 5);
  const cols = SPRINKLES.filter((c) => c !== skip);
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * TAU * 5 + rand() * 0.5;
    const b = Math.PI * (0.2 + 0.6 * ((i * 0.618) % 1));
    const rr = R + Math.cos(b) * (r + 0.004);
    const n = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b));
    const side = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)).applyAxisAngle(n, rand() * TAU);
    const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, n, side.clone().cross(n)));
    p.add(sprinkle(), cols[i % cols.length], {
      at: [Math.sin(a) * rr, 0.112 + Math.sin(b) * (r + 0.004) * 0.9, Math.cos(a) * rr], rot: [e.x, e.y, e.z], scale: 0.026, gloss: 0.4, ink: false,
    });
  }
  return { tilt: 0.3, lift: 0.13 };
};

const cupcake: Recipe = (p) => {
  // pleated paper cup
  const cup = surface(84, 7, (u, v, o) => {
    const a = u * TAU, j = Math.round(v * 7);
    const y = [0.235, 0.24, 0.232, 0.17, 0.1, 0.03, 0.0, 0.0][j];
    const r = [0, 0.235, 0.262, 0.24, 0.215, 0.19, 0.17, 0][j];
    const pleat = 1 + (j > 1 && j < 7 ? 0.04 : 0) * Math.cos(a * 14);
    o.set(Math.sin(a) * r * pleat, y, Math.cos(a) * r * pleat);
  });
  const c0 = new THREE.Color('#5cc0ec'), c1 = new THREE.Color('#e8f6fc');
  p.add(cup, (q, o) => { o.copy(c0).lerp(c1, smooth(-0.5, 0.5, Math.cos(Math.atan2(q.x, q.z) * 14))); }, { gloss: 0.1 });
  // soft-serve swirl: one rope of frosting winding up
  const f0 = new THREE.Color('#ff86bb'), f1 = new THREE.Color('#ffe2ee'), f2 = new THREE.Color('#8fe6cc');
  const TURNS = 3.1;
  const swirl = surface(36, 48, (u, v, o) => {
    const a = u * TAU;
    const env = v < 0.88 ? 0.295 * Math.pow(Math.sin((0.05 + v * 0.95 / 0.88) * Math.PI / 2), 0.85) : 0.295 * (1 - Math.pow((v - 0.88) / 0.12, 2.2));
    const rope = Math.pow(Math.abs(Math.sin((a / TAU + v * TURNS) * Math.PI)), 0.6);
    const r = v === 0 || v === 1 ? 0 : env * (0.74 + 0.3 * rope);
    o.set(Math.sin(a) * r, 0.225 + 0.38 * Math.pow(1 - v, 1.12), Math.cos(a) * r);
  });
  p.add(swirl, (q, o) => {
    const k = clamp01((q.y - 0.225) / 0.38), v = 1 - Math.pow(k, 1 / 1.12);
    const rope = Math.abs(Math.sin((Math.atan2(q.x, q.z) / TAU + v * TURNS) * Math.PI));
    o.copy(f0).lerp(f1, smooth(0, 0.5, k)).lerp(f2, smooth(0.45, 0.95, k)).multiplyScalar(lerp(0.72, 1, smooth(0, 0.55, rope)));
  }, { gloss: 0.35 });
  const rand = rng(12);
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4, k = (i + 0.7) / 15;
    const r = lerp(0.28, 0.15, k), y = lerp(0.285, 0.45, k);
    p.add(bead(), SPRINKLES[Math.floor(rand() * SPRINKLES.length)], { at: [Math.sin(a) * r, y, Math.cos(a) * r], scale: 0.017, gloss: 0.6, ink: false });
  }
  p.add(bead(), gradient('#c8143c', '#ff4660', -0.6, 0.6), { at: [0, 0.615, 0], scale: 0.074, gloss: 0.9 });
  p.add(tube((t, o) => o.set(0.06 * t * t, 0.1 * t, 0.02 * t), 6, 0.009, 6), '#6b8f3a', { at: [0, 0.675, 0], gloss: 0 });
  return { lift: 0.02 };
};

const matchaRoll: Recipe = (p) => {
  // axis along z, so that the cream spiral looks at the player
  const r = 0.265, half = 0.15;
  const c0 = new THREE.Color('#6fae3c'), c1 = new THREE.Color('#a9d85e');
  const body = revolve(rounded([[0, half], [r, half, 0.03], [r, -half, 0.03], [0, -half]], 5), 40);
  p.add(body, (q, o) => { o.copy(c0).lerp(c1, 0.35 + 0.65 * smooth(-r, r, q.z * -1)); }, { rot: [Math.PI / 2, 0, 0], at: [0, r, 0], gloss: 0.08 });
  const spiral = (side: number) => tube((t, o) => {
    const a = t * TAU * 2.15 + 0.6, rr = lerp(0.225, 0.02, Math.pow(t, 0.86));
    o.set(Math.sin(a) * rr * side, Math.cos(a) * rr, 0);
  }, 72, (t) => lerp(0.027, 0.022, t), 8);
  for (const side of [1, -1]) {
    p.add(spiral(side), CREAM, { at: [0, r, side * (half - 0.002)], scale: [1, 1, 0.7], gloss: 0.15 });
  }
  dollop(p, [0, 2 * r - 0.012, 0], 0.2);
  const mint = gradient('#3fae5c', '#8fe08a', 0, 0.2);
  p.add(leafGeo(), mint, { at: [0.01, 2 * r + 0.07, 0.03], rot: [0, -0.5, 0.12], scale: 0.19, gloss: 0.3 });
  p.add(leafGeo(), mint, { at: [-0.01, 2 * r + 0.07, 0.03], rot: [0, Math.PI + 0.4, 0.12], scale: 0.17, gloss: 0.3 });
  p.add(bead(), BERRY, { at: [0, 2 * r + 0.115, 0.02], scale: 0.04, gloss: 0.8 });
  return { tilt: -0.34, sway: true, lift: 0.05 };
};

const macaronTower: Recipe = (p) => {
  const stack: [string, number, number, number, number][] = [
    ['#ff9ccb', 0.5, 0, 0.0, 0.05], ['#fff0a0', 0.46, 0.022, -0.01, -0.07], ['#9df0c8', 0.42, -0.02, 0.012, 0.08], ['#c9b0ff', 0.37, 0.012, 0.0, -0.05],
  ];
  plate(p, 0.32);
  let y = 0.03;
  for (const [c, s, x, z, tilt] of stack) {
    y += 0.355 * s;
    macaron(p, c, { at: [x, y, z], size: s, rot: [tilt * 0.6, 0, tilt] });
    y += 0.335 * s;
  }
  p.add(heart(18, 10), gradient('#ff5f9e', '#ff8fbd', -0.4, 0.4), { at: [0, y + 0.075, 0], scale: 0.17, gloss: 0.8 });
  return { lift: 0.0 };
};

const berryTart: Recipe = (p) => {
  const crust = surface(60, 10, (u, v, o) => {
    const a = u * TAU, j = Math.round(v * 10);
    const y = [0.12, 0.12, 0.15, 0.178, 0.185, 0.17, 0.12, 0.06, 0.015, 0.0, 0.0][j];
    const r = [0, 0.27, 0.285, 0.305, 0.325, 0.342, 0.318, 0.285, 0.258, 0.235, 0][j];
    const flute = 1 + (j >= 3 && j <= 9 ? 0.035 : 0) * Math.cos(a * 15);
    o.set(Math.sin(a) * r * flute, y, Math.cos(a) * r * flute);
  });
  p.add(crust, gradient('#d58a3e', '#ffd08a', 0.0, 0.18), { gloss: 0.1 });
  p.add(revolve(rounded([[0, 0.165], [0.2, 0.16, 0.05], [0.285, 0.13, 0.02], [0.27, 0.1], [0, 0.1]], 4), 32), gradient('#8c1e58', '#c22f74', 0.1, 0.17), { gloss: 0.7 });
  // blackberries: a heap of drupelets each
  const blackberry = (at: Vec3, s: number, c: string) => {
    const dark = new THREE.Color(c), light = dark.clone().lerp(new THREE.Color('#d8a8ff'), 0.35);
    const n = 15;
    p.add(bead(), dark, { at, scale: s * 0.8, gloss: 0 });
    for (let i = 0; i < n; i++) {
      const h = 1 - ((i + 0.5) / n) * 1.45, a = i * 2.4, q = Math.sqrt(Math.max(0, 1 - h * h));
      p.add(bead(), (v, o) => { o.copy(dark).lerp(light, smooth(-0.2, 1, v.y) * 0.8); }, {
        at: [at[0] + Math.sin(a) * q * s * 0.78, at[1] + h * s * 0.78, at[2] + Math.cos(a) * q * s * 0.78], scale: s * 0.4, gloss: 0.6,
      });
    }
  };
  blackberry([0, 0.275, 0.0], 0.078, '#4a2a86');
  [0.3, 1.55, 2.8, 4.05, 5.3].forEach((a, i) => blackberry([Math.sin(a) * 0.125, 0.205, Math.cos(a) * 0.125], 0.07, i % 2 ? '#5a2a96' : '#7a2a86'));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU;
    dollop(p, [Math.sin(a) * 0.235, 0.158, Math.cos(a) * 0.235], 0.088, undefined, a);
  }
  const mint = gradient('#3fae5c', '#8fe08a', 0, 0.2);
  p.add(leafGeo(), mint, { at: [0.01, 0.335, 0.02], rot: [0, 0.4, 0.05], scale: 0.17, gloss: 0.3 });
  p.add(leafGeo(), mint, { at: [-0.01, 0.335, 0.02], rot: [0, 2.6, 0.05], scale: 0.15, gloss: 0.3 });
  return { tilt: 0.14, lift: 0.05 };
};

const cinnamonRoll: Recipe = (p) => {
  const turns = 2.35, TALL = 1.72;
  const radiusAt = (t: number) => lerp(0.262, 0.03, Math.pow(t, 0.8));
  const heightAt = (t: number) => 0.115 + 0.06 * smooth(0, 1, t);
  const thickAt = (t: number) => lerp(0.066, 0.05, t);
  p.add(tube((t, o) => {
    const a = t * TAU * turns;
    o.set(Math.sin(a) * radiusAt(t), heightAt(t), Math.cos(a) * radiusAt(t));
  }, 86, thickAt, 10, TALL), gradient('#c97a30', '#ffc678', 0.02, 0.2), { gloss: 0.12 });
  // cinnamon between the turns
  p.add(revolve([[0, 0.175], [0.13, 0.155], [0.24, 0.115], [0.255, 0.03], [0, 0.02]], 32), '#8f4a22', { gloss: 0.2 });

  // The icing is a skin over the coil: it dips where two turns meet, and runs down the side in places.
  const offCoil = (a: number, r: number): number => {      // 0 on top of a turn, 1 between two
    let d = 1;
    for (let k = 0; k < 3; k++) { const t = (a / TAU + k) / turns; if (t <= 1) d = Math.min(d, Math.abs(r - radiusAt(t)) / 0.05); }
    return d;
  };
  const crest = (a: number, r: number): number => {
    let y = 0.13;
    for (let k = 0; k < 3; k++) {
      const t = (a / TAU + k) / turns;
      if (t > 1) break;
      const d = Math.abs(r - radiusAt(t)) / thickAt(t);
      if (d < 1) y = Math.max(y, heightAt(t) + TALL * thickAt(t) * Math.sqrt(1 - d * d));
    }
    return y;
  };
  // near a = 0 the outer turn ends; blend to the next one so that the skin does not tear
  const rim = (a: number) => lerp(radiusAt(1 / turns), radiusAt(a / TAU / turns), smooth(0, 0.7, a));
  const run = (a: number) => {
    const x = (a / TAU) * 7, k = Math.floor(x) % 7, lobe = Math.sin(Math.PI * (x % 1)) ** 0.7;
    return lerp(1.15, [0.05, 0.75, 0.3, -0.25, 0.8, 0.25, -0.1][k]!, lobe);
  };
  const inner = 26, outer = 8;
  const glaze = surface(90, inner + outer, (u, v, o) => {
    const a = u * TAU, j = Math.round(v * (inner + outer)), out = rim(a);
    let r: number, y: number;
    if (j <= inner) { r = (j / inner) * out; y = crest(a, r) + 0.012; }
    else {
      const k = (j - inner) / outer, b = lerp(Math.PI / 2, run(a), Math.min(1, k * 1.12));
      const lip = k > 0.9 ? -0.012 : 0.013 + 0.012 * k;
      r = out + Math.cos(b) * (0.064 + lip); y = 0.118 + Math.sin(b) * (0.064 * TALL + lip);
    }
    o.set(Math.sin(a) * r, y, Math.cos(a) * r);
  });
  const white = new THREE.Color('#fff4ea'), thin = new THREE.Color('#cf8446');
  p.add(glaze, (q, o) => {
    const r = Math.hypot(q.x, q.z), a = (Math.atan2(q.x, q.z) + TAU) % TAU;
    o.copy(white).lerp(thin, r < rim(a) - 0.02 && r > 0.045 ? smooth(0.62, 0.95, offCoil(a, r)) : 0);
  }, { gloss: 0.6 });
  return { tilt: 0.16, lift: 0.05 };
};

const giantCake: Recipe = (p) => {
  plate(p, 0.5, gradient('#e8a22a', '#ffe07a', 0, 0.05), 0.8);
  // tiers: sponge look below, icing on top, a row of cream pearls at each foot
  const tiers: [number, number, number, Paint, Paint, number][] = [
    [0.4, 0.045, 0.27, gradient('#ff6ea8', '#ff9cc6', 0.05, 0.25), gradient(CREAM_SHADE, CREAM, 0.18, 0.27), 14],
    [0.285, 0.29, 0.47, gradient(CREAM_SHADE, CREAM, 0.29, 0.45), gradient('#4fb9ec', '#93d9f7', 0.38, 0.48), 11],
    [0.17, 0.49, 0.63, gradient('#ffc94a', '#ffe592', 0.49, 0.62), gradient('#ff6ea8', '#ff9fc8', 0.55, 0.64), 8],
  ];
  tiers.forEach(([r, y0, y1, body, top, drips], i) => {
    layer(p, r, y0, y1, body, 44, 0.03);
    icing(p, r, y1, drips, 0.095 - i * 0.01, top, 21 + i, { segments: drips * 7 });
    const n = Math.round(r * 50);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU;
      p.add(bead(), CREAM, { at: [Math.sin(a) * (r + 0.018), y0 + 0.012, Math.cos(a) * (r + 0.018)], scale: 0.03, gloss: 0.25 });
    }
  });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    if (i % 2) strawberry(p, [Math.sin(a) * 0.345, 0.288, Math.cos(a) * 0.345], 0.115, [0, 0, 0], 7);
    else dollop(p, [Math.sin(a) * 0.345, 0.288, Math.cos(a) * 0.345], 0.13);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    p.add(bead(), i % 2 ? GOLD : '#ff7fb2', { at: [Math.sin(a) * 0.23, 0.515, Math.cos(a) * 0.23], scale: 0.034, gloss: 0.8 });
  }
  const flames = ['#ff6fae', '#58c8f2', '#8fdc6a'].map((c, i) => {
    const a = (i / 3) * TAU + 0.3;
    return candle(p, [Math.sin(a) * 0.1, 0.645, Math.cos(a) * 0.1], 0.18, 0.024, c);
  });
  strawberry(p, [0, 0.645, 0], 0.13, [0, 0, 0], 8);
  return { flames, flameSize: 0.12, disc: 0.72 };
};

const RECIPES: Record<TreatKind, Recipe> = {
  shortcake,
  donut_pink: donut(gradient(PINK_DEEP, PINK, 0, 0.12), '#ff5fae', 1),
  donut_choco: donut(gradient('#4a2418', CHOCO, 0, 0.12), '', 3),
  cupcake,
  matcha_roll: matchaRoll,
  macaron_tower: macaronTower,
  berry_tart: berryTart,
  cinnamon_roll: cinnamonRoll,
  giant_cake: giantCake,
};

export const TREAT_KINDS = Object.keys(RECIPES) as TreatKind[];

const shapes = new Map<TreatKind, TreatShape>();

/** Built on first use and kept, so that a treat can appear without a hitch. */
export function treatShape(kind: TreatKind): TreatShape {
  let s = shapes.get(kind);
  if (!s) {
    const p = new Parts();
    const extra = RECIPES[kind](p);
    const geometry = p.build();
    s = { flames: [], flameSize: 0.14, tilt: 0, sway: false, disc: 0.52, lift: 0.03, ...extra, geometry, ink: inkPart(geometry) };
    shapes.set(kind, s);
  }
  return s;
}
