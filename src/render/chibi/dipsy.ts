// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pac-Dipsy: twin buns with blossoms and tassels, straight bangs, round glasses, royal-blue qipao. */
import * as THREE from 'three';
import { BodyPainter } from './cloth';
import type { ChibiSpec } from './kit';
import { both, frame, front, sph, v, type Look, type ModelBuilder, type V3 } from './model';
import { BODY } from './shaders';

const SKIN = '#fff0e4', BLUE = '#2b62d6', DEEP = '#17388f', GOLD = '#f0c050', GOLD_INK = '#6b4312', INK = '#1f1522';
const DEG = Math.PI / 180;
const HAIR: Look = { color: '#45343a', root: '#38292f', tip: '#523f45', hi: '#a88a90', strands: 0.45 };
const BACK: Look = { ...HAIR, color: '#3f2f36', root: '#35272e', tip: '#4c3a41' };
const CORD: Look = { color: GOLD, hi: '#fff', gloss: 0.6 };

function hair(b: ModelBuilder): void {
  b.scalp(BodyPainter.around([[0, 36], [30, 32], [46, 2], [62, -8], [100, -10], [180, -8]]), BACK, { azSegs: 28 });

  // straight back hair, cut in one line above the blossoms of the dress
  for (const [az, layer] of [[180, 1], [153, 0], [-153, 0], [126, 1], [-126, 1]] as const) {
    const r = 1.07 + layer * 0.02;
    b.lock([sph(az, 52, 0.99), sph(az, 24, r), sph(az, 5, r + 0.01), sph(az, -15, r + 0.02)],
      { w: 0.33, root: 0.7, belly: 0.55, tip: 0.74, taper: 6, thick: 0.22, segs: 7, sides: 5 }, { ...BACK, sway: 0.18, swayFrom: 0.3 });
  }
  both((m) => {
    b.lock([sph(99, 52, 0.95), sph(99, 24, 1.07), sph(98, 2, 1.085), sph(96, -18, 1.10)].map(m),
      { w: 0.27, root: 0.7, belly: 0.5, tip: 0.55, taper: 5, thick: 0.24, segs: 7, sides: 5 }, { ...BACK, sway: 0.18, swayFrom: 0.3 });
    // long pointed lock in front of the shoulder
    b.lock([sph(48, 66, 1.0), sph(66, 34, 1.09), front(0.90, 0.02, 1.08), front(0.83, -0.22, 1.09), front(0.68, -0.48, 1.11)].map(m),
      { w: 0.19, root: 0.65, belly: 0.5, thick: 0.32, taper: 2.1, segs: 11 }, { ...HAIR, sway: 0.35, swayFrom: 0.4 });
    // the sweep from the parting to the temple
    b.lock([sph(12, 82, 1.055), sph(34, 54, 1.085), sph(44, 28, 1.075), sph(49, 5, 1.05)].map(m),
      { w: 0.14, root: 0.6, belly: 0.5, thick: 0.3, taper: 2, segs: 9 }, HAIR);
  });
  // bangs: blunt in the middle, pointed towards the temples
  const fringe: [az: number, el: number, w: number, layer: number, tip: number][] = [
    [-33, 14.5, 0.120, 0, 0.05], [-21, 14, 0.120, 1, 0.35], [-9.5, 12.5, 0.112, 0, 0.72],
    [0.5, 13, 0.112, 1, 0.78], [10.5, 12.5, 0.112, 0, 0.72], [21, 14, 0.120, 1, 0.35], [33, 14.5, 0.120, 0, 0.05],
  ];
  for (const [az, el, w, layer, tip] of fringe) {
    b.lock([sph(az * 0.6, 80, 1.045 + layer * 0.014), sph(az * 0.9, 52, 1.060 + layer * 0.022), sph(az, 30, 1.050 + layer * 0.020), sph(az * 1.03, el, 1.026 + layer * 0.016)],
      { w, root: 0.6, belly: 0.66, tip, thick: 0.26, taper: tip > 0.4 ? 6 : 2.2, segs: 7 }, HAIR);
  }
}

