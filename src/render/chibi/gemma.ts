// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pac-Gemma: sky-blue waves, navy beret with the four-colour pin, cream sailor dress, smug eyes. */
import * as THREE from 'three';
import { BodyPainter } from './cloth';
import type { ChibiSpec } from './kit';
import { both, frame, front, sph, v, type Look, type ModelBuilder, type V3 } from './model';

const NAVY = '#26324d', SKIN = '#fff0e6', CREAM = '#fbeed0', WHITE = '#fdfdff';
const HAIR: Look = { color: '#86d4f9', root: '#5fbcf0', tip: '#a6e4ff', hi: '#f2fcff' };
const BACK: Look = { ...HAIR, color: '#6cc3f2', root: '#4facea', tip: '#8fd8fb' };

function hair(b: ModelBuilder): void {
  b.scalp(BodyPainter.around([[0, 36], [30, 32], [46, 4], [62, -14], [100, -30], [180, -34]]), BACK);

  // long waves behind the back, wider than the body, with ends that curl outwards
  for (const az of [180, 146, -146]) {
    const k = az === 180 ? 0 : Math.sign(az);
    b.lock([sph(az, 46, 1.0), sph(az, 6, 1.13), v(k * 0.72, -0.42, -1.0), v(k * 0.84, -0.72, -0.92), v(k * 1.08, -0.98, -0.98)],
      { w: 0.40, root: 0.75, belly: 0.4, thick: 0.3, taper: 2.4, segs: 9, sides: 5 }, { ...BACK, sway: 0.55, swayFrom: 0.25 });
  }
  both((m, s) => {
    // the wide wave at the side
    b.lock([sph(112, 50, 0.94), sph(108, 8, 1.13), v(1.22, -0.28, -0.20), v(1.24, -0.62, -0.14), v(1.36, -0.97, -0.16)].map(m),
      { w: 0.34, root: 0.7, belly: 0.45, thick: 0.34, taper: 2.4, segs: 14, sides: 5 }, { ...BACK, sway: 0.55, swayFrom: 0.3 });
    b.lock([sph(72, 62, 0.95), sph(80, 26, 1.09), v(1.17, 0.0, 0.26), v(1.25, -0.30, 0.32), v(1.15, -0.58, 0.36), v(1.17, -0.80, 0.34), v(1.33, -0.95, 0.28)].map(m),
      { w: 0.235, root: 0.6, belly: 0.42, thick: 0.40, taper: 2.4, segs: 22 }, { ...HAIR, sway: 0.5, swayFrom: 0.3 });
    // the slim wave in front of the shoulder
    b.lock([sph(38, 68, 1.02), sph(57, 30, 1.09), front(0.87, 0.0, 1.10), front(0.81, -0.26, 1.12), front(0.72, -0.48, 1.16), front(0.71, -0.62, 1.22), front(0.57 - s * 0.01, -0.74, 1.30)].map(m),
      { w: 0.195, root: 0.7, belly: 0.38, thick: 0.40, taper: 2.3, segs: 22 }, { ...HAIR, sway: 0.4, swayFrom: 0.35 });
    // cheek lock that frames the face
    b.lock([sph(22, 78, 1.055), sph(40, 46, 1.09), sph(46, 14, 1.09), front(0.55, -0.12, 1.05)].map(m),
      { w: 0.180, root: 0.6, belly: 0.42, thick: 0.36, taper: 1.8, segs: 13 }, HAIR);
  });
  // fringe: broad strands with small gaps, straight in the middle and pointed at the sides
  const fringe: [az: number, el: number, w: number, layer: number, tip: number][] = [
    [-31, 13, 0.115, 1, 0.05], [-20, 15, 0.118, 0, 0.30], [-8.5, 12.5, 0.125, 1, 0.62], [3, 13, 0.115, 0, 0.66], [13, 12.5, 0.108, 1, 0.5], [23, 14.5, 0.112, 0, 0.3], [32.5, 13, 0.110, 1, 0.05],
  ];
  for (const [az, el, w, layer, tip] of fringe) {
    b.lock([sph(az * 0.7, 80, 1.045 + layer * 0.012), sph(az * 0.92, 52, 1.062 + layer * 0.016), sph(az * 0.98, 30, 1.052 + layer * 0.014), sph(az * 1.04, el, 1.028 + layer * 0.012)],
      { w, root: 0.62, belly: 0.66, tip, thick: 0.26, taper: tip > 0.4 ? 5 : 2.4, segs: 8 }, HAIR);
  }
}

