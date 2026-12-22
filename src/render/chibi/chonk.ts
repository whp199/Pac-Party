// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pac-Chonk: a mane of fiery tufts, big cat ears, golden bell, checked tummy and a fluffy tail. */
import * as THREE from 'three';
import { rng } from '../toon';
import { BodyPainter } from './cloth';
import type { ChibiSpec } from './kit';
import { both, frame, front, sph, v, type Look, type ModelBuilder, type V3 } from './model';

const SKIN = '#ffe9d6', FIRE = '#f5841f', CREAM = '#fff1da', RED = '#d8262c', DARK_RED = '#8e1420', GOLD = '#f8c22e', INK = '#5a1c10';
const HAIR: Look = { color: FIRE, root: '#e2641a', tip: '#ffa83c', hi: '#ffe07a', strands: 0.45 };
const MANE: Look = { ...HAIR, color: '#ea7118', root: '#d2541a', tip: '#ff9a30' };

type Tuft = [az: number, from: number, el: number, out: number, w: number, turn: number];

function mane(b: ModelBuilder): void {
  b.scalp(BodyPainter.around([[0, 38], [28, 34], [44, 8], [62, -10], [100, -20], [180, -24]]), { ...MANE, color: '#d95f16' }, { azSegs: 28 });
  /** A pointed tuft that starts at elevation `from` and flicks away from the head at `el`. */
  const tuft = ([az, from, el, out, w, turn]: Tuft, look: Look) => {
    const mid = (from + el) / 2;
    b.lock([sph(az - turn * 0.6, from, 0.97), sph(az - turn * 0.25, mid + 7, 1.12), sph(az + turn * 0.3, el + 9, 1.05 + (out - 1) * 0.45), sph(az + turn, el, out)],
      { w, root: 0.55, belly: 0.42, thick: 0.4, taper: 1.7, segs: 7, sides: 5 }, look);
  };
  // the back: three rows, each hiding the roots of the one below
  for (const t of [
    [180, 20, -34, 1.30, 0.26, 6], [148, 20, -32, 1.32, 0.25, 10], [-148, 20, -32, 1.32, 0.25, -10], [118, 18, -28, 1.33, 0.24, 8], [-118, 18, -28, 1.33, 0.24, -8],
  ] as Tuft[]) tuft(t, { ...MANE, sway: 0.3, swayFrom: 0.3 });
  for (const t of [
    [164, 48, -8, 1.34, 0.27, -8], [-164, 48, -8, 1.34, 0.27, 8], [133, 46, -5, 1.36, 0.25, -6], [-133, 46, -5, 1.36, 0.25, 6],
  ] as Tuft[]) tuft(t, { ...MANE, sway: 0.25, swayFrom: 0.3 });
  for (const t of [[180, 86, 20, 1.30, 0.29, 8], [140, 84, 22, 1.32, 0.28, 10], [-140, 84, 22, 1.32, 0.28, -10]] as Tuft[]) tuft(t, HAIR);

  both((m, s) => {
    // cheeks: a fan of spikes that makes the round silhouette wild
    const spike = (path: V3[], w: number, look: Look, belly = 0.4) => b.lock(path.map(m), { w, root: 0.55, belly, thick: 0.4, taper: 1.6, segs: 7, sides: 6 }, look);
    spike([sph(84, 62, 0.97), sph(88, 34, 1.12), v(1.24, 0.34, 0.0), v(1.46, 0.27, 0.02)], 0.21, { ...MANE, sway: 0.2, swayFrom: 0.4 });
    spike([sph(88, 44, 0.97), sph(90, 14, 1.13), v(1.27, 0.02, 0.04), v(1.47, -0.10, 0.06)], 0.21, { ...MANE, sway: 0.22, swayFrom: 0.4 });
    spike([sph(76, 34, 1.0), sph(80, 2, 1.12), v(1.17, -0.24, 0.18), v(1.29, -0.42, 0.20)], 0.19, { ...MANE, sway: 0.25, swayFrom: 0.4 });
    spike([sph(52, 66, 1.0), sph(66, 36, 1.12), v(1.13, 0.20, 0.42), v(1.30, 0.10, 0.44)], 0.19, HAIR);
    spike([sph(50, 60, 1.02), sph(62, 24, 1.12), front(0.92, -0.04, 1.13), front(0.91, -0.26, 1.24)], 0.18, { ...HAIR, sway: 0.25, swayFrom: 0.4 });
    // the lock in front of the ear, down to the collar
    spike([sph(30, 74, 1.045), sph(48, 42, 1.10), sph(53, 8, 1.09), front(0.72 - s * 0.01, -0.36, 1.09)], 0.165, { ...HAIR, sway: 0.2, swayFrom: 0.4 }, 0.5);
  });
  // fringe: uneven points, a long one in the middle that hangs between the eyes
  const fringe: [az: number, el: number, w: number, layer: number, turn: number][] = [
    [-42, 9, 0.135, 0, -4], [-29, 15, 0.140, 1, 3], [-15, 13, 0.135, 0, -4], [30, 14, 0.145, 1, -4], [43, 9, 0.135, 0, 4], [16, 13, 0.135, 0, 5], [2, 7, 0.150, 1, -5],
  ];
  for (const [az, el, w, layer, turn] of fringe) {
    b.lock([sph(az * 0.35, 80, 1.05 + layer * 0.014), sph(az * 0.8, 54, 1.075 + layer * 0.02), sph(az * 0.98, 31, 1.060 + layer * 0.02), sph(az + turn, el, 1.030 + layer * 0.014)],
      { w, root: 0.5, belly: 0.55, thick: 0.32, taper: 1.7, segs: 8 }, HAIR);
  }
  // two cowlicks on the crown
  b.lock([v(0.02, 0.94, 0.12), v(0.0, 1.12, 0.12), v(-0.16, 1.24, 0.14), v(-0.36, 1.19, 0.18)], { w: 0.085, root: 0.6, belly: 0.4, thick: 0.5, taper: 1.6, segs: 9, sides: 5, out: v(0, 0, 1) }, { ...HAIR, sway: 0.5, wave: 0.02 });
  b.lock([v(0.04, 0.94, 0.10), v(0.10, 1.07, 0.10), v(0.24, 1.12, 0.13)], { w: 0.07, root: 0.6, belly: 0.4, thick: 0.5, taper: 1.6, segs: 6, sides: 5, out: v(0, 0, 1) }, { ...HAIR, sway: 0.4 });
}