/** Bun, blossom and tassel on each side. */
function buns(b: ModelBuilder): void {
  both((m, s) => {
    const mid = v(0.80, 0.88, -0.08), up = v(0.52, 0.85, 0.05).normalize();
    const right = v(0, 0, 1).cross(up).normalize(), fwd = up.clone().cross(right);
    /** Point of the bun: angle around its axis (0 = towards the crown, 90 = front), elevation, distance. */
    const on = (a: number, el: number, r: number): V3 => {
      const c = Math.cos(el * DEG) * r;
      return mid.clone().addScaledVector(right, Math.cos(a * DEG) * c).addScaledVector(fwd, Math.sin(a * DEG) * c).addScaledVector(up, Math.sin(el * DEG) * r);
    };
    const centre = m(mid.clone()), out = (p: V3) => p.clone().sub(centre);
    const coil: Look = { ...HAIR, kind: 'hair', hi: '#7a6167', strands: 0.3 };
    b.ball(centre, 0.290, { ...coil, color: BACK.color }, undefined, 9, 5);
    /** Path wound around the bun between two angles, rising from `low` to `high`. */
    const wind = (from: number, to: number, low: number, high: number, r: number) =>
      Array.from({ length: 6 }, (_, i) => m(on(from + ((to - from) * i) / 5, low + ((high - low) * i) / 5, r)));
    // strands laid around it, one over the other
    for (const [from, to, low, high, w] of [[-25, 195, -30, 2, 0.130], [205, 335, -26, 18, 0.130], [200, 5, 6, 44, 0.130], [-20, 215, 42, 70, 0.115]] as const) {
      b.lock(wind(from, to, low, high, 0.288), { w, root: 0.35, belly: 0.45, tip: 0.1, taper: 2.2, thick: 0.40, out, segs: 8, sides: 5 }, coil);
    }
    b.lock(wind(142, 60, 14, 36, 0.345), { w: 0.026, root: 0.1, belly: 0.5, thick: 0.3, taper: 1.8, out, segs: 6, sides: 4 }, { kind: 'plain', gloss: 0, ink: 0, color: '#b0959a', root: '#5d484e', tip: '#5d484e' });
    // blue band around the foot of the bun
    b.cord([10, 60, 110, 170, 230, 280, 330].map((a) => m(on(a, -40, 0.345))), 0.040, { color: '#3f7cf0', gloss: 0.4 }, { closed: true, segs: 10, sides: 4 });
    blossom(b, frame(m(v(0.79, 0.76, 0.50)), v(s * 0.42, 0.34, 1), s * 8), 0.205);
    tassel(b, m(v(1.08, 0.60, 0.34)), s);
  });
}

function blossom(b: ModelBuilder, m: THREE.Matrix4, r: number): void {
  // blue leaves that show between the petals, seen from both sides
  const leaves = Array.from({ length: 30 }, (_, i): [number, number] => {
    const a = (i / 30) * Math.PI * 2 - Math.PI / 2, q = r * [1.10, 1.03, 0.82, 0.55, 0.82, 1.03][i % 6];
    return [Math.cos(a) * q, Math.sin(a) * q];
  });
  const blue: Look = { color: '#3f7cf0', glow: 0.1 };
  b.plate(leaves, blue, m, -0.004);
  b.plate(leaves.filter((_, i) => i % 6 !== 1 && i % 6 !== 5), blue, m.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI)), 0.030);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
    const p = m.clone().multiply(new THREE.Matrix4().makeRotationZ(a - Math.PI / 2)).multiply(new THREE.Matrix4().makeRotationX(0.22));
    b.ball(v(0, 0, 0), v(r * 0.33, r * 0.45, r * 0.15), { color: '#f7faff', root: '#ffffff', tip: '#b9ccf4', gloss: 0 }, p.multiply(new THREE.Matrix4().makeTranslation(0, r * 0.56, 0.02)), 6, 4);
  }
  b.ball(v(0, 0, 0), v(r * 0.2, r * 0.2, r * 0.17), { color: GOLD, gloss: 0.5 }, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.045)), 7, 4);
}