function beret(b: ModelBuilder): void {
  // tipped to the left of the picture and a little back, so that the face stays free from above
  const up = v(-0.47, 0.86, -0.20).normalize();
  const right = v(1, 0, 0).addScaledVector(up, -up.x).normalize();
  const m = new THREE.Matrix4().makeBasis(right, up, right.clone().cross(up)).setPosition(up.clone().multiplyScalar(0.79));
  // the soft top slumps to the low side
  const slump = (p: V3) => { const k = Math.max(0, -p.x - 0.1); p.y -= k * k * 0.22; p.x -= k * p.y * 0.25; };
  b.lathe([[0.66, -0.07], [0.715, 0.0], [0.70, 0.09]], { color: WHITE, gloss: 0 }, m, 32);
  b.lathe([[0.62, 0.05], [0.77, 0.055], [0.86, 0.095], [0.90, 0.17], [0.885, 0.26], [0.81, 0.35], [0.66, 0.43], [0.41, 0.49], [0, 0.515]], { color: NAVY, tip: '#2f3e64', gloss: 0 }, m, 38, slump);
  b.lock([v(0, 0.50, 0), v(-0.02, 0.58, 0), v(-0.05, 0.67, 0)].map((p) => p.applyMatrix4(m)),
    { w: 0.062, root: 0.7, belly: 0.75, tip: 0.9, round: true, thick: 1, full: true, out: v(0, 0, 1), segs: 5 }, { kind: 'plain', color: NAVY, gloss: 0.2 });

  const r = 0.19;
  const pin = frame(v(-0.37, 0.15, 0.845).applyMatrix4(m), v(-0.42, 0.10, 0.86).transformDirection(m));
  const disc = pin.clone().multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  b.lathe([[r * 0.9, -0.05], [r, 0], [r * 0.95, 0.03], [0, 0.04]], { color: '#ffffff', gloss: 0, glow: 0.2 }, disc, 22);
  b.lathe([[r * 1.07, -0.05], [r * 1.07, 0.012], [0, 0.012]], { color: '#1f2f58', gloss: 0, ink: 0 }, disc, 22);
  letterG(b, pin, r * 0.66);
}

/** The ring of four colours with its bar. */
function letterG(b: ModelBuilder, m: THREE.Matrix4, r: number): void {
  const arc = (from: number, to: number, color: string) => {
    const n = Math.ceil((to - from) / 14);
    const rim = (q: number) => Array.from({ length: n + 1 }, (_, i): [number, number] => { const a = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [Math.cos(a) * q, Math.sin(a) * q]; });
    b.plate([...rim(r), ...rim(r * 0.62).reverse()], { color, glow: 0.35 }, m, 0.050);
  };
  arc(42, 152, '#ea4335'); arc(152, 208, '#fbbc05'); arc(208, 312, '#34a853'); arc(312, 360, '#4285f4');
  b.plate([[0, -r * 0.19], [r * 1.02, -r * 0.19], [r, r * 0.19], [0, r * 0.19]], { color: '#4285f4', glow: 0.35 }, m, 0.054);
}

export const gemma: ChibiSpec = {
  skin: SKIN,
  skinShade: '#f3c4bd',
  ink: '#1f2f58',
  rim: '#bfeaff',
  hairShade: '#7fa6e6',
  mouth: { deep: '#5a1530', inner: '#c04058', tongue: '#ff8a9a' },
  face: {
    eye: { top: '#1d57b8', mid: '#3aa0f0', low: '#b6ecff', pupil: '#16305e' },
    lash: '#1c2038', lashTip: '#7a3038', brow: '#4c8fc8', blush: '#ff9aa8', mouth: '#5a3548', tongue: '#ff7f90',
    lids: 0.78, tilt: 0.035, smile: 'lick', eyeY: 0.040, eyeX: 0.335, eyeSize: 1.1,
  },
  cloth(p) {
    const top = BodyPainter.around([[0, -31], [13, -19], [29, -14], [60, -4], [100, 4], [180, 6]]);
    const hem = BodyPainter.around([[0, -34], [13, -31], [29, -26], [64, -14], [100, -14], [130, -30], [180, -34]]);
    p.between(top, null, p.gradient(-10, -85, CREAM, CREAM, '#efd9ae', '#dcc094'));
    // white sailor collar with navy stripes
    p.between(top, hem, p.gradient(6, -36, WHITE, '#e8edfa'));
    p.line(hem, 1.0, NAVY);
    p.line((a) => hem(a) + 3.2, 1.3, NAVY);
    p.line(top, 0.9, '#56628c');
    // undershirt in the neckline
    p.path([[-0.19, -0.35], [0.19, -0.35], [0.0, -0.53]]);
    p.fill('#eef2fc');
    p.path([[-0.19, -0.35], [0.19, -0.35]], false);
    p.stroke(NAVY, 0.9);
  },
  parts(b) {
    hair(b);
    beret(b);
    b.bow(frame(sph(0, -36, 1.03), v(0, -0.30, 1)), 0.28, { color: '#2c3c66', tip: '#22304f', gloss: 0.08, bone: 'jaw' }, { knot: { color: '#22304f' } });
    b.arms({ sleeve: { color: CREAM }, cuff: { color: WHITE }, hand: { color: SKIN } });
    b.feet({ leg: { color: SKIN }, shoe: { color: NAVY } });
  },
};
