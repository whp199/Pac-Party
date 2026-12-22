// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pac-Inky: long black hair, amethyst eyes, lavender-grey skin, and ink that drips up and down on her. */
import * as THREE from 'three';
import { BodyPainter } from './cloth';
import type { ChibiSpec } from './kit';
import { both, frame, front, sph, v, type LockShape, type Look, type ModelBuilder, type V3 } from './model';

const SKIN = '#cdc6e0', BLACK = '#17111f', WET = '#1d142c', SHEEN = '#5b4790', INK = '#0e0818';
const HAIR: Look = { color: '#2a2438', root: '#1f1a2b', tip: '#241e33', hi: '#a08ed2', strands: 0.45 };
const BACK: Look = { ...HAIR, color: '#231d30', root: '#1c1727', tip: '#1c1628' };
const DROP: Look = { kind: 'plain', color: WET, tip: '#3a2660', gloss: 1 };
const DEG = Math.PI / 180;

type Gleam = [from: number, to: number, across: number, w: number];

/** A strand of glossy hair with long soft reflections that lie on it and swing with it. */
function strand(b: ModelBuilder, path: V3[], shape: LockShape & { thick: number }, look: Look, gleams: Gleam[] = []): void {
  // wet hair is heavy: it hardly lifts when she runs, so the ink below stays in view
  const moved: Look = { sway: 0.17, swayFrom: 0.35, ...look, phase: path[0].x * 5 + path[0].z };
  const sway = moved.sway!, start = moved.swayFrom!, pivot = path[0].clone();
  b.lock(path, shape, moved);
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
  for (const [from, to, across, w] of gleams) {
    const line = Array.from({ length: 5 }, (_, i) => {
      const t = from + ((to - from) * i) / 4, p = curve.getPointAt(t), tangent = curve.getTangentAt(t);
      const out = v(p.x, Math.max(0, p.y), p.z).addScaledVector(tangent, -v(p.x, Math.max(0, p.y), p.z).dot(tangent)).normalize();
      return p.addScaledVector(tangent.cross(out), across * shape.w).addScaledVector(out, shape.w * shape.thick * Math.sqrt(1 - across * across) - 0.004);
    });
    // the same bend as the strand below: its weights, seen from the shorter piece
    b.lock(line, { w, root: 0.1, belly: 0.45, thick: 0.3, taper: 1.7, segs: 6, sides: 4 }, {
      kind: 'plain', gloss: 0, ink: 0, glow: 0.2, color: '#8b79c4', root: '#3a3154', tip: '#2e2742', pivot, phase: moved.phase,
      sway: sway * ((to - start) / (1 - start)) ** 1.25, swayFrom: (start - from) / (to - from),
    });
  }
}