/** Two gold loops, a bead and the tassel swing together from `at`. */
function tassel(b: ModelBuilder, at: V3, s: number): void {
  // a far negative start makes the bend equal everywhere: the whole thing turns stiffly about `at`
  const hang = { pivot: at, sway: 0.62, swayFrom: -30, phase: s > 0 ? 0.4 : 1.5 };
  const p = (x: number, y: number, z = 0) => v(at.x + s * x, at.y + y, at.z + z);
  b.cord([p(0, 0), p(-0.085, -0.055, 0.02), p(-0.055, -0.135, 0.02), p(0.005, -0.075, 0.02)], 0.019, { ...CORD, ...hang }, { closed: true, segs: 10, sides: 4 });
  b.cord([p(0, 0), p(0.095, 0.0, 0.02), p(0.115, -0.085, 0.02), p(0.035, -0.080, 0.02)], 0.019, { ...CORD, ...hang }, { closed: true, segs: 10, sides: 4 });
  b.ball(p(0.03, -0.185), 0.052, { color: '#3f7cf0', gloss: 0.8, ...hang }, undefined, 8, 4);
  b.lock([p(0.03, -0.205), p(0.035, -0.38), p(0.05, -0.62)], { w: 0.088, root: 0.40, belly: 0.82, tip: 0.94, taper: 6, thick: 0.8, full: true, out: v(0, 0, 1), segs: 7, sides: 8 },
    { kind: 'stripes', count: 1, color: '#f7cd58', root: '#ffe28c', tip: '#e2a83c', hi: '#2a62ea', ...hang });
}

/** Thin round rims that follow the curve of the face, a bridge and temples that vanish in the hair. */
function glasses(b: ModelBuilder): void {
  const RIM: Look = { color: '#3d2a2e', gloss: 0, ink: 0.25 };
  const cx = 0.372, cy = 0.022, r = 0.262, lift = 1.07;
  both((m) => {
    b.cord(Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return m(front(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.98, lift)); }), 0.0105, RIM, { closed: true, segs: 24, sides: 4 });
    b.cord([m(front(cx + r, cy + 0.02, lift)), m(sph(54, 3, 1.09)), m(sph(68, 4, 1.05))], 0.0095, RIM, { segs: 4, sides: 4 });
  });
  b.cord([front(-(cx - r), cy + 0.045, lift), front(0, cy + 0.078, lift + 0.02), front(cx - r, cy + 0.045, lift)], 0.0105, RIM, { segs: 6, sides: 4 });
}

/** Draws in an upright frame on the cloth: units are body radii, y up, the origin at (az, el). */
function stamp(p: BodyPainter, az: number, el: number, roll: number, size: number, draw: (c: CanvasRenderingContext2D) => void): void {
  const sx = (p.x(1) - p.x(0)) / DEG / Math.cos(el * DEG) / BODY.x, sy = p.px / DEG / BODY.y;
  // whatever crosses the seam at the back is drawn on both edges of the canvas
  for (const a of Math.abs(az) > 140 ? [az, az - Math.sign(az) * 360] : [az]) {
    p.ctx.save();
    p.ctx.translate(p.x(a), p.y(el));
    p.ctx.scale(sx * size, -sy * size);
    p.ctx.rotate(roll * DEG);
    draw(p.ctx);
    p.ctx.restore();
  }
}

/** The same at a point seen at (x, y) from the front. */
function stampAt(p: BodyPainter, x: number, y: number, roll: number, size: number, draw: (c: CanvasRenderingContext2D) => void): void {
  const q = front(x, y);
  stamp(p, Math.atan2(q.x / BODY.x, q.z) / DEG, Math.asin(q.y / BODY.y) / DEG, roll, size, draw);
}

