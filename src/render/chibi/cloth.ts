// SPDX-License-Identifier: AGPL-3.0-or-later
/** Paints skin and clothes on the canvas that is wrapped around the body. */
import * as THREE from 'three';
import { pen } from '../toon';
import { BODY, CLOTH_EL } from './shaders';

const W = 1536, H = 768;
const DEG = 180 / Math.PI;

export type Knots = [az: number, el: number][];

/**
 * Coordinates are degrees on the ball: azimuth 0 = front, 90 = right of the picture, 180 = back;
 * elevation 0 = middle, -90 = bottom. Shapes given "from the front" use picture coordinates
 * (x, y in body radii) and are wrapped onto the ball.
 */
export class BodyPainter {
  readonly ctx: CanvasRenderingContext2D;
  readonly canvas: HTMLCanvasElement;
  /** Pixels per degree at the middle of the ball. */
  readonly px = H / (CLOTH_EL[1] - CLOTH_EL[0]);

  constructor(skin: string, shade: string) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W; this.canvas.height = H;
    this.ctx = pen(this.canvas);
    this.ctx.lineJoin = this.ctx.lineCap = 'round';
    this.ctx.fillStyle = skin;
    this.ctx.fillRect(0, 0, W, H);
    // soft shade of the hair on forehead and temples; real shadows are too coarse for a face
    const g = this.gradient(26, 9, shade, `${shade}00`);
    this.ctx.fillStyle = g;
    this.ctx.fillRect(0, 0, W, H);
    for (const s of [-1, 1]) {
      const h = this.ctx.createLinearGradient(this.x(s * 36), 0, this.x(s * 54), 0);
      h.addColorStop(0, `${shade}00`); h.addColorStop(1, shade);
      this.ctx.fillStyle = h;
      if (s < 0) this.ctx.fillRect(0, 0, this.x(-36), H); else this.ctx.fillRect(this.x(36), 0, W, H);
    }
  }

  x(az: number): number { return (az / 360 + 0.5) * W; }
  y(el: number): number { return (1 - (el - CLOTH_EL[0]) / (CLOTH_EL[1] - CLOTH_EL[0])) * H; }

  /**
   * A line around the body through `knots` (azimuth 0..180, mirrored to the other side): a smooth curve
   * that never overshoots, or straight pieces.
   */
  static around(knots: Knots, straight = false): (az: number) => number {
    const n = knots.length;
    const d = knots.slice(1).map((k, i) => (k[1] - knots[i][1]) / (k[0] - knots[i][0]));
    const slope = knots.map((_, i) => (i === 0 || i === n - 1 ? (i ? d[n - 2] : d[0]) : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
    return (az) => {
      const a = Math.abs(az);
      let i = 0;
      while (i < n - 2 && a > knots[i + 1][0]) i++;
      const [a0, e0] = knots[i], [a1, e1] = knots[i + 1], w = a1 - a0;
      const t = Math.min(1, Math.max(0, (a - a0) / w));
      if (straight) return e0 + (e1 - e0) * t;
      const u = 1 - t;
      return e0 * u * u * (1 + 2 * t) + e1 * t * t * (3 - 2 * t) + w * t * u * (slope[i] * u - slope[i + 1] * t);
    };
  }

  /** Fills between two lines around the body; `lower` defaults to the bottom. */
  between(upper: (az: number) => number, lower: ((az: number) => number) | null, fill: string | CanvasGradient): void {
    const c = this.ctx;
    c.beginPath();
    for (let a = -180; a <= 180; a++) c.lineTo(this.x(a), this.y(upper(a)));
    if (lower) for (let a = 180; a >= -180; a--) c.lineTo(this.x(a), this.y(lower(a)));
    else { c.lineTo(W, H); c.lineTo(0, H); }
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }

  /** Strokes a line around the body; width in degrees. */
  line(at: (az: number) => number, width: number, color: string, from = -180, to = 180): void {
    const c = this.ctx;
    c.beginPath();
    for (let a = from; a <= to; a++) c.lineTo(this.x(a), this.y(at(a)));
    c.strokeStyle = color; c.lineWidth = width * this.px;
    c.stroke();
  }

  /** Gradient from elevation `top` down to `bottom`. */
  gradient(top: number, bottom: number, ...colors: string[]): CanvasGradient {
    const g = this.ctx.createLinearGradient(0, this.y(top), 0, this.y(bottom));
    colors.forEach((c, i) => g.addColorStop(i / Math.max(1, colors.length - 1), c));
    return g;
  }

  /** Canvas position of a point seen at (x, y) from the front. */
  project(x: number, y: number): [number, number] {
    const dx = x / BODY.x, dy = y / BODY.y;
    const z = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
    return [this.x(Math.atan2(dx, z) * DEG), this.y(Math.asin(Math.max(-1, Math.min(1, dy))) * DEG)];
  }

  /** Path through points seen from the front (body radii), wrapped onto the ball. */
  path(points: [number, number][], closed = true): void {
    const c = this.ctx;
    c.beginPath();
    const n = points.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [x0, y0] = points[i], [x1, y1] = points[(i + 1) % n];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 30));
      for (let k = i ? 1 : 0; k <= steps; k++) c.lineTo(...this.project(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps));
    }
    if (closed) c.closePath();
  }

  fill(color: string | CanvasGradient): void { this.ctx.fillStyle = color; this.ctx.fill(); }
  /** Width in degrees. */
  stroke(color: string, width: number): void { this.ctx.strokeStyle = color; this.ctx.lineWidth = width * this.px; this.ctx.stroke(); }

  texture(): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(this.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }
}