/**
 * One cat ear. All its parts share one measure along the ear, so that they bend together: the tip
 * quivers a little all the time and folds back when she runs.
 */
function ear(b: ModelBuilder, m: (p: V3) => V3, s: 1 | -1): void {
  const outer = [v(0.96, 0.44, -0.04), v(1.06, 0.86, 0.02), v(1.09, 1.40, 0.10)], inner = [v(0.30, 0.90, 0.04), v(0.66, 1.16, 0.07), v(1.09, 1.40, 0.10)];
  const edge = (q: V3[], t: number) => q[0].clone().multiplyScalar((1 - t) ** 2).addScaledVector(q[1], 2 * t * (1 - t)).addScaledVector(q[2], t * t);
  const pivot = m(v(0.66, 0.70, 0));
  const alive = { pivot, sway: 0.34, wave: 0.14, phase: s > 0 ? 0.3 : 2.6 };
  /** Section at height t: k runs 0..1 from the outer to the inner edge, z is the distance in front. */
  const at = (t: number, k: number, z: number) => m(edge(outer, t).lerp(edge(inner, t), k).add(v(0, 0, z)));
  const heights = [0, 0.16, 0.34, 0.52, 0.70, 0.86, 0.96];
  b.skin(heights.map((t) => { const d = 1 - t; return [at(t, 0, 0.03 * d), at(t, 0.12, -0.13 * d), at(t, 0.5, -0.30 * d), at(t, 0.88, -0.13 * d), at(t, 1, 0.03 * d), at(t, 0.8, 0.0), at(t, 0.5, -0.03 * d), at(t, 0.2, 0.0)]; }),
    { ...alive, kind: 'plain', gloss: 0, color: FIRE, root: '#e2691a', tip: '#d9540f' }, { along: (i) => heights[i], capA: at(0, 0.5, -0.05), capB: at(1, 0.5, 0) });
  // pink skin inside, a little smaller than the ear
  const skinAt = [0.02, 0.2, 0.42, 0.64, 0.84];
  b.skin(skinAt.map((t) => { const e = 0.13 + t * 0.10; return [at(t, e, 0.034 * (1 - t) + 0.012), at(t, 0.5, 0.022), at(t, 1 - e, 0.034 * (1 - t) + 0.012), at(t, 0.5, -0.02)]; }),
    { ...alive, kind: 'plain', gloss: 0, ink: 0.5, color: '#ffa896', root: '#f58c7c', tip: '#ffb8a4' }, { along: (i) => skinAt[i], capA: at(0, 0.5, 0.02), capB: at(0.90, 0.5, 0.02) });
  // cream fluff that grows from the inner edge across the ear
  for (const [k0, k1, t1, w, z] of [[0.86, 0.62, 0.62, 0.085, 0.05], [0.72, 0.40, 0.50, 0.10, 0.075], [0.58, 0.24, 0.32, 0.10, 0.095], [0.86, 0.80, 0.34, 0.10, 0.10]] as const) {
    b.lock([at(0.0, k0, 0.03), at(t1 * 0.5, (k0 + k1) / 2 + 0.04, z + 0.02), at(t1, k1, z)], { w, root: 0.8, belly: 0.4, thick: 0.4, taper: 1.6, segs: 5, sides: 5, out: v(0, 0, 1) },
      { kind: 'plain', gloss: 0, color: CREAM, root: '#ffdcb4', tip: '#ffffff', ink: 0.7, pivot, sway: 0.34 * t1, wave: alive.wave * t1 * t1, phase: alive.phase });
  }
  // ragged fur where the ear grows out of the hair
  for (const [p0, p1, p2] of [
    [v(0.95, 0.50, 0.03), v(1.07, 0.62, 0.05), v(1.17, 0.74, 0.05)], [v(0.52, 0.94, 0.08), v(0.58, 1.10, 0.09), v(0.52, 1.24, 0.09)],
  ]) b.lock([p0, p1, p2].map(m), { w: 0.10, root: 0.9, belly: 0.3, thick: 0.45, taper: 1.5, segs: 5, sides: 5, out: v(0, 0, 1) }, { ...HAIR, kind: 'plain', gloss: 0 });
}

