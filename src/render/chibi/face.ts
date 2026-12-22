// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Paints faces: one canvas per expression, laid over the front of the body by the body shader.
 * Coordinates are "face units": body radii seen from the front, y up, (0, 0) = middle of the ball.
 */
import * as THREE from 'three';
import type { Expr } from '../../core/types';
import { pen } from '../toon';
import { FACE } from './shaders';

const W = 768, H = 512;
const K = W / (FACE.x1 - FACE.x0);
type P = [number, number];

export interface EyeColors {
  /** Iris from under the lid to the bottom, and the pupil. */
  top: string; mid: string; low: string; pupil: string;
}

export interface FaceStyle {
  eye: EyeColors;
  /** The other eye (right of the picture) when it has its own colour. */
  eye2?: EyeColors;
  lash: string;
  /** Warm tint at the outer corner of the lashes. */
  lashTip: string;
  brow: string;
  blush: string;
  mouth: string;
  tongue: string;
  /** Distance of the eyes from the middle, their height and size. */
  eyeX?: number;
  eyeY?: number;
  eyeSize?: number;
  /** 0 round and open .. 1 sleepy half-lids in the resting face. */
  lids?: number;
  /** Upward tilt of the outer corners. */
  tilt?: number;
  /** Shape of the closed mouth. */
  smile?: 'smile' | 'cat' | 'lick' | 'calm';
  /** Shape of the light in the eyes. */
  glint?: 'round' | 'burst';
  /** Extra drawing on top (freckles, ink drops), in face units. */
  extra?: (c: CanvasRenderingContext2D, expr: Expr) => void;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const bez = (a: P, b: P, c: P, d: P, t: number): P => {
  const u = 1 - t;
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [a[0] * k[0] + b[0] * k[1] + c[0] * k[2] + d[0] * k[3], a[1] * k[0] + b[1] * k[1] + c[1] * k[2] + d[1] * k[3]];
};

/** A brush stroke whose width changes along the way. */
function brush(c: CanvasRenderingContext2D, at: (t: number) => P, width: (t: number) => number, fill: string | CanvasGradient, n = 24): void {
  const left: P[] = [], right: P[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = at(t), q = at(Math.min(1, t + 0.01)), r = at(Math.max(0, t - 0.01));
    const dx = q[0] - r[0], dy = q[1] - r[1], l = Math.hypot(dx, dy) || 1, w = width(t) / 2;
    left.push([p[0] - (dy / l) * w, p[1] + (dx / l) * w]);
    right.push([p[0] + (dy / l) * w, p[1] - (dx / l) * w]);
  }
  c.beginPath();
  for (const p of left) c.lineTo(p[0], p[1]);
  for (const p of right.reverse()) c.lineTo(p[0], p[1]);
  c.closePath();
  c.fillStyle = fill;
  c.fill();
}

function star(c: CanvasRenderingContext2D, x: number, y: number, r: number, points: number, inner: number, turn = 0): void {
  c.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2 + turn, q = i % 2 ? r * inner : r;
    c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  c.closePath();
}

function ellipse(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

interface EyeShape {
  /** Height of the upper lid, 1 = open. */
  open: number;
  /** Size of iris and pupil. */
  iris: number;
  /** Inner end of the lid lowered: determined. */
  frown: number;
  stars: boolean;
}

/** One open eye around the origin; +x is the outer corner, `s` the side of the face. */
function openEye(c: CanvasRenderingContext2D, st: FaceStyle, col: EyeColors, s: number, e: EyeShape): void {
  const tilt = st.tilt ?? 0.02;
  const inner: P = [-0.150, -0.030 - e.frown * 0.02], outer: P = [0.168, 0.030 + tilt];
  // a low lid is a flat lid
  const flat = Math.min(1, e.open);
  const u1: P = [-0.125, lerp(0.035, 0.175 * e.open, flat) - e.frown * 0.07], u2: P = [0.075, lerp(0.075, 0.215 * e.open, flat)];
  const d1: P = [0.150, -0.150], d2: P = [-0.095, -0.185];
  const lid = (t: number) => bez(inner, u1, u2, outer, t);

  c.save();
  c.beginPath();
  c.moveTo(...inner); c.bezierCurveTo(...u1, ...u2, ...outer); c.bezierCurveTo(...d1, ...d2, ...inner);
  c.closePath();
  c.save();
  c.clip();
  const white = c.createLinearGradient(0, 0.15 * e.open, 0, -0.1);
  white.addColorStop(0, '#cdd3ea'); white.addColorStop(0.45, '#ffffff');
  c.fillStyle = white; c.fillRect(-0.3, -0.3, 0.6, 0.6);

  const rx = 0.112 * e.iris, ry = 0.150 * e.iris, ix = -0.002, iy = 0.006;
  const g = c.createLinearGradient(0, iy + ry, 0, iy - ry);
  g.addColorStop(0, col.top); g.addColorStop(0.38, col.top); g.addColorStop(0.62, col.mid); g.addColorStop(1, col.low);
  ellipse(c, ix, iy, rx, ry); c.fillStyle = g; c.fill();
  c.save();
  c.clip();
  // rays of the iris
  c.globalAlpha = 0.28; c.strokeStyle = col.low; c.lineWidth = 0.006;
  for (let i = 0; i < 15; i++) {
    const a = Math.PI * (1.08 + (i / 14) * 0.84);
    c.beginPath(); c.moveTo(ix + Math.cos(a) * rx * 0.5, iy + Math.sin(a) * ry * 0.5); c.lineTo(ix + Math.cos(a) * rx * 0.92, iy + Math.sin(a) * ry * 0.92); c.stroke();
  }
  // light gathers at the bottom
  c.globalAlpha = 0.75;
  const glow = c.createRadialGradient(ix, iy - ry * 0.72, 0, ix, iy - ry * 0.72, rx * 0.95);
  glow.addColorStop(0, col.low); glow.addColorStop(1, `${col.low}00`);
  c.fillStyle = glow; c.fillRect(-0.3, -0.3, 0.6, 0.6);
  c.globalAlpha = 1;
  ellipse(c, ix, iy + 0.012, rx * 0.43, ry * 0.45); c.fillStyle = col.pupil; c.fill();
  c.restore();
  ellipse(c, ix, iy, rx, ry); c.strokeStyle = col.pupil; c.lineWidth = 0.014; c.stroke();
  // shadow of the lashes
  c.globalAlpha = 0.34;
  brush(c, (t) => { const p = lid(t); return [p[0], p[1] - 0.012]; }, () => 0.06, st.lash);
  c.globalAlpha = 1;

  // light: upper left and lower right on both eyes
  c.fillStyle = '#ffffff';
  if (e.stars) {
    star(c, -0.042 * s + ix, iy + 0.052, 0.072, 4, 0.36); c.fill();
    star(c, 0.050 * s + ix, iy - 0.055, 0.042, 4, 0.36); c.fill();
    ellipse(c, 0.055 * s + ix, iy + 0.052, 0.013, 0.015); c.fill();
  } else if (st.glint === 'burst') {
    ellipse(c, -0.040 * s + ix, iy + 0.044 * flat, 0.036, 0.040); c.fill();
    star(c, 0.040 * s + ix, iy - 0.052, 0.040, 11, 0.5); c.fill();
  } else {
    ellipse(c, -0.042 * s + ix, iy + 0.048 * flat, 0.035, 0.041); c.fill();
    ellipse(c, 0.044 * s + ix, iy - 0.060, 0.017, 0.020); c.fill();
    c.globalAlpha = 0.6; ellipse(c, -0.050 * s + ix, iy - 0.052, 0.009, 0.011); c.fill(); c.globalAlpha = 1;
  }
  c.restore();

  lashes(c, st, lid, e.open);
  // lower lid: only hinted
  c.globalAlpha = 0.85;
  brush(c, (t) => bez(outer, d1, d2, inner, t * 0.42), (t) => 0.014 * (1 - t), st.lash);
  brush(c, (t) => bez(outer, d1, d2, inner, 0.42 + t * 0.34), (t) => 0.010 * Math.sin(Math.PI * t), st.lashTip);
  // crease of the lid
  c.globalAlpha = 0.6;
  brush(c, (t) => { const p = lid(0.1 + t * 0.74); return [p[0] + 0.004, p[1] + 0.046]; }, (t) => 0.010 * Math.sin(Math.PI * t), st.lashTip);
  c.globalAlpha = 1;
  c.restore();
}

/** Upper lash line with a wing and two small flicks at the outer corner. */
function lashes(c: CanvasRenderingContext2D, st: FaceStyle, lid: (t: number) => P, open: number): void {
  const end = lid(1), g = c.createLinearGradient(0.05, 0, 0.23, 0);
  g.addColorStop(0, st.lash); g.addColorStop(1, st.lashTip);
  brush(c, (t) => { const p = lid(t); return [p[0], p[1] + 0.006]; }, (t) => 0.018 + 0.030 * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.08)) + 0.012 * t, g);
  brush(c, (t) => bez([end[0] - 0.050, end[1] + 0.034], [end[0] - 0.01, end[1] + 0.024], [end[0] + 0.03, end[1] + 0.022], [end[0] + 0.062, end[1] + 0.050], t), (t) => 0.044 * (1 - t) ** 0.8, g);
  brush(c, (t) => bez([end[0] - 0.012, end[1] + 0.006], [end[0] + 0.012, end[1] - 0.008], [end[0] + 0.032, end[1] - 0.010], [end[0] + 0.046, end[1] + 0.002], t), (t) => 0.026 * (1 - t), g);
  if (open > 0.8) {
    const top = lid(0.66);
    brush(c, (t) => [top[0] + 0.034 * t, top[1] + 0.012 + 0.044 * t], (t) => 0.018 * (1 - t), st.lash);
    const q = lid(0.14);
    brush(c, (t) => [q[0] - 0.026 * t, q[1] + 0.022 * t], (t) => 0.014 * (1 - t), st.lash);
  }
}

