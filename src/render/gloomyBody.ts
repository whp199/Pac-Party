// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Bodies of the four gloomies, sculpted from soft blobs that melt into each other, plus the odds and
 * ends they carry. Tag 0 = jelly (takes the mood's colour), tag -1 =
 * jelly that the face must not spread on, tag 1 = keeps its own colour.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { GloomyKind } from '../core/types';
import { rng } from './toon';
import { Parts, TAU, ball, gradient, heart, inkPart, lerp, revolve, rounded, smooth, star, surface, tube, type Paint, type Vec3 } from './itemsKit';

type Blob = readonly [x: number, y: number, z: number, rx: number, ry: number, rz: number, melt: number];

/** Distance to a pile of ellipsoids that flow together; the floor cuts them off flat. */
function distance(blobs: readonly Blob[], x: number, y: number, z: number): number {
  let d = 1e3;
  for (const [cx, cy, cz, rx, ry, rz, k] of blobs) {
    const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
    const e = (Math.sqrt(px * px + py * py + pz * pz) - 1) * Math.min(rx, ry, rz);
    const h = Math.max(0, k - Math.abs(d - e)) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  const f = 0.02 - y, k = 0.03, h = Math.max(0, k - Math.abs(d - f)) / k;
  return Math.max(d, f) + h * h * k * 0.25;
}

/** Wraps a skin around the pile, seen from a point inside it. */
function sculpt(blobs: readonly Blob[], from: Vec3, segments = 64, rows = 42): THREE.BufferGeometry {
  const [cx, cy, cz] = from;
  return surface(segments, rows, (u, v, out) => {
    // more rows near the hem, where the shape is busy
    const b = Math.PI * lerp(v, Math.pow(v, 0.82), 0.75), a = u * TAU;
    const dx = Math.sin(a) * Math.sin(b), dy = Math.cos(b), dz = Math.cos(a) * Math.sin(b);
    let lo = 0.02, hi = 0.75;
    // march outwards first: the outermost skin is wanted, not a fold
    for (let r = 0.75; r > 0.02; r -= 0.025) if (distance(blobs, cx + dx * r, cy + dy * r, cz + dz * r) < 0) { lo = r; hi = r + 0.025; break; }
    for (let i = 0; i < 10; i++) {
      const m = (lo + hi) / 2;
      if (distance(blobs, cx + dx * m, cy + dy * m, cz + dz * m) < 0) lo = m; else hi = m;
    }
    out.set(cx + dx * lo, cy + dy * lo, cz + dz * lo);
  });
}

export interface GloomyShape {
  body: THREE.BufferGeometry;
  ink: THREE.BufferGeometry;
  /** Centre of the face, half its width, and how far it is tilted up (radians). */
  face: { y: number; z: number; size: number; tilt: number };
  /** Height for things that float above the head. */
  top: number;
}

/** Multiplies the jelly colour: a little deeper towards the hem. */
const JELLY: Paint = gradient('#f0dcee', '#ffffff', 0.05, 0.45);
const arm = (p: Parts, x: number, y: number, z: number, tilt: number, size = 1): void => {
  for (const s of [-1, 1]) p.add(ball(1, 14, 10), JELLY, { at: [s * x, y, z], rot: [0.5, 0, s * tilt], scale: [0.06 * size, 0.092 * size, 0.062 * size], gloss: 0.5, tag: -1 });
};

function oomi(): GloomyShape {
  const blobs: Blob[] = [[0, 0.42, 0, 0.345, 0.32, 0.335, 0.05]];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    blobs.push([Math.sin(a) * 0.235, 0.115, Math.cos(a) * 0.225, 0.112, 0.115, 0.112, 0.045]);
  }
  const p = new Parts();
  p.add(sculpt(blobs, [0, 0.34, 0]), JELLY, { gloss: 0 });
  arm(p, 0.35, 0.33, 0.1, 0.7);
  // droopy little ears
  for (const s of [-1, 1]) {
    p.add(tube((t, o) => o.set(s * (0.2 + 0.17 * t), 0.63 + 0.13 * Math.sin(t * 2.5), -0.03 - 0.03 * t), 8, (t) => lerp(0.075, 0.03, t), 10), JELLY, { gloss: 0.6, tag: -1 });
  }
  // a memory stick for an antenna, snapped in the middle
  const half = (low: boolean): THREE.BufferGeometry => {
    const g = new RoundedBoxGeometry(0.15, 0.16, 0.036, 3, 0.014), q = g.getAttribute('position');
    // the broken edge runs askew
    for (let i = 0; i < q.count; i++) if (q.getY(i) > 0 === low) q.setY(i, q.getY(i) + q.getX(i) * (low ? 0.5 : -0.35));
    return g;
  };
  const piece = (low: boolean, at: Vec3, rot: Vec3): void => {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)), v = new THREE.Vector3();
    const put = (g: THREE.BufferGeometry, c: Paint, x: number, y: number, z: number, scale: number | Vec3, gloss: number, ink: boolean): void => {
      v.set(x, y, z).applyMatrix4(m);
      p.add(g, c, { at: [at[0] + v.x, at[1] + v.y, at[2] + v.z], rot, scale, gloss, ink, tag: 1 });
    };
    put(half(low), gradient('#2fb57c', '#6fe0a8', -0.08, 0.08), 0, 0, 0, 1, 0.2, true);
    for (const z of [0.02, -0.02]) {
      put(CHIP(), '#4b3f6b', 0.018, low ? -0.012 : 0.012, z, [0.036, 0.036, 0.01], 0.4, false);
      for (let i = 0; i < 4; i++) put(CHIP(), '#ffd24a', -0.056, (i - 1.5) * 0.036 + (low ? -0.012 : 0.012), z, [0.014, 0.011, 0.005], 0.6, false);
    }
  };
  piece(true, [0, 0.79, -0.06], [-0.55, 0, 0.12]);
  piece(false, [0.075, 0.9, -0.12], [-0.55, 0, -0.62]);
  return { ...finish(p), face: { y: 0.6, z: 0.255, size: 0.385, tilt: 0.68 }, top: 1.02 };
}