function bell(b: ModelBuilder): void {
  const at = front(0, -0.545, 1.125), r = 0.158;
  const m = frame(at, v(0, -0.12, 1));
  const metal: Look = { color: GOLD, root: '#ffeda0', tip: '#c47816', gloss: 1, bone: 'jaw', pivot: at };
  const place = (x: number, y: number, z: number) => v(x, y, z).applyMatrix4(m);
  b.cord([place(-0.035, r * 0.8, 0), place(-0.045, r * 1.22, -0.01), place(0.0, r * 1.52, -0.02), place(0.045, r * 1.22, -0.01), place(0.035, r * 0.8, 0)], 0.027, { ...metal, gloss: 0.3 }, { segs: 8, sides: 5 });
  b.ball(at, r, metal, new THREE.Matrix4().extractRotation(m), 14, 9);
  // the seam around the middle
  b.lathe([[r * 0.95, -0.036], [r * 1.14, -0.024], [r * 1.14, 0.014], [r * 0.95, 0.026]], { ...metal, root: undefined, tip: undefined, color: '#ffd862', gloss: 0.4 }, m, 18);
  // hole and slot
  const dark: Look = { color: '#4a1c0e', bone: 'jaw', pivot: at };
  b.plate(Array.from({ length: 10 }, (_, i): [number, number] => { const a = (i / 10) * Math.PI * 2; return [Math.cos(a) * 0.036, -0.072 + Math.sin(a) * 0.036]; }), dark, m, r * 0.97);
  b.plate([[-0.014, -0.08], [0.014, -0.08], [0.014, -0.122], [-0.014, -0.122]], dark, m, r * 0.86);
}

/** Curls up behind her; it wags while she stands and streams while she runs. */
function tail(b: ModelBuilder): void {
  const pivot = v(0, -0.46, -0.9), phase = 0.8;
  const path = [v(0.0, -0.46, -0.86), v(0.05, -0.50, -1.22), v(0.16, -0.22, -1.48), v(0.22, 0.14, -1.48), v(0.10, 0.44, -1.34)];
  // less than one colour pair: orange up to 0.6 of the length, then cream
  b.lock(path, { w: 0.215, root: 0.42, belly: 0.66, thick: 1, full: true, taper: 1.8, segs: 12, sides: 8, out: v(0, 1, 0) },
    { pivot, phase, sway: 0.45, wave: 0.16, kind: 'stripes', count: 0.5 / 0.6, color: FIRE, root: '#d9581a', hi: CREAM });
  // cream tufts that hang over the border make it ragged; they move like the tail does at that place
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
  for (const [x, z] of [[1, 0.25], [-1, 0.2], [0.45, -1], [-0.5, -0.9]] as const) {
    const out = v(x, 0, z).normalize();
    const on = (t: number, r: number) => curve.getPointAt(t).addScaledVector(out, r);
    b.lock([on(0.74, 0.13), on(0.66, 0.205), on(0.50, 0.225)], { w: 0.115, root: 0.7, belly: 0.35, thick: 0.35, taper: 1.5, segs: 5, sides: 5, out },
      { kind: 'plain', gloss: 0, color: CREAM, tip: '#ffe2ba', ink: 0.7, pivot, phase, sway: 0.24, swayFrom: -30, wave: 0.06 });
  }
}