/** ^ (up = 1) or a peaceful closed lid (up = -1). */
function closedEye(c: CanvasRenderingContext2D, st: FaceStyle, up: number): void {
  const a: P = up > 0 ? [-0.150, -0.052] : [-0.140, 0.022], d: P = up > 0 ? [0.165, -0.030] : [0.160, 0.034];
  const p1: P = [-0.085, up > 0 ? 0.090 : -0.062], p2: P = [0.085, up > 0 ? 0.112 : -0.060];
  const lid = (t: number) => bez(a, p1, p2, d, t);
  const g = c.createLinearGradient(0.05, 0, 0.22, 0);
  g.addColorStop(0, st.lash); g.addColorStop(1, st.lashTip);
  brush(c, lid, (t) => 0.014 + 0.036 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.06)), g);
  brush(c, (t) => [d[0] - 0.012 + 0.055 * t, d[1] + 0.006 + (up > 0 ? 0.012 : 0.022) * t], (t) => 0.024 * (1 - t), g);
  const q = lid(0.8);
  brush(c, (t) => [q[0] + 0.048 * t, q[1] + (up > 0 ? 0.030 : -0.030) * t], (t) => 0.018 * (1 - t), g);
  c.globalAlpha = 0.5;
  brush(c, (t) => { const p = lid(0.15 + t * 0.7); return [p[0], p[1] + 0.052]; }, (t) => 0.009 * Math.sin(Math.PI * t), st.lashTip);
  c.globalAlpha = 1;
}