const once = <T>(make: () => T): (() => T) => { let v: T | null = null; return () => (v ??= make()); };
const CHIP = once(() => revolve(rounded([[0, 1], [1.2, 1, 0.3], [1.2, -1, 0.3], [0, -1]], 2), 4).rotateY(Math.PI / 4));

function loopy(): GloomyShape {
  const blobs: Blob[] = [[0, 0.36, 0, 0.35, 0.3, 0.335, 0.05], [0, 0.56, -0.01, 0.225, 0.2, 0.215, 0.2]];
  for (let i = 0; i < 6; i++) {
    // two blobs per lobe, one ahead of the other: a hem that seems to spin
    const a = (i / 6) * TAU + 0.26;
    blobs.push([Math.sin(a) * 0.25, 0.125, Math.cos(a) * 0.24, 0.115, 0.12, 0.115, 0.045]);
    blobs.push([Math.sin(a + 0.36) * 0.3, 0.07, Math.cos(a + 0.36) * 0.29, 0.075, 0.07, 0.075, 0.09]);
  }
  const light = new THREE.Color('#ffffff'), stripe = new THREE.Color('#e8a6d6');
  const p = new Parts();
  // a candy stripe winds up to the curl
  p.add(sculpt(blobs, [0, 0.34, 0]), (q, o) => {
    const s = (Math.atan2(q.x, q.z) / TAU * 2 + q.y * 3.4 + 4) % 1;
    o.copy(light).lerp(stripe, smooth(0.5, 0.6, s) * (1 - smooth(0.88, 0.98, s)) * 0.75);
  }, { gloss: 0 });
  arm(p, 0.355, 0.33, 0.1, 0.8, 0.95);
  // the curl goes up, once round, and carries on as if nothing had happened
  p.add(tube((t, o) => {
    const R = 0.105;
    if (t < 0.3) { const k = t / 0.3; o.set(-0.03 + 0.03 * k + 0.03 * Math.sin(k * 3), lerp(0.7, 0.815, k), -0.03); return; }
    const a = ((t - 0.3) / 0.7) * TAU * 1.22;
    o.set(Math.sin(a) * R, 0.815 + R - Math.cos(a) * R, -0.03 + 0.075 * ((t - 0.3) / 0.7));
  }, 48, (t) => lerp(0.07, 0.034, Math.pow(t, 0.7)), 12), JELLY, { gloss: 0.7, tag: -1 });
  return { ...finish(p), face: { y: 0.585, z: 0.25, size: 0.375, tilt: 0.66 }, top: 1.17 };
}

