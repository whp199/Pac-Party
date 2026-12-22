// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pac-Neon: midnight bob with glowing streaks, a cyan and magenta ribbon that trails behind, navy outfit. */
import * as THREE from 'three';
import { BodyPainter } from './cloth';
import type { ChibiSpec } from './kit';
import { both, v, type Look, type ModelBuilder, type V3 } from './model';
import { BODY } from './shaders';

/** How a strand of smooth hair is shaped. Angles in degrees. */
export interface CurtainShape {
  /** Half the width in degrees around the head: strands get narrower towards the crown by themselves. */
  half: number;
  /** As in LockShape: width at root and tip as a fraction, widest place, and how suddenly it closes. */
  root?: number;
  belly?: number;
  tip?: number;
  taper?: number;
  /** Slanted end: how much lower the right edge (seen from outside) ends than the middle, in R units. */
  slant?: number;
  segs?: number;
  /** For long hair with waves: the rings of points crowd towards the tip. */
  wavy?: boolean;
  /** Extra thickness of the hanging part, in R units: full waves instead of flat ribbons. */
  full?: number;
  /** Narrow streaks do with half the triangles. */
  slim?: boolean;
}

/** Path on the head for `curtain`: azimuths from root to tip, elevation from the first to the last, distance. */
export function fall(az: number[], from: number, to: number, r: number, flare = 0): V3[] {
  const n = Math.max(6, az.length), at = new THREE.CatmullRomCurve3(az.map((a, i) => v(i / (az.length - 1), a / 90, 0)));
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1), el = ((from + (to - from) * t) * Math.PI) / 180, a = (at.getPoint(t).y * Math.PI) / 2;
    // the crown is a little flatter, or all strands together make a peak
    const d = r + flare * t * t - 0.05 * Math.max(0, Math.sin(el)) ** 5;
    // below the middle hair hangs down more than it follows the ball
    const c = Math.cos(el), k = (el < 0 ? 0.45 * c + 0.55 : c) * d;
    return v(k * Math.sin(a) * BODY.x, d * Math.sin(el) * BODY.y, k * Math.cos(a) * BODY.z);
  });
}

// two points close to each edge keep the outside smooth, or rim light would draw every edge
const BROAD = [1, 0.92, 0.32, -0.32, -0.92, -1, 0], SLIM = [1, 0, -1, 0];

/**
 * Strand that wraps around the head. Unlike a lock it is as curved as the head itself, so that
 * neighbours form one round silhouette: for bobs and smooth long hair. Neighbours need about 0.02
 * between their distances, or they cut into each other.
 */
export function curtain(b: ModelBuilder, path: V3[], s: CurtainShape, look: Look): void {
  const { half, root = 0.8, belly = 0.4, tip = 0, taper = 2.4, slant = 0, segs = 10, full = 0 } = s;
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
  const us = s.slim ? SLIM : BROAD, inner = us.length - 1, up = v(0, 1, 0), out = v(0, 0, 0);
  const rings: V3[][] = [], along: number[] = [];
  for (let i = 0; i < segs; i++) {
    const q = i / (segs - 1), t = (0.97 + 0.02 * tip) * (s.wavy ? 1 - (1 - q) ** 1.5 : q < 0.7 ? q * 1.16 : 1 - 0.188 * ((1 - q) / 0.3) ** 1.35);
    const x = Math.max(0, (t - belly) / (1 - belly)), p = curve.getPointAt(t), dir = curve.getTangentAt(t);
    const k = t < belly ? root + (1 - root) * Math.sin((Math.PI / 2) * (t / belly)) : tip + (1 - tip) * (1 - x ** taper);
    const plump = full * k * Math.min(1, Math.max(0, (t - 0.4) / 0.25));
    // off the head the strand keeps its width instead of its angle
    const w = ((half * Math.PI) / 180) * k * Math.min(1, 1.12 / Math.hypot(p.x, p.z));
    // away from the head, and upwards where the hair lies on the floor
    out.set(p.x, p.y + 2.2, p.z);
    out.addScaledVector(dir, -out.dot(dir)).normalize();
    rings.push(us.map((u, j) => {
      const o = p.clone().addScaledVector(out, j === inner ? -0.04 - plump * 0.5 : (0.008 + plump) * (1 - u * u)).applyAxisAngle(up, u * w);
      o.y -= slant * u * k * t ** 4;
      return o;
    }));
    along.push(t);
  }
  b.skin(rings, { kind: 'hair', pivot: curve.getPointAt(look.swayFrom ?? 0), ...look }, { capA: curve.getPointAt(0), capB: curve.getPointAt(1), along: (i) => along[i], across: (j) => us[j] });
}