function hair(b: ModelBuilder): void {
  b.scalp(BodyPainter.around([[0, 36], [30, 31], [46, 0], [62, -24], [100, -36], [180, -38]]), BACK, { r: 1.05 });
  // a sleek curtain down the back
  for (const [az, layer, end, gleams] of [
    [180, 1, -57, [[0.36, 0.70, 0.30, 0.026], [0.46, 0.86, -0.42, 0.022]]], [155, 0, -53, [[0.40, 0.80, 0.0, 0.024]]], [-155, 0, -56, [[0.34, 0.66, -0.1, 0.024]]],
    [130, 1, -56, [[0.34, 0.72, -0.35, 0.026]]], [-130, 1, -52, [[0.42, 0.84, 0.25, 0.026]]],
  ] as [number, number, number, Gleam[]][]) {
    const r = 1.075 + layer * 0.018;
    strand(b, [sph(az, 54, 1.0), sph(az, 16, r), sph(az, -14, r + 0.02), sph(az, -38, r + 0.04), sph(az + 2, end, r + 0.08)],
      { w: 0.35, root: 0.7, belly: 0.5, tip: 0.1, taper: 3, thick: 0.17, segs: 8, sides: 5 }, BACK, gleams);
  }
  both((m, s) => {
    strand(b, [sph(103, 54, 0.98), sph(103, 16, 1.085), sph(103, -14, 1.10), sph(101, -36, 1.12), sph(100, -50 - s * 3, 1.15)].map(m),
      { w: 0.30, root: 0.7, belly: 0.5, tip: 0.1, taper: 3, thick: 0.19, segs: 10, sides: 5 }, BACK, [[0.38, 0.80, 0.15, 0.028]]);
    strand(b, [sph(56, 68, 1.0), sph(77, 34, 1.09), sph(79, 2, 1.10), sph(76, -22, 1.115), sph(72, -43 + s * 3, 1.14)].map(m),
      { w: 0.225, root: 0.65, belly: 0.5, tip: 0.1, thick: 0.28, taper: 2.6, segs: 13 }, HAIR, [[0.36, 0.78, -0.1 * s, 0.026]]);
    // the panel that frames the face, straight down to the ink
    strand(b, [sph(28, 76, 1.04), sph(49, 44, 1.09), sph(54, 12, 1.08), front(0.81, -0.20, 1.08), front(0.68, -0.56, 1.10)].map(m),
      { w: 0.165, root: 0.65, belly: 0.5, tip: 0.1, thick: 0.32, taper: 2.4, segs: 13 }, { ...HAIR, swayFrom: 0.4 }, [[0.40, 0.74, 0, 0.020]]);
  });
  // bangs: one straight edge
  const fringe: [az: number, w: number, layer: number][] = [[-36, 0.114, 1], [-25.5, 0.108, 0], [-15.5, 0.106, 1], [-5.2, 0.106, 0], [5.2, 0.106, 1], [15.5, 0.106, 0], [25.5, 0.108, 1], [36, 0.114, 0]];
  for (const [az, w, layer] of fringe) {
    b.lock([sph(az * 0.6, 80, 1.050 + layer * 0.014), sph(az * 0.9, 52, 1.062 + layer * 0.020), sph(az, 30, 1.050 + layer * 0.018), sph(az * 1.02, 12.6, 1.028 + layer * 0.014)],
      { w, root: 0.6, belly: 0.7, tip: 0.88, thick: 0.24, taper: 9, segs: 7 }, HAIR);
  }
}

/** Ink that runs down from hair and body: a thin neck that swells into a heavy drop. */
function drips(b: ModelBuilder): void {
  const drip = (x: number, y: number, z: number, length: number, w: number, phase: number) => {
    b.lock([v(x, y, z), v(x * 1.012, y - length * 0.5, z * 1.012), v(x * 1.016, y - length, z * 1.016)],
      { w, root: 0.36, belly: 0.76, tip: 0.8, round: true, taper: 1.5, thick: 1, full: true, out: v(0, 0, 1), segs: 8, sides: 7 }, { ...DROP, phase, wave: 0.01 });
    const glint = frame(v(x * 1.016, y - length * 0.74, z * 1.016), v(x, 0.1, z), 12), k = Math.min(w, 0.06);
    b.plate([[-0.62, 0.55], [-0.38, 0.72], [-0.20, 0.45], [-0.26, -0.25], [-0.48, -0.42], [-0.62, -0.1]].map(([a, c]): [number, number] => [a * k, c * k * 1.5]), { color: '#efe7ff', glow: 0.2 }, glint, w * 1.03);
  };
  drip(-0.69, -0.52, 0.64, 0.46, 0.066, 0); drip(-0.95, -0.42, 0.30, 0.34, 0.054, 1);
  drip(0.71, -0.52, 0.64, 0.38, 0.060, 2); drip(0.96, -0.42, 0.28, 0.46, 0.062, 3);
  drip(0.10, -0.82, 0.48, 0.24, 0.046, 4);
  drip(-0.52, -0.68, -0.74, 0.36, 0.062, 5); drip(0.42, -0.70, -0.78, 0.32, 0.056, 6); drip(-0.05, -0.74, -0.80, 0.30, 0.050, 0.5);
}