function laggy(): GloomyShape {
  const p = new Parts();
  // a cube of jelly with a droopy hem: rounded box as the only blob that is not an ellipsoid
  const box = (x: number, y: number, z: number): number => {
    const r = 0.15, qx = Math.abs(x) - (0.31 - r), qy = Math.abs(y - 0.4 + 0.55 * (x * x + z * z)) - (0.31 - r), qz = Math.abs(z) - (0.285 - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
  };
  const feet: Blob[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16;
    const k = 1 / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a)));
    feet.push([Math.sin(a) * 0.235 * k, 0.1, Math.cos(a) * 0.215 * k, 0.108, 0.1, 0.108, 0.04]);
  }
  const f = (x: number, y: number, z: number): number => {
    const a = box(x, y, z), b = distance(feet, x, y, z), k = 0.045, h = Math.max(0, k - Math.abs(a - b)) / k;
    return Math.max(Math.min(a, b) - h * h * k * 0.25, 0.02 - y);
  };
  p.add(surface(72, 44, (u, v, out) => {
    const b = Math.PI * lerp(v, Math.pow(v, 0.82), 0.75), a = u * TAU;
    const dx = Math.sin(a) * Math.sin(b), dy = Math.cos(b), dz = Math.cos(a) * Math.sin(b);
    let r = 0.75;
    while (r > 0.02 && f(dx * r, 0.34 + dy * r, dz * r) > 0) r -= 0.02;
    let hi = r + 0.02;
    for (let i = 0; i < 10; i++) { const m = (r + hi) / 2; if (f(dx * m, 0.34 + dy * m, dz * m) < 0) r = m; else hi = m; }
    out.set(dx * r, 0.34 + dy * r, dz * r);
  }), JELLY, { gloss: 0 });
  arm(p, 0.335, 0.31, 0.12, 0.5);
  // two feelers, one of them already asleep
  const feeler = (x: number, tipX: number, tipY: number, bend: number) => {
    p.add(tube((t, o) => o.set(lerp(x, tipX, t), lerp(0.66, tipY, Math.sin(t * bend) / Math.sin(bend)), -0.05), 10, 0.026, 8), JELLY, { gloss: 0.4, tag: -1 });
    p.add(ball(0.062, 14, 10), JELLY, { at: [tipX, tipY, -0.05], gloss: 1, tag: -1 });
  };
  feeler(-0.13, -0.2, 0.9, 1.4);
  feeler(0.13, 0.34, 0.74, 2.55);
  // bubbles caught inside
  const rand = rng(5);
  for (let i = 0; i < 7; i++) {
    const side = i % 2 ? 1 : -1;
    p.add(ball(1, 10, 7), '#ffffff', { at: [side * 0.3, 0.27 + rand() * 0.3, -0.16 + rand() * 0.2], scale: [0.006, 0.014 + rand() * 0.018, 0.014 + rand() * 0.018], glow: 0.5, gloss: 0, ink: false, tag: -1 });
  }
  return { ...finish(p), face: { y: 0.545, z: 0.285, size: 0.375, tilt: 0.58 }, top: 1.02 };
}

function slop(): GloomyShape {
  const rand = rng(41);
  const blobs: Blob[] = [
    [0.02, 0.3, 0, 0.33, 0.27, 0.32, 0.05], [-0.06, 0.5, -0.02, 0.255, 0.22, 0.24, 0.16],
  ];
  // a puddle of uneven toes
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.2, r = 0.085 + rand() * 0.045, R = 0.265 + rand() * 0.06;
    blobs.push([Math.sin(a) * R, 0.02 + r * 0.55, Math.cos(a) * R * 0.95, r * 1.1, r * 0.85, r * 1.1, 0.05]);
  }
  const p = new Parts();
  p.add(sculpt(blobs, [0, 0.22, 0], 72, 44), gradient('#ecc9c0', '#ffffff', 0.03, 0.4), { gloss: 0 });
  // drops running down from the head, a shade darker
  for (const [a, y0, y1, r] of [[-1.15, 0.56, 0.3, 0.05], [1.05, 0.5, 0.25, 0.056], [1.75, 0.55, 0.36, 0.042], [2.75, 0.58, 0.28, 0.055], [-2.2, 0.55, 0.33, 0.048], [-2.95, 0.5, 0.36, 0.04]] as const) {
    p.add(tube((t, o) => {
      const y = lerp(y0, y1, t);
      // stay on the skin
      let q = 0.45;
      while (q > 0.1 && distance(blobs, Math.sin(a) * q, y, Math.cos(a) * q) > 0) q -= 0.008;
      o.set(Math.sin(a) * (q - 0.006), y, Math.cos(a) * (q - 0.006));
    }, 8, (t) => r * lerp(0.6, 1, t), 9), gradient('#ddc4cc', '#fff4f0', y1, lerp(y1, y0, 0.8)), { gloss: 0.6, tag: -1, ink: false });
  }
  arm(p, 0.335, 0.27, 0.12, 1.0);
  // yesterday's party hat
  const hat: Vec3 = [0.09, 0.665, -0.03], tilt: Vec3 = [-0.12, 0, -0.42];
  const c0 = new THREE.Color('#5f7df0'), c1 = new THREE.Color('#fff3b8');
  const cone = surface(36, 24, (u, v, o) => {
    const a = u * TAU, r = v > 0.97 ? 0 : 0.125 * Math.pow(v / 0.94, 0.95) + 0.006 * (v > 0.03 ? 1 : 0);
    // a dent in the side: somebody sat on it
    o.set(Math.sin(a) * r + 0.02 * Math.sin(v * Math.PI), 0.28 * (1 - Math.min(1, v / 0.94)), Math.cos(a) * r);
  });
  p.add(cone, (q, o) => { const s = (Math.atan2(q.x, q.z) / TAU + q.y * 5.5 + 4) % 1; o.copy(c0).lerp(c1, smooth(0.46, 0.54, s) * (1 - smooth(0.93, 1, s))); }, { at: hat, rot: tilt, tag: 1, gloss: 0.2 });
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...tilt));
  const top = new THREE.Vector3(0.0, 0.29, 0).applyMatrix4(m);
  const tuft = surface(16, 10, (u, v, o) => {
    const a = u * TAU, b = v * Math.PI, r = 1 + 0.2 * Math.cos(a * 5) * Math.sin(b) ** 2 * Math.cos(b * 5);
    o.set(Math.sin(a) * Math.sin(b) * r, Math.cos(b) * r, Math.cos(a) * Math.sin(b) * r);
  });
  p.add(tuft, '#ff6fa8', { at: [hat[0] + top.x, hat[1] + top.y, hat[2] + top.z], scale: 0.05, tag: 1, gloss: 0.2 });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU, v = new THREE.Vector3(Math.sin(a) * 0.128, 0.004, Math.cos(a) * 0.128).applyMatrix4(m);
    p.add(ball(1, 8, 6), i % 2 ? '#ff8cc0' : '#ffd24a', { at: [hat[0] + v.x, hat[1] + v.y, hat[2] + v.z], scale: 0.024, tag: 1, gloss: 0.4 });
  }
  return { ...finish(p), face: { y: 0.53, z: 0.24, size: 0.375, tilt: 0.68 }, top: 1.1 };
}