const CHECKS = ['#ffb734', '#ffb734', '#f7931e', '#f7931e', '#ffd250', '#e06a1a', '#c94418', '#a92c18'];

/** Squares on the ball: rows get lower towards the bottom, as the columns get narrower there. */
function checks(p: BodyPainter): void {
  const random = rng(9), n = 48, w = 360 / n, c = p.ctx;
  let el = 6, before = -1;
  while (el > -84) {
    const h = w * Math.cos((el * Math.PI) / 180) * 1.05;
    for (let i = 0; i < n; i++) {
      // neighbours differ, so that every square can be read
      let k = Math.floor(random() * CHECKS.length);
      if (CHECKS[k] === CHECKS[before]) k = (k + 3) % CHECKS.length;
      before = k;
      c.fillStyle = CHECKS[k];
      c.fillRect(p.x(-180 + i * w) - 0.5, p.y(el) - 0.5, p.x(w) - p.x(0) + 1, p.y(el - h) - p.y(el) + 1);
    }
    el -= h;
  }
}

function clothes(p: BodyPainter): void {
  const top = BodyPainter.around([[0, -25], [20, -22.5], [45, -14], [75, -6], [120, 0], [180, 2]]);
  const hem = (az: number) => top(az) - 9;
  // clip the checks to the body below the collar
  p.ctx.save();
  p.between(top, null, '#f7931e');
  p.ctx.clip();
  checks(p);
  p.ctx.restore();
  p.between(top, null, p.gradient(-20, -88, '#ffffff00', '#7a1c1000', '#7a1c1066'));
  p.line((a) => hem(a) - 1.2, 2.2, '#5a1c1044');
  p.between(top, hem, p.gradient(2, -36, '#e8323a', RED, '#c01c28'));
  p.line((a) => top(a) - 2.4, 1.3, '#ff6a62');
  p.line((a) => hem(a) + 1.2, 1.8, DARK_RED);
  p.line(top, 0.9, INK);
  p.line(hem, 0.9, INK);
}

export const chonk: ChibiSpec = {
  skin: SKIN,
  skinShade: '#f5b690',
  ink: INK,
  rim: '#ffe6a8',
  hairShade: '#c25a3c',
  mouth: { deep: '#5c1418', inner: '#c23a44', tongue: '#ff8f8a' },
  face: {
    eye: { top: '#8a3f0c', mid: '#ee9a18', low: '#ffec8a', pupil: '#4a1c08' },
    lash: '#3a140c', lashTip: '#8a3418', brow: '#a8461a', blush: '#ff8f78', mouth: '#6e2418', tongue: '#ff8a86',
    lids: 0, tilt: 0.045, smile: 'cat', eyeX: 0.350, eyeY: 0.030, eyeSize: 1.12,
    extra(c, expr) {
      if (expr !== 'idle' && expr !== 'happy' && expr !== 'sparkle') return;
      // the cat mouth hangs open a little, with a fang
      c.save();
      c.translate(0, -0.170);
      if (expr !== 'sparkle') {
        c.beginPath(); c.moveTo(-0.070, -0.026); c.quadraticCurveTo(-0.025, -0.036, 0, 0.0); c.quadraticCurveTo(0.025, -0.036, 0.070, -0.026);
        c.bezierCurveTo(0.066, -0.138, -0.066, -0.138, -0.070, -0.026); c.closePath();
        c.fillStyle = '#a8303c'; c.fill(); c.strokeStyle = '#6e2418'; c.lineWidth = 0.013; c.stroke();
        c.save(); c.clip(); c.beginPath(); c.ellipse(0, -0.108, 0.046, 0.040, 0, 0, 7); c.fillStyle = '#ff8a86'; c.fill(); c.restore();
      }
      if (expr === 'sparkle') {
        // the laugh of the kit gets the curled upper lip of a cat
        c.strokeStyle = '#6e2418'; c.lineWidth = 0.020;
        for (const s of [-1, 1]) { c.beginPath(); c.moveTo(0, 0.020); c.bezierCurveTo(s * 0.010, -0.030, s * 0.085, -0.030, s * 0.118, 0.034); c.stroke(); }
      }
      c.beginPath(); c.moveTo(0.030, -0.024); c.lineTo(0.062, -0.028); c.lineTo(0.048, -0.062); c.closePath(); c.fillStyle = '#ffffff'; c.fill();
      c.restore();
    },
  },
  cloth: clothes,
  parts(b) {
    mane(b);
    both((m, s) => ear(b, m, s));
    bell(b);
    tail(b);
    b.arms({ sleeve: { color: '#ffd9b8' }, hand: { color: SKIN } });
    b.feet({ leg: { color: SKIN }, shoe: { color: '#ffdcc0', gloss: 0.2 } });
  },
};