/** Clothes line that looks level: the closed mouth of the kit still presses the cloth down a little below it. */
export const level = (line: (az: number) => number) => (az: number): number => line(az) + 1.35 * Math.max(0, 1 - (az / 7.45) ** 2) ** 1.3;

const CYAN = '#2fe6ff', PINK = '#ff4fd2', NAVY = '#1a2058', SKIN = '#fff1eb';
const HAIR: Look = { color: '#2c2869', root: '#1d1a4c', tip: '#35319a', hi: '#8d92fa', strands: 0.7 };
const BACK: Look = { ...HAIR, color: '#262259', root: '#1b1846', tip: '#322d86' };
const GLOW: Look = { color: CYAN, root: '#2c2869', hi: '#8d92fa', strands: 0.2, glow: 0.3 };
/** Cyan on one side of her, magenta on the other. */
const streak = (side: number): Look => ({ ...GLOW, color: side < 0 ? '#22bdf0' : '#d83fd0', tip: side < 0 ? CYAN : PINK });

function hair(b: ModelBuilder): void {
  b.scalp(BodyPainter.around([[0, 40], [30, 34], [46, 10], [62, -14], [100, -30], [180, -34]]), BACK);

  // the back: a smooth round bob, with glowing strands that look out below it
  const back: Look = { ...BACK, sway: 0.3, swayFrom: 0.4, phase: 0, ink: 0.8 };
  curtain(b, fall([180, 180], 89, -44, 1.125), { half: 26, taper: 3, segs: 12 }, back);
  both((_, s) => {
    const a = (...az: number[]) => az.map((x) => x * s);
    curtain(b, fall(a(140, 145), 89, -45, 1.103), { half: 24, taper: 3, segs: 12 }, back);
    curtain(b, fall(a(106, 108), 89, -43, 1.125), { half: 22, taper: 3, segs: 12 }, back);
    curtain(b, fall(a(160, 163), 10, -55, 1.08), { half: 9, root: 0.2, taper: 2, segs: 7, slim: true }, { ...streak(s), sway: 0.4, swayFrom: 0.2 });
    curtain(b, fall(a(124, 127), 10, -56, 1.08), { half: 9, root: 0.2, taper: 2, segs: 7, slim: true }, { ...streak(-s), sway: 0.4, swayFrom: 0.2 });
    // light that runs down the dark hair, bending together with the strand below it
    const shine = (az: number[], under: number, look: Look) => curtain(b, fall(az, 36, -40, 1.142), { half: 2.6, root: 0.1, taper: 1.6, segs: 8, slim: true },
      { ...look, sway: 0.29, swayFrom: 0, pivot: fall([under, under], 36, 0, 1.125)[0], phase: 0, ink: 0 });
    shine(a(171, 168, 173), 180, streak(-s));
    shine(a(112, 114, 107), s * 106, streak(s));
    // the side, and the long lock that swings in front of the shoulder
    curtain(b, fall(a(74, 82, 78), 89, -46, 1.103), { half: 19, taper: 2.6, segs: 12 }, { ...HAIR, sway: 0.25, swayFrom: 0.4 });
    const swing: Look = { ...HAIR, sway: 0.25, swayFrom: 0.45, phase: 1, pivot: fall(a(62, 62), 24, 0, 1.125)[0] };
    curtain(b, fall(a(46, 60, 64, 40), 89, -50, 1.125, 0.02), { half: 15, taper: 2, segs: 12 }, swing);
    curtain(b, fall(a(50, 53, 33), 14, -54, 1.09, 0.02), { half: 8, root: 0.1, taper: 2, segs: 8, slim: true }, { ...streak(s), sway: 0.26, swayFrom: 0, phase: 1, pivot: swing.pivot });
    // cheek lock that curls below the eye, with light along its edge
    curtain(b, fall(a(35, 46, 50, 31), 87, -16, 1.078), { half: 11, taper: 1.8 }, HAIR);
    curtain(b, fall(a(39, 42, 28.5), 22, -17.5, 1.058), { half: 6, root: 0.2, taper: 1.8, segs: 7, slim: true }, streak(-s));
  });
  // fringe: a few broad, pointed strands; the middle one falls between the eyes
  const fringe: [az: number[], tip: number, half: number, r: number][] = [
    [[-20, -34, -39], 13, 10, 1.052], [[-12, -22, -21], 14, 11, 1.076], [[4, 14, 13], 13, 10, 1.052], [[-4, -7, 6], 3, 10, 1.076], [[14, 29, 33], 12, 12, 1.072],
  ];
  for (const [az, tip, half, r] of fringe) curtain(b, fall(az, 88, tip, r), { half, root: 0.9, belly: 0.55, taper: 2, segs: 9 }, HAIR);
  curtain(b, fall([-10, -5, 7], 34, 1.5, 1.060), { half: 7, root: 0.2, belly: 0.5, taper: 1.9, segs: 7, slim: true }, streak(-1));
  curtain(b, fall([-12, -20, -17], 34, 13.5, 1.056), { half: 9, root: 0.2, belly: 0.5, taper: 1.9, segs: 7, slim: true }, streak(1));
}

