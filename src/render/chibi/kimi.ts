// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pac-Kimi: silver hair down to the floor that streams behind her, a big striped bow, white above and black below. */
import * as THREE from 'three';
import { BodyPainter } from './cloth';
import type { ChibiSpec } from './kit';
import { both, frame, front, sph, v, type Look, type ModelBuilder, type V3 } from './model';
import { curtain, fall, level, type CurtainShape } from './neon';

const SKIN = '#fcf4f1', PEARL = '#f6f4f7', BLACK = '#1b1d27';
const HAIR: Look = { color: '#dfe3f1', root: '#cbd1e4', tip: '#f0f3fc', hi: '#ffffff', strands: 0.55 };
const BACK: Look = { ...HAIR, color: '#d0d6e8', root: '#c0c8de', tip: '#e9edf9' };

function hair(b: ModelBuilder): void {
  b.scalp(BodyPainter.around([[0, 40], [30, 34], [46, 10], [62, -14], [100, -30], [180, -34]]), BACK, { azSegs: 26, elSegs: 6 });

  // Long waves from the crown to the floor that stream behind her when she runs. All of them turn about
  // one point: strands with pivots of their own would cut through each other.
  const flow = (look: Look, sway: number): Look => ({ ...look, sway, swayFrom: 0.33, wave: 0.11, phase: 0, pivot: v(0, 0.62, -0.72) });
  const long: Omit<CurtainShape, 'half'> = { belly: 0.6, tip: 0.12, taper: 2.8, segs: 17, wavy: true, full: 0.06 };
  curtain(b, [...fall([180, 180], 89, 0, 1.14), v(0, -0.40, -1.28), v(-0.15, -0.74, -1.30), v(0.20, -1.03, -1.36)], { ...long, half: 26 }, flow(BACK, 1));
  both((_, s) => {
    const x = (px: number, py: number, pz: number) => v(s * px, py, pz);
    const down = (az: number, r: number) => fall([s * az, s * az], 89, 0, r);
    // all ends curl to the same side, as if there were a little wind
    curtain(b, [...down(143, 1.10), x(0.71, -0.42, -0.96), v(s * 0.82 - 0.14, -0.74, -1.00), v(s * 0.80 + 0.21, -1.03, -1.08)], { ...long, half: 26 }, flow(BACK, 1));
    curtain(b, [...down(110, 1.14), x(1.21, -0.36, -0.45), v(s * 1.35 - 0.06, -0.68, -0.50), v(s * 1.36 - 0.02, -0.88, -0.54), v(s * 1.48 + 0.10, -1.03, -0.60)], { ...long, half: 23 }, flow(BACK, 0.9));
    // loose wisps between them
    for (const [az, px, pz, curl] of [[161, 0.44, -1.24, 0.34], [128, 1.08, -0.86, 0.24]]) {
      const from = fall([s * az, s * az], 20, -12, 1.13);
      curtain(b, [from[0], from[3], x(px, -0.50, pz), v(s * px - curl * 0.4, -0.80, pz - 0.05), v(s * px + curl, -1.02, pz - 0.10)], { half: 8, root: 0.2, belly: 0.5, taper: 2, segs: 11, wavy: true, slim: true, full: 0.02 },
        { ...flow(HAIR, 0.8), swayFrom: 0 });
    }
    // the side, with ends that curl outwards
    curtain(b, [...down(80, 1.095), x(1.20, -0.34, -0.12), x(1.35, -0.64, -0.10), x(1.32, -0.84, -0.06), x(1.48, -1.01, 0.0)], { ...long, half: 18, segs: 15 }, { ...flow(HAIR, 0.45), pivot: undefined });
    // the long wave in front of the shoulder
    curtain(b, [...fall([s * 44, s * 54, s * 60], 89, 12, 1.14), front(s * 0.87, -0.16, 1.17), front(s * 0.80, -0.44, 1.20), x(0.74, -0.74, 0.88), x(0.88, -1.00, 0.86)],
      { ...long, half: 15, belly: 0.5, full: 0.04, segs: 20 }, { ...HAIR, sway: 0.5, swayFrom: 0.38 });
    // cheek lock that curls below the eye
    curtain(b, fall([35, 46, 50, 32].map((az) => az * s), 87, -17, 1.078), { half: 11, taper: 1.8 }, HAIR);
  });
  // fringe: soft crossing strands that meet between the eyes
  const fringe: [az: number[], tip: number, half: number, r: number][] = [
    [[-20, -32, -37], 13, 10, 1.052], [[20, 32, 37], 13, 10, 1.052], [[-14, -21, -17], 12, 9, 1.072], [[14, 21, 19], 13, 9, 1.072], [[7, 8, -3], 6, 9, 1.052], [[-6, -9, 5], 3, 9, 1.080],
  ];
  for (const [az, tip, half, r] of fringe) curtain(b, fall(az, 88, tip, r), { half, root: 0.9, belly: 0.55, taper: 2, segs: 8 }, HAIR);
}