/** Five notched petals around a dotted heart, radius 1. */
function flower(light: string, mid: string, line: string): (c: CanvasRenderingContext2D) => void {
  return (c) => {
    for (let i = 0; i < 5; i++) {
      c.rotate((Math.PI * 2) / 5);
      c.beginPath();
      c.moveTo(0, 0.08);
      c.bezierCurveTo(-0.62, 0.30, -0.52, 0.96, -0.14, 1.0); c.lineTo(0, 0.84); c.lineTo(0.14, 1.0); c.bezierCurveTo(0.52, 0.96, 0.62, 0.30, 0, 0.08);
      const g = c.createRadialGradient(0, 0, 0.1, 0, 0, 1);
      g.addColorStop(0, mid); g.addColorStop(0.75, light);
      c.fillStyle = g; c.fill(); c.strokeStyle = line; c.lineWidth = 0.09; c.stroke();
    }
    c.beginPath(); c.arc(0, 0, 0.2, 0, 7); c.fillStyle = line; c.fill();
    c.fillStyle = '#fff6d8';
    for (let i = 0; i < 5; i++) { const a = i * 1.2566; c.beginPath(); c.arc(Math.sin(a) * 0.3, Math.cos(a) * 0.3, 0.07, 0, 7); c.fill(); }
  };
}

function qipao(p: BodyPainter): void {
  const top = BodyPainter.around([[0, -31], [4, -27.5], [9, -21], [15, -18.5], [32, -14.5], [60, -7], [100, -1], [180, 1]]);
  p.between(top, null, p.gradient(0, -88, '#3a74e6', BLUE, '#2453bd', DEEP, DEEP));

  // rows of round waves, each row covering the feet of the one above
  const scale = (c: CanvasRenderingContext2D) => {
    c.beginPath(); c.arc(0, 0, 1, 0, 7); c.fillStyle = '#1d46a8'; c.fill();
    for (const [r, w, col] of [[0.94, 0.14, '#f4f8ff'], [0.70, 0.075, '#a9c8ff'], [0.50, 0.07, '#a9c8ff'], [0.30, 0.07, '#7fa8f0']] as const) {
      c.beginPath(); c.arc(0, 0, r, 0, 7); c.strokeStyle = col; c.lineWidth = w; c.stroke();
    }
  };
  const n = 12, waves = (el: number, shift: number, on: (az: number) => boolean) => {
    for (let i = 0; i < n; i++) {
      const az = ((i + shift) / n) * 360 - 180;
      if (on(az)) stamp(p, az, el, 0, (Math.PI / n) * 1.08 * Math.cos(el * DEG), scale);
    }
  };
  waves(-47, 0, (az) => Math.abs(az) < 10);
  waves(-53, 0.5, (az) => Math.abs(az) < 20 || Math.abs(az) > 100);
  waves(-59, 0, () => true);
  waves(-65, 0.5, () => true);
  waves(-71, 0, () => true);

  // sprays of blossoms: gold on the front and the back, small white ones between them
  const gold = flower('#fbe2a6', '#d9a94e', '#8a5a20'), white = flower('#ffffff', '#c4d6fa', '#7f9ede');
  const twig = (points: [number, number][]) => { p.path(points, false); p.stroke('#d9c088', 0.55); };
  twig([[0.24, -0.70], [0.42, -0.58], [0.62, -0.50], [0.78, -0.30]]);
  twig([[0.42, -0.58], [0.46, -0.44]]);
  for (const [x, y, r, roll] of [[0.40, -0.60, 0.115, 10], [0.63, -0.47, 0.120, 40], [-0.74, -0.38, 0.115, 20], [-0.50, -0.78, 0.085, 0]] as const) stampAt(p, x, y, roll, r, gold);
  for (const [x, y, r, roll] of [[0.45, -0.42, 0.055, 0], [0.80, -0.26, 0.06, 30], [-0.56, -0.40, 0.055, 15], [0.24, -0.71, 0.05, 30]] as const) stampAt(p, x, y, roll, r, white);
  for (const [az, el, r, roll] of [[96, -26, 0.12, 5], [-96, -30, 0.12, 30], [126, -34, 0.12, 0], [-124, -36, 0.12, 50], [160, -34, 0.13, 20], [-162, -36, 0.12, 44]] as const) stamp(p, az, el, roll, r, gold);
  for (const [az, el, r] of [[111, -36, 0.06], [-110, -30, 0.06], [143, -30, 0.055], [-143, -30, 0.055], [180, -31, 0.065]] as const) stamp(p, az, el, 12, r, white);

  // gold piping and the closing that runs down to the side
  const placket: [number, number][] = [[0.0, -0.50], [-0.16, -0.555], [-0.36, -0.60], [-0.58, -0.70], [-0.66, -0.74]];
  for (const [w, col] of [[2.1, GOLD_INK], [1.25, GOLD], [0.4, '#fff2c0']] as const) {
    p.line((a) => top(a) - 0.5, w * 1.15, col);
    p.path(placket, false); p.stroke(col, w);
  }
  p.line((a) => top(a) - 3.4, 0.55, '#d9a94e');

  // frog buttons
  const frog = (c: CanvasRenderingContext2D) => {
    const shape = () => {
      c.beginPath();
      for (const s of [-1, 1]) { c.moveTo(s * 0.03, -0.012); c.lineTo(s * 0.115, -0.012); c.moveTo(s * 0.03, 0.012); c.lineTo(s * 0.115, 0.012); c.moveTo(s * 0.178, 0); c.arc(s * 0.145, 0, 0.033, 0, 7); }
      c.moveTo(0.026, 0); c.arc(0, 0, 0.026, 0, 7);
    };
    shape(); c.strokeStyle = GOLD_INK; c.lineWidth = 0.052; c.stroke();
    shape(); c.strokeStyle = GOLD; c.lineWidth = 0.026; c.stroke();
    c.beginPath(); c.arc(-0.006, 0.008, 0.011, 0, 7); c.fillStyle = '#fff6d0'; c.fill();
  };
  stampAt(p, 0, -0.505, 0, 1.05, frog);
  stampAt(p, -0.30, -0.585, -62, 0.92, frog);
  stampAt(p, -0.47, -0.648, -62, 0.92, frog);
}

