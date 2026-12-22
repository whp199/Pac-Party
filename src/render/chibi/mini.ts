// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pac-Mini: a bob split down the middle, black on her right and white on her left, and a track suit. */
import { BodyPainter } from './cloth';
import type { ChibiSpec } from './kit';
import { both, v, type Look, type ModelBuilder } from './model';
import { curtain, fall, level } from './neon';

const TEAL = '#2cd0bd', BLACK = '#181b26', WHITE = '#f6f8ff', SKIN = '#fff3ec';
const NIGHT: Look = { color: '#1c1f2b', root: '#12141d', tip: '#272d3c', hi: '#4c9890', strands: 0.8 };
const SNOW: Look = { color: '#e9edf9', root: '#d9deef', tip: '#f6f8ff', hi: '#ffffff', strands: 0.7 };

function hair(b: ModelBuilder): void {
  const line = BodyPainter.around([[0, 40], [30, 34], [46, 10], [62, -14], [100, -30], [180, -34]]);
  both((_, s) => {
    const look = s < 0 ? NIGHT : SNOW;
    b.scalp(line, look, { range: s < 0 ? [-180, 0] : [0, 180], azSegs: 16 });
    const swing: Look = { ...look, sway: 0.28, swayFrom: 0.4, ink: 0.8 };
    const a = (...az: number[]) => az.map((x) => x * s);
    // back to front; the edges of the first and the last strand lie exactly on the parting
    curtain(b, fall(a(159, 159), 89.5, -40, 1.125), { half: 21, root: 1, tip: 0.85, taper: 7, segs: 13 }, swing);
    curtain(b, fall(a(126, 126), 89, -41, 1.103), { half: 19, tip: 0.6, taper: 5, segs: 13 }, swing);
    curtain(b, fall(a(96, 96), 89, -41, 1.125), { half: 19, tip: 0.6, taper: 5, slant: -s * 0.05, segs: 13 }, swing);
    curtain(b, fall(a(64, 73, 74), 89, -43, 1.103), { half: 16, tip: 0.3, taper: 3.4, slant: -s * 0.07, segs: 13 }, { ...look, sway: 0.2, swayFrom: 0.4 });
    curtain(b, fall(a(40, 56, 62, 41), 89, -47, 1.125), { half: 14, taper: 2.4, segs: 13 }, { ...look, sway: 0.2, swayFrom: 0.45 });
    curtain(b, fall(a(33, 45, 50, 34), 87, -17, 1.078), { half: 10, taper: 1.8 }, look);
    // fringe
    curtain(b, fall(a(24, 33, 38), 88, 11, 1.046), { half: 10, root: 0.9, belly: 0.5, taper: 2.2, segs: 9 }, look);
    curtain(b, fall(a(19, 22, 23), 88, 13, 1.068), { half: 9, root: 0.9, belly: 0.6, tip: 0.45, taper: 4, segs: 9 }, look);
    curtain(b, fall(a(8.5, 8.5), 89.5, s < 0 ? 11 : 12, 1.047), { half: 8.5, root: 1, belly: 0.6, tip: 0.86, taper: 5, segs: 9 }, look);
  });
}

export const mini: ChibiSpec = {
  skin: SKIN,
  skinShade: '#eec4b8',
  ink: '#12141f',
  rim: '#6fdcd0',
  hairShade: '#a3abd0',
  mouth: { deep: '#5a1a28', inner: '#c04450', tongue: '#ff8d92' },
  face: {
    eye: { top: '#0c5c48', mid: '#27b962', low: '#b2f8a0', pupil: '#0a4236' },
    lash: '#141822', lashTip: '#6a2a30', brow: '#20242f', blush: '#ff9ca4', mouth: '#6a2a34', tongue: '#ff8d92',
    smile: 'smile', eyeSize: 1.2, eyeY: 0.035, tilt: 0.02,
    extra(c, expr) {
      if (expr !== 'idle' && expr !== 'smug' && expr !== 'hug') return;
      // her resting face is a happy open mouth
      const lips = () => { c.beginPath(); c.moveTo(-0.112, -0.142); c.quadraticCurveTo(0, -0.166, 0.112, -0.142); c.bezierCurveTo(0.100, -0.290, -0.100, -0.290, -0.112, -0.142); c.closePath(); };
      c.save();
      lips(); c.fillStyle = '#a5384a'; c.fill();
      c.clip();
      c.beginPath(); c.ellipse(0, -0.262, 0.078, 0.058, 0, 0, Math.PI * 2); c.fillStyle = '#ff8d92'; c.fill();
      c.beginPath(); c.moveTo(-0.112, -0.120); c.lineTo(0.112, -0.120); c.lineTo(0.095, -0.166); c.quadraticCurveTo(0, -0.190, -0.095, -0.166); c.closePath(); c.fillStyle = '#ffffff'; c.fill();
      c.restore();
      lips(); c.strokeStyle = '#4a1c28'; c.lineWidth = 0.017; c.stroke();
    },
  },
  cloth(p) {
    const top = level(BodyPainter.around([[0, -26], [12, -25.4], [48, -18], [80, -9], [180, -4]]));
    const band = (a: number) => top(a) - 4.5;
    p.between(top, null, p.gradient(-10, -88, '#1b1f2c', '#1d2230', '#2c3546'));
    // white stripes that run together below, and the zip; the same at the back
    const c = p.ctx;
    for (const turn of [0, 180, -180]) {
      c.save();
      c.translate(p.x(turn) - p.x(0), 0);
      for (const s of [-1, 1]) {
        p.path([[s * 0.36, -0.40], [s * 0.50, -0.38], [s * 0.33, -0.89], [s * 0.21, -0.93]]);
        p.fill(p.gradient(-20, -80, WHITE, WHITE, '#c4cde4'));
      }
      p.path([[0, -0.44], [0, -0.955]], false);
      p.stroke(TEAL, 2.2);
      c.restore();
    }
    p.between(top, band, TEAL);
    p.line(band, 0.8, '#12343a');
    p.line(top, 0.8, '#12343a');
  },
  parts(b) {
    hair(b);
    b.arms({ sleeve: { color: '#222736' }, cuff: { color: TEAL, gloss: 0.1 }, hand: { color: WHITE } });
    b.feet({ leg: { color: BLACK }, shoe: { color: TEAL, gloss: 0.4 } });
    for (const s of [-1, 1]) b.ball(v(s * 0.371, -1.055, 0.15), v(0.200, 0.055, 0.250), { color: WHITE, gloss: 0, bone: 'foot', pivot: v(s * 0.36, -0.82, 0.1) }, undefined, 10, 4);
  },
};