const finish = (p: Parts): { body: THREE.BufferGeometry; ink: THREE.BufferGeometry } => {
  const body = p.build();
  return { body, ink: inkPart(body) };
};

const MAKERS: Record<GloomyKind, () => GloomyShape> = { oomi, loopy, laggy, slop };
const shapes = new Map<GloomyKind, GloomyShape>();

/** Built once per creature and kept. */
export function gloomyShape(kind: GloomyKind): GloomyShape {
  let s = shapes.get(kind);
  if (!s) { s = MAKERS[kind](); shapes.set(kind, s); }
  return s;
}

// ------------------------------------------------------------------------------- things around the head

const pair = (build: (p: Parts) => void) => once(() => { const p = new Parts(); build(p); return finish(p); });

/** Dizzy stars in a circle of radius 0.33. They lie on their backs, so that no turn hides them from above. */
export const dizzyStars = pair((p) => {
  const s = star(5, 0.55, 0.34);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU, big = i % 2 === 0;
    p.add(s, big ? '#ffd23c' : '#ffe98a', { at: [Math.sin(a) * 0.33, big ? 0.02 : -0.02, Math.cos(a) * 0.33], rot: [-1.25, 0, a], scale: big ? 0.092 : 0.068, gloss: 0.5, glow: 0.35 });
  }
});

/** Hearts drifting inside the soap bubble. */
export const bubbleHearts = pair((p) => {
  const h = heart(16, 9);
  [[1.15, 0.74, 0.15], [2.0, 0.3, 0.12], [4.9, 0.66, 0.12], [5.6, 0.24, 0.1]].forEach(([a, y, s], i) => {
    p.add(h, i % 2 ? '#ff9ac6' : '#ff5f9e', { at: [Math.sin(a!) * 0.46, y!, Math.cos(a!) * 0.46], rot: [-0.85, 0, 0.25 * (i - 1)], scale: s!, gloss: 0.9, glow: 0.25 });
  });
});

/** A rain cloud of one's own, about 0.5 wide. */
export const rainCloud = pair((p) => {
  const c = gradient('#8f8fbe', '#e4e2f6', -0.6, 0.7), b = ball(1, 16, 11);
  for (const [x, y, z, r] of [[-0.15, 0, 0, 0.1], [-0.04, 0.06, -0.01, 0.13], [0.1, 0.03, 0, 0.115], [0.2, -0.015, 0, 0.075], [0.02, -0.02, 0.05, 0.1]] as const) {
    p.add(b, c, { at: [x, y, z], scale: [r, r * 0.86, r], gloss: 0.1 });
  }
});
