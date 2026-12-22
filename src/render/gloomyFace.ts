// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hand-drawn faces for the gloomies, one sheet of twelve cells per creature. Moods with moving eyes use
 * three cells: whites, irises, and everything that lies on top (lids, brows, mouth). The body shader
 * puts them together, so that the eyes can look around without another draw call.
 */
import * as THREE from 'three';
import type { GloomyKind } from '../core/types';
import { GLOOMIES } from '../core/roster';
import { TAU } from './itemsKit';
import { pen } from './toon';

export const SHEET_COLUMNS = 4;
export const SHEET_ROWS = 3;
const CELL = 320;

/** Cells of the sheet; -1 = nothing. */
export interface Look { back: number; iris: number; front: number }
export const LOOKS = {
  gloomy: { back: 0, iris: 1, front: 2 },
  calm: { back: -1, iris: -1, front: 3 },
  shy: { back: 4, iris: 5, front: 6 },
  happy: { back: -1, iris: -1, front: 7 },
  stunned: { back: 8, iris: 9, front: 10 },
  doze: { back: -1, iris: -1, front: 11 },
} as const satisfies Record<string, Look>;

interface Eye { x: number; y: number; r: number; /** Height / width. */ tall: number; /** Share of the eye under the lid. */ lid: number; /** Slant of the lid; positive = inner end lower. */ slant: number }
interface FaceSpec { eyes: [Eye, Eye]; iris: string; irisDeep: string; swirl: boolean; brow: number; mouth: 'pout' | 'wave' | 'flat' | 'droop' }

/** Units: the cell spans -1..1, y points down. Left eye first (left in the picture). */
export const FACES: Record<GloomyKind, FaceSpec> = {
  oomi: {
    eyes: [{ x: -0.4, y: 0.02, r: 0.29, tall: 1.08, lid: 0.42, slant: 0.3 }, { x: 0.4, y: 0.02, r: 0.29, tall: 1.08, lid: 0.42, slant: 0.3 }],
    iris: '#ff9a5a', irisDeep: '#7a1230', swirl: false, brow: 0.42, mouth: 'pout',
  },
  loopy: {
    eyes: [{ x: -0.38, y: 0.0, r: 0.31, tall: 1.06, lid: 0.27, slant: -0.1 }, { x: 0.38, y: 0.0, r: 0.31, tall: 1.06, lid: 0.27, slant: -0.1 }],
    iris: '#ffd3f0', irisDeep: '#b0217e', swirl: true, brow: -0.12, mouth: 'wave',
  },
  laggy: {
    eyes: [{ x: -0.42, y: 0.0, r: 0.28, tall: 1.0, lid: 0.52, slant: -0.06 }, { x: 0.42, y: 0.0, r: 0.28, tall: 1.0, lid: 0.52, slant: -0.06 }],
    iris: '#8df5ef', irisDeep: '#0d5a78', swirl: false, brow: -0.2, mouth: 'flat',
  },
  slop: {
    eyes: [{ x: -0.4, y: -0.03, r: 0.36, tall: 1.05, lid: 0.3, slant: -0.24 }, { x: 0.4, y: 0.1, r: 0.22, tall: 1.05, lid: 0.4, slant: -0.24 }],
    iris: '#ffe07a', irisDeep: '#7a3a0c', swirl: false, brow: -0.34, mouth: 'droop',
  },
};

const INK = '#2d1734';
type G = CanvasRenderingContext2D;

const stroke = (g: G, w: number, style = INK): void => { g.lineWidth = w; g.strokeStyle = style; g.lineCap = 'round'; g.lineJoin = 'round'; };
const oval = (g: G, x: number, y: number, rx: number, ry: number): void => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); };
const arc = (g: G, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number): void => {
  g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke();
};
/** Lighter or darker version of a colour. */
const shade = (color: string, k: number): string => {
  const c = new THREE.Color(color);
  return `#${(k < 0 ? c.lerp(new THREE.Color('#1c0b2e'), -k) : c.lerp(new THREE.Color('#ffffff'), k)).getHexString()}`;
};