function spiralEye(c: CanvasRenderingContext2D, st: FaceStyle, s: number): void {
  ellipse(c, 0, 0, 0.145, 0.145); c.fillStyle = '#ffffff'; c.fill();
  c.strokeStyle = st.lash; c.lineWidth = 0.022; c.stroke();
  brush(c, (t) => { const a = t * Math.PI * 5 * s, r = 0.012 + 0.100 * t; return [Math.cos(a) * r, Math.sin(a) * r]; }, (t) => 0.013 + 0.013 * t, st.eye.top, 90);
}

function brow(c: CanvasRenderingContext2D, st: FaceStyle, y: number, angle: number, arch: number, w = 0.022): void {
  c.save();
  c.translate(0.010, y); c.rotate(angle);
  brush(c, (t) => bez([-0.115, -0.006], [-0.05, arch], [0.05, arch], [0.125, -0.010], t), (t) => w * (1.05 - 0.75 * t) * Math.min(1, t * 8 + 0.35), st.brow);
  c.restore();
}

function mouth(c: CanvasRenderingContext2D, st: FaceStyle, expr: Expr): void {
  const line = (at: (t: number) => P, w: number) => brush(c, at, (t) => w * (0.45 + 0.75 * Math.sin(Math.PI * t)), st.mouth);
  c.save();
  c.translate(0, -0.170);
  const kind = st.smile ?? 'smile';
  if (expr === 'surprised') {
    ellipse(c, 0, -0.024, 0.034, 0.042); c.fillStyle = st.tongue; c.fill(); c.strokeStyle = st.mouth; c.lineWidth = 0.015; c.stroke();
  } else if (expr === 'dizzy') {
    line((t) => [-0.09 + 0.18 * t, -0.01 + 0.018 * Math.sin(t * Math.PI * 3)], 0.017);
  } else if (expr === 'sparkle' || (expr === 'happy' && kind !== 'cat')) {
    // a small open laugh
    c.scale(1.12, 1.12);
    c.beginPath(); c.moveTo(-0.090, 0.022); c.quadraticCurveTo(0, 0.0, 0.090, 0.022); c.bezierCurveTo(0.085, -0.100, -0.085, -0.100, -0.090, 0.022); c.closePath();
    c.fillStyle = '#a83a50'; c.fill(); c.strokeStyle = st.mouth; c.lineWidth = 0.022; c.stroke();
    c.clip(); ellipse(c, 0, -0.078, 0.060, 0.042); c.fillStyle = st.tongue; c.fill();
  } else if (kind === 'cat') {
    const d = expr === 'hug' || expr === 'happy' ? 0.052 : 0.042;
    for (const s of [-1, 1]) line((t) => bez([0, 0.004], [s * 0.012, -d], [s * 0.078, -d], [s * 0.094, 0.010], t), 0.017);
  } else if (kind === 'lick' && (expr === 'idle' || expr === 'smug')) {
    line((t) => bez([-0.085, 0.008], [-0.045, -0.050], [0.045, -0.050], [0.092, 0.020], t), 0.016);
    c.beginPath(); c.moveTo(-0.076, -0.002); c.bezierCurveTo(-0.105, 0.040, -0.040, 0.048, -0.010, -0.030); c.closePath();
    c.fillStyle = st.tongue; c.fill(); c.strokeStyle = st.mouth; c.lineWidth = 0.011; c.stroke();
  } else if (expr === 'determined' || expr === 'smug') {
    line((t) => bez([-0.070, -0.012], [-0.020, -0.038], [0.050, -0.026], [0.090, 0.018], t), 0.017);
  } else {
    const w = expr === 'hug' ? 0.098 : kind === 'calm' ? 0.066 : 0.082, d = kind === 'calm' ? 0.032 : 0.046;
    line((t) => bez([-w, 0.012], [-w * 0.55, -d], [w * 0.55, -d], [w, 0.012], t), 0.017);
  }
  c.restore();
}