export const dipsy: ChibiSpec = {
  skin: SKIN,
  skinShade: '#efc2b4',
  ink: INK,
  rim: '#c9d6ff',
  hairShade: '#6a5068',
  mouth: { deep: '#561530', inner: '#bd3f58', tongue: '#ff8a9a' },
  face: {
    eye: { top: '#40312f', mid: '#8b7768', low: '#eadcc6', pupil: '#2b1f22' },
    lash: '#241820', lashTip: '#7a4038', brow: '#4a3438', blush: '#ff9ca4', mouth: '#6a3440', tongue: '#ff8494',
    lids: 0.12, tilt: 0.02, smile: 'smile', eyeX: 0.362, eyeY: 0.020, eyeSize: 1.02,
    extra(c) {
      // a breath of glass with two slanted glints
      for (const s of [-1, 1]) {
        c.save();
        c.beginPath(); c.ellipse(s * 0.39, 0.022, 0.262, 0.255, 0, 0, 7); c.clip();
        c.fillStyle = 'rgba(214,232,255,0.13)'; c.fillRect(-1, -1, 2, 2);
        c.fillStyle = 'rgba(255,255,255,0.42)';
        for (const [x, w] of [[0.155, 0.040], [0.215, 0.018]] as const) {
          const q = s * 0.39 + x;
          c.beginPath(); c.moveTo(q, 0.3); c.lineTo(q + w, 0.3); c.lineTo(q + w - 0.14, 0.09); c.lineTo(q - 0.14, 0.09); c.closePath(); c.fill();
        }
        c.restore();
      }
    },
  },
  cloth: qipao,
  parts(b) {
    hair(b);
    buns(b);
    glasses(b);
    b.arms({ sleeve: { color: BLUE }, cuff: { color: GOLD, gloss: 0.2 }, hand: { color: SKIN } });
    b.feet({ leg: { color: SKIN }, shoe: { color: '#2450b4', gloss: 0.3 } });
  },
};
