// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pac-Claude: the eleven-ray starburst of JungleKit as a round friend with headphones and a scarf. */
import * as THREE from 'three';
import { BodyPainter } from './cloth';
import type { ChibiSpec } from './kit';
import { front, frame, sph, v, type Look, type ModelBuilder } from './model';

const SKIN = '#ffeadd', TERRA = '#d97757', CREAM = '#fff1e6', ESPRESSO = '#3a2620';
const RAY: Look = { color: '#ee9a72', root: '#ffcfa9', tip: '#b2553a', hi: '#ffe6cf', strands: 0 };
const TUFT: Look = { ...RAY, color: '#e08560', root: '#d2704d', tip: '#ec9f78', strands: 0.35 };

/** Direction from straight up, length and width of the eleven rays: uneven, like the original. */
const RAYS: [angle: number, length: number, width: number][] = [
  [-130, 0.36, 0.235], [-103, 0.50, 0.265], [-77, 0.43, 0.250], [-51, 0.58, 0.280], [-25, 0.47, 0.262], [1, 0.61, 0.285],
  [27, 0.49, 0.262], [52, 0.57, 0.280], [78, 0.44, 0.250], [104, 0.51, 0.265], [131, 0.35, 0.235],
];

function mane(b: ModelBuilder): void {
  b.scalp(BodyPainter.around([[0, 40], [26, 36], [44, 16], [60, -2], [90, -22], [180, -36]]), { ...TUFT, color: '#d2704e' });
  RAYS.forEach(([deg, len, w], i) => {
    const a = (deg * Math.PI) / 180, x = Math.sin(a), y = Math.cos(a);
    // every other ray sits a little further back, and each curls its own way
    const z = i % 2 ? -0.10 : -0.25, curl = ((i % 3) - 1) * 0.09;
    const at = (r: number, dz: number, turn: number) => v((x * r + y * turn) * 1.02, (y * r - x * turn) * 0.98, z + dz);
    b.lock([at(0.70, 0.16, 0), at(0.98, 0.10, curl * 0.2), at(1.0 + len * 0.55, 0.0, curl * 0.6), at(1.0 + len, -0.10, curl * 1.3)],
      { w, root: 0.8, belly: 0.5, round: true, tip: 0.78, taper: 2.4, thick: 0.6, out: v(x * 0.25, y * 0.25, 1), segs: 10, sides: 7 },
      { ...RAY, bone: 'ray', sway: 0.8, phase: i * 1.7 });
  });
  // smaller sun on the back of the head
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    // `tilt` degrees away from the middle of the back
    const on = (tilt: number, r: number) => { const k = (tilt * Math.PI) / 180; return v(Math.sin(a) * Math.sin(k), Math.cos(a) * Math.sin(k) * 0.96 + 0.10, -Math.cos(k)).multiplyScalar(r); };
    b.lock([on(6, 1.0), on(28, 1.09), on(50, 1.14), on(66, 1.27 + (i % 2) * 0.06)],
      { w: 0.25, root: 0.45, belly: 0.6, round: true, tip: 0.75, taper: 2.4, thick: 0.45, segs: 7, sides: 5 }, { ...RAY, bone: 'ray', sway: 0.2, phase: i * 2.1 });
  }
  b.ball(v(0, 0.12, -1.03), v(0.13, 0.13, 0.07), { color: '#f6c6a4', gloss: 0.3 }, undefined, 12, 5);
}

export const claude: ChibiSpec = {
  skin: SKIN,
  skinShade: '#f2bfa8',
  ink: '#4a221a',
  rim: '#ffd9b8',
  hairShade: '#c98a86',
  mouth: { deep: '#5c1d1c', inner: '#b83a48', tongue: '#ff9a86' },
  face: {
    eye: { top: '#2b1510', mid: '#8a5236', low: '#f0b07c', pupil: '#1e0d09' },
    lash: '#2b1510', lashTip: '#8a4030', brow: '#a5503a', blush: '#f58a68', mouth: '#6a2f24', tongue: '#ff9484',
    lids: 0, tilt: -0.012, smile: 'smile', glint: 'burst', eyeSize: 1.14, eyeY: 0.03,
  },
  cloth(p) {
    const line = BodyPainter.around([[0, -30], [40, -22], [90, -8], [180, 0]]);
    p.between(line, null, p.gradient(-10, -88, '#f6d3b8', '#eebb98', '#dd9a76'));
  },
  parts(b) {
    mane(b);
    // tufts on the forehead and at the temples
    for (const [az, el, w, s] of [[-47, 0, 0.15, 1], [-31, 18, 0.145, -1], [-12, 15, 0.155, -1], [8, 18, 0.16, 1], [28, 17, 0.145, 1], [47, 0, 0.15, -1]] as const) {
      const lift = Math.abs(az) > 40 ? 1.05 : 1.08;
      b.lock([sph(az * 0.4, 77, 1.05), sph(az * 0.85, 50, lift + 0.02), sph(az, el + 14, lift), sph(az + s * 5, el, 1.03)],
        { w, root: 0.55, belly: 0.6, round: true, tip: 0.6, thick: 0.4, segs: 8 }, TUFT);
    }
    // headphones: band over the head, cream cups, terracotta cushions
    const band = Array.from({ length: 9 }, (_, i) => { const a = ((i / 8) * 180 - 90) * (Math.PI / 180); return v(Math.sin(a) * 1.14, Math.cos(a) * 1.13 + 0.03, 0.12); });
    b.cord(band, 0.062, { color: CREAM, gloss: 0.5 }, { segs: 18, flat: 0.6 });
    for (const s of [-1, 1]) {
      const m = frame(v(s * 1.03, 0.04, 0.12), v(s, 0.04, 0.22));
      const turned = m.multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      b.lathe([[0.20, -0.06], [0.285, -0.02], [0.31, 0.05], [0.28, 0.11], [0.20, 0.13]], { color: TERRA, gloss: 0.1 }, turned, 14);
      b.lathe([[0.22, 0.09], [0.255, 0.13], [0.245, 0.19], [0.19, 0.235], [0.10, 0.25], [0, 0.254]], { color: CREAM, gloss: 0.5 }, turned, 14);
    }
    // scarf: two soft turns and a loose end
    const turnAt = (y: number, r: number, tilt: number) => Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * 360 + 180;
      const q = sph(a, y + tilt * Math.cos((a * Math.PI) / 180 + 0.6), r);
      return q;
    });
    const knit: Look = { color: CREAM, hi: TERRA, kind: 'knit', bone: 'jaw' };
    b.cord(turnAt(-46, 1.05, 3), 0.155, { ...knit, count: 9 }, { closed: true, segs: 28, sides: 6, flat: 0.8 });
    b.cord(turnAt(-33, 1.04, -4), 0.140, { ...knit, count: 9 }, { closed: true, segs: 28, sides: 6, flat: 0.8 });
    b.lock([front(0.50, -0.50, 1.10), v(0.66, -0.66, 0.70), v(0.76, -0.90, 0.60)], { w: 0.15, root: 0.85, belly: 0.5, tip: 0.95, thick: 0.4, segs: 7, sides: 8 }, { ...knit, count: 3, bone: 'head', sway: 0.7, wave: 0.05 });
    b.arms({ sleeve: { color: '#f3c9a8', gloss: 0 }, hand: { color: SKIN, gloss: 0 } });
    b.feet({ leg: { color: '#5e3d33' }, shoe: { color: ESPRESSO, gloss: 0.4 } });
  },
};