/** The puddle glides along: a flat wet shape whose rim ripples, with a few splashes around it. */
function puddle(b: ModelBuilder): void {
  const blob = (x: number, z: number, rx: number, rz: number, turn: number, n: number, phase: number) => {
    const edge = (a: number) => 1 + 0.10 * Math.sin(a * 3 + turn) + 0.07 * Math.sin(a * 5 + turn * 2.3);
    const ring = (k: number, y: number) => Array.from({ length: n }, (_, j) => {
      const a = (j / n) * Math.PI * 2;
      return v(x + Math.cos(a) * rx * k * edge(a), y, z + Math.sin(a) * rz * k * edge(a));
    });
    const along = [0.45, 0.52, 0.9, 0.9];
    b.skin([ring(0.62, -1.070), ring(0.90, -1.074), ring(0.975, -1.086), ring(1.0, -1.12)], { ...DROP, color: '#1a1128', root: '#2f2150', tip: '#5a429a', gloss: 0, wave: 0.035, phase },
      { capA: v(x, -1.068, z), along: (i) => along[i] });
  };
  blob(0.0, -0.08, 0.98, 0.98, 0.7, 32, 0);
  blob(-1.20, 0.34, 0.18, 0.13, 0, 12, 2); blob(1.16, 0.56, 0.14, 0.10, 1, 10, 4); blob(-0.76, 1.04, 0.10, 0.07, 2, 10, 1); blob(0.72, -1.16, 0.14, 0.11, 3, 10, 3); blob(-0.98, -0.92, 0.11, 0.09, 1.5, 10, 5);
  // reflections of the sky on the wet surface
  const shine = (x: number, z: number, r: number, from: number, to: number, w: number, color: string) => {
    const p = Array.from({ length: 6 }, (_, i) => { const a = (from + ((to - from) * i) / 5) * DEG; return v(x + Math.cos(a) * r, -1.066, z + Math.sin(a) * r * 0.84); });
    b.lock(p, { w, root: 0.1, belly: 0.5, thick: 0.12, taper: 1.8, segs: 6, sides: 4, out: v(0, 1, 0) }, { kind: 'plain', gloss: 0, ink: 0, color, glow: 0.2 });
  };
  shine(0.0, -0.02, 0.80, 108, 150, 0.032, '#b9a6ea'); shine(0.0, -0.02, 0.80, 96, 103, 0.026, '#b9a6ea');
  shine(0.0, -0.02, 0.80, 24, 62, 0.028, '#6b56a8'); shine(0.0, -0.14, 0.90, 236, 292, 0.034, '#b9a6ea'); shine(0.0, -0.14, 0.90, 300, 308, 0.028, '#b9a6ea');
  shine(-1.20, 0.34, 0.09, 100, 200, 0.018, '#b9a6ea'); shine(1.16, 0.56, 0.07, 100, 200, 0.015, '#b9a6ea');
}