function ribbon(b: ModelBuilder): void {
  const knot = v(-0.67, 0.88, 0.33), out = v(-0.55, 0.35, 0.7);
  const silk: Record<'cyan' | 'pink', Look> = {
    cyan: { color: '#3fdcfb', root: '#1b9fe0', tip: '#5ce9ff', gloss: 0.1, glow: 0.3 },
    pink: { color: '#f951d2', root: '#a92fd0', tip: '#ff70dc', gloss: 0.1, glow: 0.3 },
  };
  const tails: ['cyan' | 'pink', V3[]][] = [
    ['pink', [v(-0.98, 0.62, 0.36), v(-1.20, 0.18, 0.26), v(-1.32, -0.34, 0.16)]],
    ['cyan', [v(-0.95, 0.54, 0.22), v(-1.13, 0.0, 0.10), v(-1.17, -0.64, 0.04)]],
    ['cyan', [v(-0.99, 0.64, 0.10), v(-1.24, 0.22, -0.14), v(-1.42, -0.22, -0.30)]],
    ['pink', [v(-0.90, 0.56, 0.02), v(-1.13, 0.02, -0.20), v(-1.24, -0.54, -0.34)]],
  ];
  tails.forEach(([c, path], i) => {
    b.lock([knot, ...path], { w: 0.09, root: 0.45, belly: 0.3, tip: 0.92, thick: 0.22, out, segs: 9, sides: 5 },
      { ...silk[c], kind: 'plain', sway: 1.15, wave: 0.13, phase: i * 0.8 });
  });
  // open loops that hang down, as wide bands
  const loop = (c: 'cyan' | 'pink', m: V3[]) => b.cord([knot, ...m], (t) => 0.035 + 0.055 * Math.sin(Math.PI * t), { ...silk[c], root: undefined, tip: undefined }, { closed: true, segs: 18, sides: 6, flat: 0.3 });
  loop('cyan', [v(-1.00, 0.92, 0.42), v(-1.24, 0.70, 0.44), v(-1.18, 0.48, 0.48), v(-0.94, 0.62, 0.50)]);
  loop('pink', [v(-0.90, 0.66, 0.58), v(-0.99, 0.38, 0.64), v(-0.80, 0.34, 0.74), v(-0.68, 0.60, 0.70)]);
  b.ball(knot, 0.105, { color: '#a877ff', gloss: 0.4, glow: 0.25 }, undefined, 8, 6);
}

export const neon: ChibiSpec = {
  skin: SKIN,
  skinShade: '#dcb8d4',
  ink: '#0f0c2c',
  rim: '#8fd8ff',
  hairShade: '#6a5fb8',
  mouth: { deep: '#46103c', inner: '#b03566', tongue: '#ff86a8' },
  face: {
    eye: { top: '#a83ad4', mid: '#22c0f2', low: '#b4f8ff', pupil: '#14509c' },
    eye2: { top: '#0f8fae', mid: '#d649e4', low: '#ffc4f6', pupil: '#5c1c94' },
    lash: '#15112f', lashTip: '#6a2a5c', brow: '#3a3585', blush: '#ff93b4', mouth: '#5a2848', tongue: '#ff86a8',
    smile: 'smile', eyeSize: 1.19, eyeY: 0.03, tilt: 0.03, lids: 0.12,
  },
  cloth(p) {
    const neck = level(BodyPainter.around([[0, -25], [12, -24.4], [48, -17], [80, -8], [180, -4]]));
    p.between(neck, null, p.gradient(-10, -88, '#1b1f58', '#1a2262', '#1c3a78', '#2a6f9c'));
    const glow = p.ctx.createLinearGradient(p.x(-50), 0, p.x(50), 0);
    glow.addColorStop(0, CYAN); glow.addColorStop(0.5, '#e8f4ff'); glow.addColorStop(1, PINK);
    p.ctx.beginPath();
    for (let a = -180; a <= 180; a++) p.ctx.lineTo(p.x(a), p.y(neck(a)));
    p.ctx.strokeStyle = glow; p.ctx.lineWidth = 1.2 * p.px; p.ctx.stroke();
  },
  parts(b) {
    hair(b);
    ribbon(b);
    b.arms({ sleeve: { color: NAVY }, hand: { color: '#222a70' } });
    b.feet({ leg: { color: NAVY }, shoe: { color: '#26327e', gloss: 0.5 } });
  },
};