function paint(st: FaceStyle, expr: Expr): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const c = pen(canvas);
  c.lineJoin = c.lineCap = 'round';
  c.setTransform(K, 0, 0, -K, -FACE.x0 * K, FACE.y1 * K);

  const ex = st.eyeX ?? 0.345, ey = st.eyeY ?? 0.035, size = st.eyeSize ?? 1;
  const warm = expr === 'hug' || expr === 'happy' || expr === 'sparkle';
  for (const s of [-1, 1]) {
    // blush: a soft cloud and three little pencil strokes
    c.save();
    c.translate(s * (ex + 0.150), -0.128); c.scale(1.5, 1);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 0.115);
    const a = warm ? 'e0' : 'a8';
    g.addColorStop(0, `${st.blush}${a}`); g.addColorStop(0.45, `${st.blush}${warm ? '90' : '66'}`); g.addColorStop(1, `${st.blush}00`);
    c.fillStyle = g; c.fillRect(-0.2, -0.2, 0.4, 0.4);
    c.restore();
    c.globalAlpha = warm ? 0.75 : 0.5; c.strokeStyle = st.lashTip; c.lineWidth = 0.007;
    for (let i = -1; i <= 1; i++) {
      const x = s * (ex + 0.150) + i * 0.034;
      c.beginPath(); c.moveTo(x + 0.010, -0.106); c.lineTo(x - 0.008, -0.142); c.stroke();
    }
    c.globalAlpha = 1;
  }
  const rest: EyeShape = { open: lerp(1, 0.36, st.lids ?? 0), iris: 1, frown: 0, stars: false };
  for (const s of [-1, 1]) {
    const col = s > 0 && st.eye2 ? st.eye2 : st.eye;
    const open = (e: Partial<EyeShape>) => openEye(c, st, col, s, { ...rest, ...e });
    c.save();
    c.translate(s * ex, ey);
    c.scale(s * size, size);
    const smugBrow = (st.lids ?? 0) > 0.5;
    switch (expr) {
      case 'idle': open({}); if (smugBrow) brow(c, st, 0.170, 0.12, 0.018); else brow(c, st, 0.235, 0.02, 0.030); break;
      case 'smug': open({ open: 0.36 }); brow(c, st, s > 0 ? 0.200 : 0.165, 0.14, 0.020); break;
      case 'happy': closedEye(c, st, 1); brow(c, st, 0.205, 0.02, 0.040); break;
      case 'hug': closedEye(c, st, 1); brow(c, st, 0.185, -0.08, 0.034); break;
      case 'blink': closedEye(c, st, -1); brow(c, st, 0.195, 0.02, 0.028); break;
      case 'sparkle': open({ open: 1.08, iris: 1.08, stars: true }); brow(c, st, 0.262, 0.02, 0.040); break;
      case 'surprised': open({ open: 1.18, iris: 0.76 }); brow(c, st, 0.290, 0.02, 0.046); break;
      case 'dizzy': spiralEye(c, st, s); brow(c, st, 0.215, -0.30, 0.012); break;
      case 'determined': open({ open: 0.84, frown: 1 }); brow(c, st, 0.185, 0.30, 0.006, 0.030); break;
    }
    c.restore();
  }
  mouth(c, st, expr);
  st.extra?.(c, expr);
  return canvas;
}

/** Texture of a face. The body shader mixes it in gamma space, hence raw premultiplied values. */
export function faceTexture(st: FaceStyle, expr: Expr): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(paint(st, expr));
  t.colorSpace = THREE.NoColorSpace;
  t.premultiplyAlpha = true;
  t.anisotropy = 4;
  return t;
}