/** Ink on the skin: a wavy level all around, tongues that climb up, loose drops and wet light. */
function ink(p: BodyPainter): void {
  const c = p.ctx;
  // width of a degree of azimuth shrinks with the elevation
  const wide = (el: number) => 1 / Math.cos(el * DEG);
  const at = (az: number, el: number): [number, number] => [p.x(az), p.y(el)];
  const level = BodyPainter.around([[0, -34], [14, -30], [27, -35], [46, -28], [62, -29], [90, -22], [130, -22], [180, -25]]);
  const fill = p.gradient(-14, -84, '#2c1e48', '#1d142c', '#1d142c', BLACK, BLACK);
  p.between(level, null, fill);
  /** A tongue of ink from the level up to `tip`, with a round head. */
  const tongue = (az: number, tip: number, w: number, bend: number) => {
    const foot = level(az) - 7, k = wide(tip), n = w * 0.62;
    c.beginPath();
    c.moveTo(...at(az - bend - w * 3.4, foot));
    c.bezierCurveTo(...at(az - bend - w * 1.2, foot + 2), ...at(az - n * k, foot + 5), ...at(az - w * k, tip - w));
    c.bezierCurveTo(...at(az - w * 1.15 * k, tip + w * 0.4), ...at(az + w * 1.15 * k, tip + w * 0.4), ...at(az + w * k, tip - w));
    c.bezierCurveTo(...at(az + n * k, foot + 5), ...at(az - bend + w * 1.2, foot + 2), ...at(az - bend + w * 3.4, foot));
    c.closePath(); c.fillStyle = fill; c.fill();
    // light on the head and along the neck
    c.strokeStyle = '#f2ebff'; c.lineWidth = w * 0.34 * p.px;
    c.beginPath(); c.moveTo(...at(az - w * 0.42 * k, tip - w * 0.55)); c.lineTo(...at(az - w * 0.46 * k, tip - w * 1.25)); c.stroke();
    c.strokeStyle = '#8f78c8'; c.lineWidth = w * 0.22 * p.px;
    c.beginPath(); c.moveTo(...at(az - w * 0.44 * k, tip - w * 2.0)); c.lineTo(...at(az - bend * 0.4 - w * 0.5 * k, (tip + foot) / 2 - 1)); c.stroke();
  };
  tongue(-31, -15.5, 3.0, 2); tongue(24, -14.5, 3.3, -2); tongue(-14, -24, 2.3, 0); tongue(41, -20, 2.1, 1);
  tongue(70, -14, 3.0, 2); tongue(-74, -17, 2.8, -2); tongue(100, -16, 2.6, 0); tongue(-108, -14, 3.0, 1); tongue(140, -18, 3, 1); tongue(-146, -19, 2.8, 0); tongue(174, -20, 2.6, 0);
  // drops on their way
  const drop = (az: number, el: number, w: number, h: number, light = true) => {
    const k = wide(el), rx = w * (p.x(1) - p.x(0)) * k, ry = h * p.px;
    c.beginPath(); c.ellipse(p.x(az), p.y(el), rx, ry, 0.18, 0, 7); c.fillStyle = '#1d142c'; c.fill();
    if (light) { c.beginPath(); c.ellipse(p.x(az) - rx * 0.3, p.y(el) - ry * 0.42, rx * 0.26, ry * 0.2, -0.5, 0, 7); c.fillStyle = '#f2ebff'; c.fill(); }
  };
  drop(6, -23, 2.1, 3.0); drop(33, -15, 1.1, 1.5, false); drop(-23, -19, 0.9, 1.2, false); drop(-40, -18, 1.2, 1.7, false);
  // a hole where the skin shows through
  c.beginPath(); c.ellipse(p.x(-19), p.y(-39), 3.6 * p.px, 2.2 * p.px, 0.3, 0, 7); c.fillStyle = '#b9b0d2'; c.fill();
  c.strokeStyle = '#7d6fa8'; c.lineWidth = 0.5 * p.px; c.stroke();
  // broad violet sheen and small sparks on the wet belly
  c.lineWidth = 1.5 * p.px; c.strokeStyle = SHEEN;
  for (const [a, z, dy] of [[-62, -34, -6.5], [30, 58, -8.5], [-6, 12, -6], [78, 96, -8], [-128, -96, -8], [112, 160, -9]] as const) {
    c.beginPath();
    for (let q = a; q <= z; q += 2) c.lineTo(...at(q, level(q) + dy));
    c.stroke();
  }
  c.lineWidth = 0.9 * p.px; c.strokeStyle = '#efe7ff';
  for (const [a, z, dy] of [[-56, -49, -4.4], [50, 57, -5], [6, 11, -3.6], [84, 90, -5], [-118, -110, -5]] as const) {
    c.beginPath();
    for (let q = a; q <= z; q += 1) c.lineTo(...at(q, level(q) + dy));
    c.stroke();
  }
}

export const inky: ChibiSpec = {
  skin: SKIN,
  skinShade: '#8f84b2',
  ink: INK,
  rim: '#8a62e6',
  hairShade: '#5c4a86',
  bodyGloss: 0.35,
  mouth: { deep: '#2a1038', inner: '#7a3a86', tongue: '#d98ac8' },
  face: {
    eye: { top: '#3a1690', mid: '#9d4cf5', low: '#f6caff', pupil: '#1f0d44' },
    lash: '#140c20', lashTip: '#4a2458', brow: '#2a2040', blush: '#d77fd0', mouth: '#33234a', tongue: '#e08cc4',
    lids: 0.10, tilt: 0.03, smile: 'calm', eyeX: 0.350, eyeY: 0.030, eyeSize: 1.12,
  },
  cloth: ink,
  parts(b) {
    hair(b);
    drips(b);
    puddle(b);
    b.arms({ sleeve: { color: SKIN }, hand: { color: SKIN } });
    b.feet({ leg: { color: WET, gloss: 0.6 }, shoe: { color: WET, gloss: 1 } });
  },
};