/** Big bow whose stripes follow the ribbon: the loops are built from slices, one above the other. */
function bow(b: ModelBuilder): void {
  const black = '#1a1b24', white = '#fbfbff';
  const ink: Look = { color: black, hi: white, kind: 'stripes', count: 2.49 };
  const knot = sph(-56, 50, 1.19), m = frame(knot, v(-0.48, 0.36, 0.80), 20), size = 0.60;
  const SLICES = 10, POINTS = 6;
  for (const s of [-1, 1]) {
    const rings: V3[][] = [];
    for (let i = 0; i < SLICES; i++) {
      const h = 1 - (2 * i) / (SLICES - 1);
      const at = (j: number, side: number) => {
        const t = j / (POINTS - 1), x = t * (1 - 0.20 * h * h);
        const tall = 0.13 + 0.40 * Math.sin((Math.PI / 2) * Math.min(1, x / 0.8)) - 0.10 * Math.max(0, x - 0.75);
        const deep = (0.10 + 0.24 * Math.sin(Math.PI * Math.min(1, 0.15 + x * 0.85))) * Math.sqrt(1 - 0.94 * h * h);
        return v(s * x * size, (h * tall + 0.10 * x) * size, (0.10 + side * deep) * size).applyMatrix4(m);
      };
      rings.push([...Array.from({ length: POINTS }, (_, j) => at(j, 1)), ...Array.from({ length: POINTS - 1 }, (_, j) => at(POINTS - 1 - j, j ? -0.6 : 0))]);
    }
    const middle = (r: V3[]) => r.reduce((a, p) => a.add(p), v(0, 0, 0)).multiplyScalar(1 / r.length);
    b.skin(rings, ink, { capA: middle(rings[0]), capB: middle(rings[SLICES - 1]) });
  }
  // tails: black silk with a white band on top
  for (const path of [[knot, front(-0.79, 0.50, 1.20), front(-0.90, 0.16, 1.22)], [knot, front(-0.60, 0.50, 1.20), front(-0.62, 0.22, 1.19)]]) {
    const hang: Look = { color: black, kind: 'plain', gloss: 0.1, sway: 0.5, wave: 0.03, phase: 0 };
    b.lock(path, { w: 0.135, root: 0.4, belly: 0.75, tip: 0.94, thick: 0.16, segs: 6, sides: 5 }, hang);
    b.lock(path.map((p) => p.clone().multiplyScalar(1.022)), { w: 0.050, root: 0.4, belly: 0.75, tip: 0.94, thick: 0.1, segs: 6, sides: 4 }, { ...hang, color: white, gloss: 0, ink: 0 });
  }
  b.ball(v(0, 0, 0.17 * size).applyMatrix4(m), v(0.105, 0.135, 0.10), { ...ink, count: 1.5 }, new THREE.Matrix4().extractRotation(m).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)), 10, 8);
}

export const kimi: ChibiSpec = {
  skin: SKIN,
  skinShade: '#ddcfda',
  ink: '#33354a',
  rim: '#b4bce4',
  hairShade: '#9aa1c8',
  mouth: { deep: '#54202e', inner: '#b84a58', tongue: '#ff949c' },
  face: {
    eye: { top: '#4a4e5e', mid: '#9a9eae', low: '#f0f2f8', pupil: '#363947' },
    lash: '#1f2029', lashTip: '#6a5058', brow: '#8a8fa6', blush: '#ffa8ac', mouth: '#4a3a44', tongue: '#ff949c',
    smile: 'smile', eyeSize: 1.16, eyeY: 0.035, tilt: 0.02,
  },
  cloth(p) {
    // the face melts into the white upper body
    p.between(() => 6, null, p.gradient(6, -26, `${PEARL}00`, PEARL));
    const waist = level(BodyPainter.around([[0, -40], [14, -39.4], [50, -34], [90, -27], [180, -22]]));
    p.between(waist, null, p.gradient(-25, -88, '#252834', BLACK, '#2b2f3e'));
    p.line(waist, 1.0, '#11121a');
  },
  parts(b) {
    hair(b);
    bow(b);
    b.arms({ sleeve: { color: PEARL }, hand: { color: SKIN } });
    b.feet({ leg: { color: PEARL }, shoe: { color: BLACK, gloss: 0.5 } });
  },
};