function spiral(g: G, x: number, y: number, r: number, turns: number, w: number, color: string, mirrored: boolean): void {
  g.beginPath();
  for (let i = 0; i <= 90; i++) {
    const k = i / 90, a = k * TAU * turns * (mirrored ? -1 : 1), q = r * k;
    const px = x + Math.cos(a) * q, py = y + Math.sin(a) * q;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  stroke(g, w, color);
  g.stroke();
}

const whites = (g: G, f: FaceSpec, grow: number): void => {
  for (const e of f.eyes) {
    const r = e.r * grow, h = r * e.tall;
    const c = g.createLinearGradient(0, e.y - h, 0, e.y + h);
    c.addColorStop(0, '#c9bfe6'); c.addColorStop(0.42, '#fbf6ff'); c.addColorStop(1, '#ffffff');
    g.fillStyle = c;
    oval(g, e.x, e.y, r, h); g.fill();
  }
};

const irises = (g: G, f: FaceSpec): void => {
  for (const [i, e] of f.eyes.entries()) {
    if (f.swirl) {
      const r = e.r * 0.86;
      g.fillStyle = f.iris; oval(g, e.x, e.y, r, r); g.fill();
      spiral(g, e.x, e.y, r * 0.98, 2.4, e.r * 0.2, f.irisDeep, i === 1);
      continue;
    }
    const r = e.r * 0.66, y = e.y + e.r * 0.14, h = r * 1.1;
    const c = g.createLinearGradient(0, y - h, 0, y + h);
    c.addColorStop(0, shade(f.irisDeep, -0.45)); c.addColorStop(0.5, f.irisDeep); c.addColorStop(1, f.iris);
    g.fillStyle = c; oval(g, e.x, y, r, h); g.fill();
    stroke(g, 0.028, shade(f.irisDeep, -0.6)); g.stroke();
    g.fillStyle = shade(f.irisDeep, -0.75); oval(g, e.x, y - h * 0.02, r * 0.42, h * 0.46); g.fill();
    g.fillStyle = '#ffffff';
    oval(g, e.x - r * 0.36, y - h * 0.28, r * 0.24, r * 0.27); g.fill();
    g.globalAlpha = 0.8; oval(g, e.x + r * 0.36, y + h * 0.5, r * 0.12, r * 0.12); g.fill(); g.globalAlpha = 1;
  }
};

const shineIrises = (g: G, f: FaceSpec): void => {
  for (const e of f.eyes) {
    const r = e.r * 0.98, h = r * 1.08, y = e.y + e.r * 0.06;
    const c = g.createLinearGradient(0, y - h, 0, y + h);
    c.addColorStop(0, '#2b1c66'); c.addColorStop(0.5, '#5a52cc'); c.addColorStop(1, '#a6d8ff');
    g.fillStyle = c; oval(g, e.x, y, r, h); g.fill();
    g.fillStyle = '#ffffff';
    oval(g, e.x - r * 0.3, y - h * 0.34, r * 0.34, r * 0.38); g.fill();
    oval(g, e.x + r * 0.42, y + h * 0.26, r * 0.19, r * 0.2); g.fill();
    oval(g, e.x - r * 0.36, y + h * 0.48, r * 0.1, r * 0.1); g.fill();
    // tears welling up along the lower edge
    g.globalAlpha = 0.55; g.fillStyle = '#e8f6ff';
    g.beginPath(); g.ellipse(e.x, y + h * 0.86, r * 0.72, h * 0.26, 0, 0, TAU); g.fill(); g.globalAlpha = 1;
  }
};

const blush = (g: G, f: FaceSpec, strength: number, color = '255,84,130'): void => {
  for (const [i, e] of f.eyes.entries()) {
    const side = i ? 1 : -1, x = side * 0.68, y = Math.max(e.y, 0.02) + 0.37;
    const c = g.createRadialGradient(x, y, 0, x, y, 0.21);
    c.addColorStop(0, `rgba(${color},${strength})`); c.addColorStop(0.55, `rgba(${color},${strength * 0.7})`); c.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = c;
    g.save(); g.translate(x, y); g.scale(1, 0.62); g.translate(-x, -y); oval(g, x, y, 0.21, 0.21); g.fill(); g.restore();
    stroke(g, 0.022, `rgba(214,38,92,${Math.min(1, strength * 1.1)})`);
    for (const d of [-0.07, 0, 0.07]) { g.beginPath(); g.moveTo(x + d + 0.022, y - 0.045); g.lineTo(x + d - 0.022, y + 0.045); g.stroke(); }
  }
};

/** Lids, eye bags, brows, a sulking mouth, and the blue lines of a very bad day on the forehead. */
const gloomyFront = (g: G, f: FaceSpec, body: string): void => {
  const lid = shade(body, -0.2), crease = shade(body, -0.5);
  // gloom lines
  const veil = g.createLinearGradient(0, -0.98, 0, -0.28);
  veil.addColorStop(0, 'rgba(46,30,96,0)'); veil.addColorStop(0.3, 'rgba(46,30,96,0.42)'); veil.addColorStop(1, 'rgba(46,30,96,0)');
  g.strokeStyle = veil; g.lineCap = 'round'; g.lineWidth = 0.034;
  for (const [x, len] of [[0.02, 0.4], [0.14, 0.52], [0.26, 0.44], [0.38, 0.55], [0.5, 0.4]] as const) {
    g.beginPath(); g.moveTo(x, -0.92); g.lineTo(x + 0.005, -0.92 + len); g.stroke();
  }
  f.eyes.forEach((e, i) => {
    const side = i ? 1 : -1, r = e.r, h = r * e.tall;
    // bags under the eyes
    stroke(g, 0.03, crease);
    g.globalAlpha = 0.75;
    arc(g, e.x - r * 0.62, e.y + h * 1.08, e.x, e.y + h * 1.36, e.x + r * 0.62, e.y + h * 1.08);
    g.globalAlpha = 1;
    // the lid fills the eye from above down to a slanted edge
    g.save();
    oval(g, e.x, e.y, r * 1.01, h * 1.01); g.clip();
    const y = e.y - h + 2 * h * e.lid, s = e.slant * r * -side;
    g.fillStyle = 'rgba(60,34,100,0.28)';                    // its shadow on the eyeball
    g.beginPath(); g.moveTo(e.x - r * 1.2, y - s * 1.2 + 0.05); g.quadraticCurveTo(e.x, y + r * 0.12 + 0.05, e.x + r * 1.2, y + s * 1.2 + 0.05); g.lineTo(e.x + r * 2, e.y - h * 2); g.lineTo(e.x - r * 2, e.y - h * 2); g.fill();
    g.fillStyle = lid;
    g.beginPath(); g.moveTo(e.x - r * 1.2, y - s * 1.2); g.quadraticCurveTo(e.x, y + r * 0.12, e.x + r * 1.2, y + s * 1.2); g.lineTo(e.x + r * 2, e.y - h * 2); g.lineTo(e.x - r * 2, e.y - h * 2); g.fill();
    stroke(g, 0.075);
    arc(g, e.x - r * 1.2, y - s * 1.2, e.x, y + r * 0.12, e.x + r * 1.2, y + s * 1.2);
    g.restore();
    stroke(g, 0.046); oval(g, e.x, e.y, r, h); g.stroke();
    // a tired crease on the lid and one lash at the outer corner
    stroke(g, 0.034); g.beginPath(); g.moveTo(e.x + side * r * 0.97, y + s * side * 0.9); g.lineTo(e.x + side * r * 1.28, y + s * side * 0.9 - 0.045); g.stroke();
    // brow
    const by = e.y - h - 0.12, bs = f.brow * r;
    stroke(g, 0.07);
    arc(g, e.x - side * r * 0.72, by + bs * 0.9, e.x, by - 0.06, e.x + side * r * 0.66, by - bs * 0.5);
  });
  const y = 0.52;
  stroke(g, 0.05);
  if (f.mouth === 'pout') {
    arc(g, -0.15, y + 0.05, 0, y - 0.11, 0.15, y + 0.05);
    stroke(g, 0.03); arc(g, -0.05, y + 0.12, 0, y + 0.145, 0.05, y + 0.12);
  } else if (f.mouth === 'wave') {
    g.beginPath(); g.moveTo(-0.2, y + 0.02);
    g.bezierCurveTo(-0.14, y - 0.09, -0.09, y - 0.09, -0.05, y); g.bezierCurveTo(-0.01, y + 0.08, 0.04, y + 0.08, 0.08, y); g.bezierCurveTo(0.12, y - 0.07, 0.16, y - 0.06, 0.2, y + 0.02);
    g.stroke();
  } else if (f.mouth === 'flat') {
    arc(g, -0.13, y, 0.0, y - 0.035, 0.13, y + 0.015);
    g.fillStyle = 'rgba(190,238,255,0.9)'; g.beginPath(); g.ellipse(0.12, y + 0.075, 0.032, 0.055, 0, 0, TAU); g.fill(); stroke(g, 0.022); g.stroke();
  } else {
    // a big quivering lower lip
    arc(g, -0.22, y + 0.1, -0.02, y - 0.14, 0.2, y + 0.06);
    stroke(g, 0.032); arc(g, -0.09, y + 0.13, -0.01, y + 0.18, 0.08, y + 0.12);
  }
};

const shyFront = (g: G, f: FaceSpec): void => {
  blush(g, f, 0.85);
  f.eyes.forEach((e, i) => {
    const side = i ? 1 : -1, r = e.r * 1.14, h = r * e.tall;
    stroke(g, 0.05); oval(g, e.x, e.y, r, h); g.stroke();
    stroke(g, 0.09); g.beginPath(); g.ellipse(e.x, e.y, r, h, 0, Math.PI * 1.12, Math.PI * 1.88); g.stroke();
    // worried brows: the inner ends go up
    stroke(g, 0.055); arc(g, e.x - side * r * 0.6, e.y - h - 0.2, e.x, e.y - h - 0.17, e.x + side * r * 0.62, e.y - h - 0.04);
  });
  stroke(g, 0.048);
  g.beginPath(); g.moveTo(-0.15, 0.55);
  g.bezierCurveTo(-0.11, 0.47, -0.07, 0.47, -0.045, 0.54); g.bezierCurveTo(-0.02, 0.61, 0.02, 0.61, 0.045, 0.54); g.bezierCurveTo(0.07, 0.47, 0.11, 0.47, 0.15, 0.55);
  g.stroke();
};

const stunnedFront = (g: G, f: FaceSpec): void => {
  for (const [i, e] of f.eyes.entries()) {
    const side = i ? 1 : -1, r = e.r * 1.06;
    stroke(g, 0.05); oval(g, e.x, e.y, r, r * e.tall); g.stroke();
    stroke(g, 0.05); arc(g, e.x - side * r * 0.6, e.y - r - 0.2, e.x, e.y - r - 0.24, e.x + side * r * 0.6, e.y - r - 0.08);
  }
  // mouth hanging open, tongue out
  g.fillStyle = '#7a1f3e'; g.beginPath(); g.ellipse(0, 0.56, 0.13, 0.12, 0, 0, TAU); g.fill();
  g.save(); g.clip(); g.fillStyle = '#ff7d96'; oval(g, 0.02, 0.66, 0.1, 0.09); g.fill(); g.restore();
  stroke(g, 0.045); oval(g, 0, 0.56, 0.13, 0.12); g.stroke();
};

const closedEyes = (g: G, f: FaceSpec, up: boolean, w: number): void => {
  stroke(g, w);
  f.eyes.forEach((e, i) => {
    const side = i ? 1 : -1, r = Math.max(e.r, 0.26) * 0.86, k = up ? -1 : 1;
    arc(g, e.x - r, e.y - 0.1 * k + 0.02, e.x, e.y + r * 1.25 * k, e.x + r, e.y - 0.1 * k + 0.02);
    if (!up) { g.beginPath(); g.moveTo(e.x + side * r, e.y - 0.08); g.lineTo(e.x + side * (r + 0.09), e.y - 0.02); g.stroke(); }
  });
};

const calmFront = (g: G, f: FaceSpec): void => {
  blush(g, f, 0.5);
  closedEyes(g, f, false, 0.066);
  stroke(g, 0.05); arc(g, -0.13, 0.46, 0, 0.6, 0.13, 0.46);
};

const happyFront = (g: G, f: FaceSpec): void => {
  blush(g, f, 0.8);
  closedEyes(g, f, true, 0.085);
  // wide open laugh
  const mouth = (): void => { g.beginPath(); g.moveTo(-0.2, 0.38); g.quadraticCurveTo(0, 0.45, 0.2, 0.38); g.quadraticCurveTo(0.17, 0.72, 0, 0.72); g.quadraticCurveTo(-0.17, 0.72, -0.2, 0.38); g.closePath(); };
  g.fillStyle = '#a3264c'; mouth(); g.fill();
  g.save(); mouth(); g.clip(); g.fillStyle = '#ff8aa2'; oval(g, 0, 0.72, 0.14, 0.13); g.fill(); g.restore();
  stroke(g, 0.045); mouth(); g.stroke();
};

const dozeFront = (g: G, f: FaceSpec): void => {
  closedEyes(g, f, false, 0.06);
  g.fillStyle = '#7a1f3e'; oval(g, 0, 0.5, 0.06, 0.05); g.fill(); stroke(g, 0.036); g.stroke();
  // sleep bubble
  g.fillStyle = 'rgba(214,242,255,0.72)'; oval(g, 0.17, 0.6, 0.115, 0.115); g.fill(); stroke(g, 0.024, 'rgba(70,90,150,0.9)'); g.stroke();
  g.fillStyle = '#ffffff'; oval(g, 0.135, 0.56, 0.03, 0.035); g.fill();
};

const sheets = new Map<GloomyKind, THREE.CanvasTexture>();

/** Drawn once per creature and kept. */
export function faceSheet(kind: GloomyKind): THREE.CanvasTexture {
  let t = sheets.get(kind);
  if (t) return t;
  const canvas = document.createElement('canvas');
  canvas.width = CELL * SHEET_COLUMNS; canvas.height = CELL * SHEET_ROWS;
  const g = pen(canvas);
  const f = FACES[kind];
  const cell = (i: number, draw: () => void): void => {
    g.save();
    g.translate((i % SHEET_COLUMNS + 0.5) * CELL, (Math.floor(i / SHEET_COLUMNS) + 0.5) * CELL);
    g.beginPath(); g.rect(-CELL / 2, -CELL / 2, CELL, CELL); g.clip();
    g.scale(CELL / 2, CELL / 2);
    draw();
    g.restore();
  };
  cell(LOOKS.gloomy.back, () => whites(g, f, 1));
  cell(LOOKS.gloomy.iris, () => irises(g, f));
  cell(LOOKS.gloomy.front, () => gloomyFront(g, f, GLOOMIES[kind].color));
  cell(LOOKS.shy.back, () => whites(g, f, 1.14));
  cell(LOOKS.shy.iris, () => shineIrises(g, f));
  cell(LOOKS.shy.front, () => shyFront(g, f));
  cell(LOOKS.stunned.back, () => whites(g, f, 1.06));
  cell(LOOKS.stunned.iris, () => f.eyes.forEach((e, i) => spiral(g, e.x, e.y, e.r * 0.94, 2.5, 0.055, INK, i === 1)));
  cell(LOOKS.stunned.front, () => stunnedFront(g, f));
  cell(LOOKS.calm.front, () => calmFront(g, f));
  cell(LOOKS.happy.front, () => happyFront(g, f));
  cell(LOOKS.doze.front, () => dozeFront(g, f));
  t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  sheets.set(kind, t);
  return t;
}

// ------------------------------------------------------------------------------------------------ emotes

export const EMOTES = { surprise: 0, heart: 1, sleep: 2, bang: 3 } as const;
let emoteSheet: THREE.CanvasTexture | null = null;

/** Little signs that float above a head, four in a row. */
export function emotes(): THREE.CanvasTexture {
  if (emoteSheet) return emoteSheet;
  const S = 192, canvas = document.createElement('canvas');
  canvas.width = S * 4; canvas.height = S;
  const g = pen(canvas);
  const text = (i: number, s: string, fill: string, size: number, tilt: number): void => {
    g.save(); g.translate((i + 0.5) * S, S / 2 + 6); g.rotate(tilt);
    g.font = `700 ${size}px "Fredoka", "M PLUS Rounded 1c", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.strokeStyle = '#ffffff'; g.lineWidth = 40; g.strokeText(s, 0, 0);
    g.strokeStyle = '#4a2358'; g.lineWidth = 20; g.strokeText(s, 0, 0);
    g.fillStyle = fill; g.fillText(s, 0, 0);
    g.restore();
  };
  const heartPath = (x: number, y: number, r: number): void => {
    g.beginPath();
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * TAU;
      const px = x + (16 * Math.sin(a) ** 3) / 17 * r, py = y - ((13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) + 2.5) / 17 * r;
      if (i) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.closePath();
  };
  text(EMOTES.surprise, '!?', '#ffd84a', 124, -0.08);
  g.lineJoin = 'round';
  heartPath(S * 1.5, S / 2, 62); g.strokeStyle = '#ffffff'; g.lineWidth = 34; g.stroke();
  g.strokeStyle = '#7a1c50'; g.lineWidth = 16; g.stroke(); g.fillStyle = '#ff6fa8'; g.fill();
  g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(S * 1.5 - 26, S / 2 - 22, 13, 9, -0.6, 0, TAU); g.fill();
  g.save(); text(EMOTES.sleep, 'z', '#b9d4ff', 110, -0.12); g.restore();
  text(EMOTES.bang, '!', '#ff7d96', 130, 0.06);
  emoteSheet = new THREE.CanvasTexture(canvas);
  emoteSheet.colorSpace = THREE.SRGBColorSpace;
  return emoteSheet;
}
