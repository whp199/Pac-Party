// SPDX-License-Identifier: AGPL-3.0-or-later
/** Particles and floating words. Everything is pooled; an effect that is not on screen costs nothing. */
import * as THREE from 'three';
import { wordRoom } from '../core/screen';
import { LAYER_NO_MIRROR } from './arenaShared';
import { createPantry } from './itemsPantry';
import { ball, clamp01, extend, heart, lerp, popIn, smooth, surface } from './itemsKit';
import { disposeTree, pen, toon, type ToonMaterial } from './toon';

export interface Fx {
  root: THREE.Object3D;
  crumbs(at: THREE.Vector3, color: string, count: number): void;
  confetti(at: THREE.Vector3, count: number): void;
  hearts(at: THREE.Vector3, count: number): void;
  ring(at: THREE.Vector3, color: string, radius: number, seconds: number): void;
  puff(at: THREE.Vector3, color: string): void;
  words(at: THREE.Vector3, text: string, color: string, size?: number): void;
  update(dt: number, camera: THREE.Camera): void;
  clear(): void;
  dispose(): void;
}

const MAX = { crumbs: 96, confetti: 128, hearts: 40, puffs: 60, rings: 12, words: 12 } as const;
const CONFETTI = ['#ff6fb4', '#5cc8ff', '#ffd84a', '#6fe3a4', '#b088ff'];
const HEARTS = ['#ff5f9e', '#ff7fb6', '#ff5f9e', '#ffc93d', '#c98bff'];
const FONT = '"Fredoka", "M PLUS Rounded 1c", sans-serif';

const rand = (a: number, b: number): number => a + (b - a) * Math.random();
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

/** One particle. All kinds share it; what the free fields mean is up to the kind. */
interface Bit {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Rotation and its speed. */
  ax: number; ay: number; az: number; sx: number; sy: number; sz: number;
  size: number;
  age: number; life: number;
  seed: number;
  color: THREE.Color;
}
const newBit = (): Bit => ({
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, sx: 0, sy: 0, sz: 0, size: 1, age: 0, life: 1, seed: 0, color: new THREE.Color(),
});

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const Q2 = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const AXIS = new THREE.Vector3();
const TINT = new THREE.Color();

/** Bits that are alive sit at the front of `bits`; the instanced meshes draw exactly those. */
class Pool {
  readonly bits: Bit[];
  count = 0;
  readonly meshes: THREE.InstancedMesh[];
  readonly fade: THREE.InstancedBufferAttribute | null;
  private readonly colors: THREE.InstancedBufferAttribute;

  constructor(readonly max: number, geometry: THREE.BufferGeometry, materials: THREE.Material[], tinted: boolean, fading = false) {
    this.bits = Array.from({ length: max }, newBit);
    const matrices = new THREE.InstancedBufferAttribute(new Float32Array(max * 16), 16);
    matrices.setUsage(THREE.DynamicDrawUsage);
    const colors = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.fade = fading ? new THREE.InstancedBufferAttribute(new Float32Array(max), 1) : null;
    if (this.fade) geometry.setAttribute('aFade', this.fade);
    this.meshes = materials.map((m, i) => {
      const mesh = new THREE.InstancedMesh(geometry, m, 1);
      // body and outlines move together, so they read the same matrices
      mesh.instanceMatrix = matrices;
      if (tinted && i === 0) mesh.instanceColor = colors;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.count = 0;
      return mesh;
    });
    this.colors = colors;
  }

  /** A fresh bit; when the pool is full the one that is closest to its end makes room. */
  take(): Bit {
    let i = this.count;
    if (i < this.max) this.count++;
    else {
      let best = -1;
      for (let k = 0; k < this.max; k++) { const b = this.bits[k]!, d = b.age / b.life; if (d > best) { best = d; i = k; } }
    }
    const b = this.bits[i]!;
    b.age = 0;
    b.seed = Math.random();
    return b;
  }

  /** Ages everybody, drops the dead and lets `place` write matrix M (and return the opacity). */
  run(dt: number, place: (b: Bit, k: number, dt: number) => number): void {
    for (let i = 0; i < this.count;) {
      const b = this.bits[i]!;
      b.age += dt;
      if (b.age >= b.life) {
        const last = --this.count;
        this.bits[i] = this.bits[last]!;
        this.bits[last] = b;
        continue;
      }
      i++;
    }
    const n = this.count;
    const visible = n > 0;
    const matrices = this.meshes[0]!.instanceMatrix;
    for (let i = 0; i < n; i++) {
      const b = this.bits[i]!;
      const a = place(b, b.age / b.life, dt);
      M.toArray(matrices.array, i * 16);
      b.color.toArray(this.colors.array, i * 3);
      if (this.fade) this.fade.array[i] = a;
    }
    for (const m of this.meshes) { m.visible = visible; m.count = n; }
    if (!visible) return;
    matrices.needsUpdate = true;
    this.colors.needsUpdate = true;
    if (this.fade) this.fade.needsUpdate = true;
  }

  clear(): void { this.count = 0; for (const m of this.meshes) { m.visible = false; m.count = 0; } }
}

/** Ink hull for instanced particles. */
function hull(color: string, width: number, fading: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: fading, depthWrite: !fading,
    defines: fading ? { FADING: '' } : {},
    uniforms: { uColor: { value: new THREE.Color(color) }, uWidth: { value: width } },
    vertexShader: `
      uniform float uWidth;
      #ifdef FADING
        attribute float aFade;
      #endif
      varying float vFade;
      void main() {
        #ifdef FADING
          vFade = aFade;
        #else
          vFade = 1.0;
        #endif
        mat3 r = mat3(instanceMatrix);
        float s = length(r[0]);
        vec4 p = instanceMatrix * vec4(position, 1.0);
        p.xyz += normalize(r * normal) * uWidth * min(1.0, s * 5.0);
        vec4 mv = modelViewMatrix * p;
        // hulls that fade are drawn after the body; a little further away, one lobe of a heart does not
        // draw its rim across the other, which looks like a crack
        #ifdef FADING
          mv.xyz *= 1.0 + 0.45 * s / max(0.1, -mv.z);
        #endif
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vFade;
      void main() {
        gl_FragColor = vec4(uColor, vFade);
        #include <colorspace_fragment>
      }`,
  });
}

/** Lets the rim of tiny things run into their own darker colour, which reads as an outline. */
const inkRim = (m: ToonMaterial, fading: boolean): ToonMaterial => extend(m, `rim${fading ? 'f' : ''}`, (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${fading ? 'attribute float aFade;' : ''} varying float vFade;`)
    .replace('#include <uv_vertex>', `#include <uv_vertex>\nvFade = ${fading ? 'aFade' : '1.0'};`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vFade;')
    .replace('#include <opaque_fragment>', `
      float rimK = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
      outgoingLight = mix(diffuseColor.rgb * diffuseColor.rgb * 0.55, outgoingLight, smoothstep(0.22, 0.5, rimK));
      diffuseColor.a *= vFade;
      #include <opaque_fragment>`);
});

// ------------------------------------------------------------------------------------------------ rings

/** A band on the floor plus a low curtain of light above it, so that walls do not hide a shockwave. */
class Rings {
  readonly mesh: THREE.Mesh;
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(MAX.rings * 4), 4);
  private readonly look = new THREE.InstancedBufferAttribute(new Float32Array(MAX.rings * 4), 4);
  private readonly items = Array.from({ length: MAX.rings }, () => ({ x: 0, y: 0, z: 0, r: 1, age: 1, life: 1, color: new THREE.Color() }));
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private next = 0;

  constructor() {
    const pos: number[] = [], idx: number[] = [];
    // z marks the part: 0 floor quad, 1 curtain (x, y = angle, height)
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(x!, y!, 0);
    idx.push(0, 2, 1, 0, 3, 2);
    const n = 48;
    for (let i = 0; i <= n; i++) pos.push((i / n) * Math.PI * 2, 0, 1, (i / n) * Math.PI * 2, 1, 1);
    for (let i = 0; i < n; i++) { const a = 4 + i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geometry.setAttribute('aAt', this.at.setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aLook', this.look.setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(idx);
    this.geometry.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `
        attribute vec4 aAt; attribute vec4 aLook;
        varying vec3 vQ; varying vec4 vLook; varying float vR;
        void main() {
          vQ = position; vLook = aLook; vR = aAt.w;
          vec3 p;
          if (position.z < 0.5) p = vec3(position.x * aAt.w, 0.0, position.y * aAt.w);
          else {
            float r = aAt.w * 0.93;
            p = vec3(sin(position.x) * r, position.y * (0.18 + 0.1 * aAt.w) * (1.0 - aLook.w), cos(position.x) * r);
          }
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p + aAt.xyz, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vQ; varying vec4 vLook; varying float vR;
        void main() {
          float k = vLook.w;
          float a; float white = 0.0;
          if (vQ.z < 0.5) {
            float d = length(vQ.xy);
            if (d > 1.0) discard;
            float width = mix(0.30, 0.10, k) / max(0.35, min(vR, 1.6));   // band in units of the radius
            float e = (1.0 - d) / width;
            float band = smoothstep(0.0, 0.18, e) * smoothstep(1.6, 0.35, e);
            white = smoothstep(0.12, 0.3, e) * smoothstep(0.75, 0.45, e);
            a = band * 0.95 + d * d * 0.14;
          } else {
            a = pow(clamp(1.0 - vQ.y, 0.0, 1.0), 1.6) * 0.5;
            white = 0.25;
          }
          a *= 1.0 - smoothstep(0.45, 1.0, k);
          gl_FragColor = vec4(mix(vLook.rgb, vec3(1.0), white * 0.85), a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(this.geometry, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
    this.mesh.layers.set(LAYER_NO_MIRROR);
  }

  add(at: THREE.Vector3, color: string, radius: number, seconds: number): void {
    const r = this.items[this.next]!;
    this.next = (this.next + 1) % MAX.rings;
    r.x = at.x; r.y = Math.max(0.025, at.y * 0.5); r.z = at.z;
    r.r = radius; r.age = 0; r.life = Math.max(0.05, seconds);
    r.color.set(color);
  }

  update(dt: number): void {
    let n = 0;
    for (const r of this.items) {
      if (r.age >= r.life) continue;
      r.age += dt;
      const k = clamp01(r.age / r.life);
      const grow = 1 - (1 - k) ** 2.6;
      this.at.setXYZW(n, r.x, r.y, r.z, Math.max(0.05, r.r * grow));
      this.look.setXYZW(n, r.color.r, r.color.g, r.color.b, k);
      n++;
    }
    this.mesh.visible = n > 0;
    this.geometry.instanceCount = n;
    if (n) this.at.needsUpdate = this.look.needsUpdate = true;
  }

  clear(): void { for (const r of this.items) r.age = r.life; this.mesh.visible = false; }
}

// ------------------------------------------------------------------------------------------------ words

const CANVAS_W = 768;
const CANVAS_H = 144;
/** Smallest letter height as a share of the picture height: about 24 px at 720p. */
const MIN_SHARE = 0.034;
/** And never above this one, however close the camera is. */
const MAX_SHARE = MIN_SHARE * 1.9;
const LETTER = 0.42;                                        // capital height / canvas height

class Word {
  readonly mesh: THREE.Mesh;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.MeshBasicMaterial;
  readonly at = new THREE.Vector3();
  age = 1;
  life = 1;
  size = 1;
  tilt = 0;
  /** Upper limit in the picture. A word that made room for a banner does not go back up. */
  top = 1;
  /** Width of the lettering as a share of the canvas. */
  span = 1;

  constructor(quad: THREE.BufferGeometry) {
    const c = document.createElement('canvas');
    c.width = CANVAS_W; c.height = CANVAS_H;
    this.ctx = pen(c);
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 2;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false, fog: false });
    this.mesh = new THREE.Mesh(quad, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.layers.set(LAYER_NO_MIRROR);
  }

  write(text: string, color: string): void {
    const g = this.ctx;
    g.clearRect(0, 0, CANVAS_W, CANVAS_H);
    let px = 86;
    g.wordSpacing = '16px';
    g.font = `700 ${px}px ${FONT}`;
    const w = g.measureText(text).width;
    const room = CANVAS_W - 52;
    if (w > room) { px *= room / w; g.font = `700 ${px}px ${FONT}`; }
    this.span = Math.min(1, (Math.min(w, room) + 46) / CANVAS_W);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const x = CANVAS_W / 2, y = CANVAS_H / 2 + 4;
    // white sticker edge, plum ink, then a sugar-gloss fill
    g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 40; g.strokeText(text, x, y);
    g.strokeStyle = '#43204f'; g.lineWidth = 28; g.strokeText(text, x, y + 2);
    const c = new THREE.Color(color), hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    const light = `#${c.clone().lerp(new THREE.Color('#ffffff'), 0.72).getHexString()}`;
    const deep = `#${c.clone().setHSL(hsl.h, Math.min(1, hsl.s * 1.05), hsl.l * 0.9).getHexString()}`;
    const fill = g.createLinearGradient(0, y - px * 0.4, 0, y + px * 0.36);
    fill.addColorStop(0, light); fill.addColorStop(0.46, color); fill.addColorStop(1, deep);
    g.fillStyle = fill;
    g.fillText(text, x, y);
    this.texture.needsUpdate = true;
  }

  update(dt: number, camera: THREE.Camera, root: THREE.Object3D): void {
    this.age += dt;
    const k = this.age / this.life;
    if (k >= 1) { this.mesh.visible = false; return; }
    this.mesh.visible = true;
    const pop = popIn(this.age / 0.2);
    this.material.opacity = 1 - smooth(0.76, 1, k);
    if (wordRoom.top < this.top) this.top = Math.max(wordRoom.top, this.top - dt * 2.5);
    P.copy(this.at);
    P.y += 0.62 * (1 - (1 - k) ** 2.2);
    // world height of the canvas, never below the readable minimum
    let tall = 0.76 * this.size;
    const cam = camera as THREE.PerspectiveCamera;
    if (cam.isPerspectiveCamera) {
      const depth = Math.max(0.5, S.copy(P).applyMatrix4(root.matrixWorld).applyMatrix4(cam.matrixWorldInverse).z * -1);
      const view = 2 * depth * Math.tan((cam.fov * Math.PI) / 360) / cam.zoom;
      const share = lerp(1, this.size, 0.6) / LETTER;
      tall = Math.min(Math.max(tall, view * MIN_SHARE * share), view * MAX_SHARE * share);
      // keep the whole word inside the picture
      S.copy(P).applyMatrix4(root.matrixWorld).project(cam);
      const w = view * cam.aspect;
      const limitX = Math.max(0, 0.98 - ((tall * CANVAS_W) / CANVAS_H) * this.span / w);
      const half = (tall * 0.8) / view;
      const dx = Math.min(limitX, Math.max(-limitX, S.x)) - S.x, dy = Math.min(this.top - half, Math.max(half - 0.97, S.y)) - S.y;
      P.addScaledVector(AXIS.setFromMatrixColumn(cam.matrixWorld, 0), (dx * w) / 2);
      P.addScaledVector(AXIS.setFromMatrixColumn(cam.matrixWorld, 1), (dy * view) / 2);
    }
    this.mesh.position.copy(P);
    this.mesh.quaternion.copy(camera.quaternion).multiply(Q.setFromAxisAngle(S.set(0, 0, 1), this.tilt * pop));
    this.mesh.scale.set((tall * CANVAS_W) / CANVAS_H, tall, 1).multiplyScalar(Math.max(0.01, pop));
  }

  dispose(): void { this.texture.dispose(); this.material.dispose(); }
}

// --------------------------------------------------------------------------------------------- effects

function stripGeometry(): THREE.BufferGeometry {
  // a short curled ribbon, 1 long, 0.42 wide
  const g = new THREE.PlaneGeometry(1, 0.42, 6, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.2 * Math.sin(p.getX(i) * Math.PI * 1.3));
  g.computeVertexNormals();
  return g;
}

export function createFx(): Fx {
  const root = new THREE.Group();
  root.name = 'fx';

  const nugget = surface(9, 6, (u, v, o) => {
    const a = u * Math.PI * 2, b = v * Math.PI, s = Math.sin(b);
    const r = 1 + 0.16 * Math.sin(a * 2 + 1) * s + 0.12 * Math.sin(a * 3 + b * 4) * s;
    o.set(Math.sin(a) * s * r, Math.cos(b) * 0.86, Math.cos(a) * s * r);
  });
  const crumbs = new Pool(MAX.crumbs, nugget, [inkRim(toon({ gloss: 0.3, rimStrength: 0 }), false)], true);
  const paper = () => toon({ side: THREE.DoubleSide, rimStrength: 0, gloss: 0, emissive: '#ffffff', emissiveIntensity: 0.06 });
  const strips = new Pool(MAX.confetti / 2, stripGeometry(), [paper()], true);
  const dots = new Pool(MAX.confetti / 2, new THREE.CircleGeometry(0.3, 14), [paper()], true);
  const hearts = new Pool(MAX.hearts, heart(24, 14), [
    inkRim(toon({ gloss: 1, rimStrength: 0, transparent: true }), true), hull('#8e1f5c', 0.013, true), hull('#fff6fb', 0.03, true),
  ], true, true);
  hearts.meshes[1]!.renderOrder = 21; hearts.meshes[2]!.renderOrder = 22; hearts.meshes[0]!.renderOrder = 20;
  const puffs = new Pool(MAX.puffs, ball(1, 14, 10), [toon({ gloss: 0, rimStrength: 0.3 }), hull('#a88cc0', 0.013, false)], true);
  for (const p of [crumbs, strips, dots, hearts, puffs]) root.add(...p.meshes);
  const rings = new Rings();
  root.add(rings.mesh);
  const quad = new THREE.PlaneGeometry(1, 1);
  const words = Array.from({ length: MAX.words }, () => new Word(quad));
  words.forEach((w) => root.add(w.mesh));
  // one bit of size zero of each kind, so that the first heart does not have to wait for its shader
  const probes = [crumbs, strips, dots, hearts, puffs].flatMap((p) => p.meshes.map((m) => { const c = m.clone(); c.count = 1; return c; }));
  const pantry = createPantry([...probes, rings.mesh.clone(), words[0]!.mesh.clone()]);
  root.add(pantry.root);
  let order = 1000;
  let facing: THREE.Quaternion = new THREE.Quaternion();

  const fall = (b: Bit, dt: number, gravity: number, drag: number): void => {
    const d = Math.exp(-drag * dt);
    b.vx *= d; b.vz *= d; b.vy = b.vy * d - gravity * dt;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    b.ax += b.sx * dt; b.ay += b.sy * dt; b.az += b.sz * dt;
  };

  const placeCrumb = (b: Bit, k: number, dt: number): number => {
    fall(b, dt, 9.5, 0.6);
    if (b.y < b.size * 0.8) {                               // one or two little bounces, then rest
      b.y = b.size * 0.8; b.vy = Math.abs(b.vy) * 0.38; b.vx *= 0.6; b.vz *= 0.6; b.sx *= 0.5; b.sz *= 0.5;
    }
    M.compose(P.set(b.x, b.y, b.z), Q.setFromEuler(E.set(b.ax, b.ay, b.az)), S.setScalar(b.size * (1 - smooth(0.72, 1, k))));
    return 1;
  };

  const placeConfetti = (b: Bit, k: number, dt: number): number => {
    fall(b, dt, 3.4, 2.6);
    const flutter = Math.sin(b.age * 5 + b.seed * 20);
    b.x += flutter * 0.35 * dt; b.z += Math.cos(b.age * 4.1 + b.seed * 9) * 0.25 * dt;
    if (b.y < 0.03) {                                       // lies flat on the floor until it is gone
      b.y = 0.03 + b.seed * 0.01; b.vx = b.vz = 0;
      b.ax += (-Math.PI / 2 - b.ax) * Math.min(1, dt * 14); b.ay *= 0.9; b.sx = b.sy = 0;
    }
    M.compose(P.set(b.x, b.y, b.z), Q.setFromEuler(E.set(b.ax, b.ay, b.az)), S.setScalar(b.size * popIn(b.age / 0.12) * (1 - smooth(0.85, 1, k))));
    return 1;
  };

  const placeHeart = (b: Bit, k: number, dt: number): number => {
    b.vx *= Math.exp(-2.6 * dt); b.vz *= Math.exp(-2.6 * dt);
    b.vy += (0.62 - b.vy) * Math.min(1, 3 * dt);
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    const sway = Math.sin(b.age * 3.4 + b.seed * 6.3);
    AXIS.set(1, 0, 0).applyQuaternion(facing);
    P.set(b.x, b.y, b.z).addScaledVector(AXIS, sway * 0.07);
    // they face the viewer and rock like balloons
    Q.copy(facing).multiply(Q2.setFromEuler(E.set(0, 0.5 * Math.sin(b.age * 2.3 + b.seed * 9), sway * 0.22 + b.az)));
    const beat = 1 + 0.07 * Math.sin(b.age * 9 + b.seed * 6);
    M.compose(P, Q, S.setScalar(b.size * popIn(b.age / 0.28) * beat * (1 - 0.35 * smooth(0.7, 1, k))));
    return 1 - smooth(0.68, 1, k);
  };

  const placePuff = (b: Bit, k: number, dt: number): number => {
    const d = Math.exp(-3.4 * dt);
    b.vx *= d; b.vy *= d; b.vz *= d;
    b.x += b.vx * dt; b.y += (b.vy + 0.18) * dt; b.z += b.vz * dt;
    const s = b.size * (1 - (1 - clamp01(k / 0.22)) ** 3) * (1 - smooth(0.38, 1, k));
    M.compose(P.set(b.x, b.y, b.z), Q.identity(), S.setScalar(Math.max(1e-3, s)));
    return 1;
  };

  return {
    root,
    crumbs(at, color, count) {
      for (let i = 0; i < count; i++) {
        const b = crumbs.take(), a = Math.random() * Math.PI * 2, v = rand(0.5, 1.7);
        b.x = at.x + Math.sin(a) * 0.06; b.y = at.y + rand(-0.04, 0.08); b.z = at.z + Math.cos(a) * 0.06;
        b.vx = Math.sin(a) * v; b.vz = Math.cos(a) * v; b.vy = rand(1.4, 3);
        b.ax = rand(0, 6); b.ay = rand(0, 6); b.az = rand(0, 6); b.sx = rand(-9, 9); b.sy = rand(-5, 5); b.sz = rand(-9, 9);
        b.size = rand(0.032, 0.062); b.life = rand(0.55, 0.95);
        b.color.set(color).offsetHSL(rand(-0.015, 0.015), 0, rand(-0.07, 0.05));
      }
    },
    confetti(at, count) {
      for (let i = 0; i < count; i++) {
        const strip = i % 2 === 0;
        const b = (strip ? strips : dots).take(), a = Math.random() * Math.PI * 2, v = rand(0.8, 4.6);
        b.x = at.x; b.y = at.y; b.z = at.z;
        b.vx = Math.sin(a) * v; b.vz = Math.cos(a) * v; b.vy = rand(2.6, 5.8);
        b.ax = rand(0, 6); b.ay = rand(0, 6); b.az = rand(0, 6); b.sx = rand(-8, 8); b.sy = rand(-4, 4); b.sz = strip ? rand(-3, 3) : 0;
        b.size = rand(0.17, 0.25); b.life = rand(1.5, 2.5);
        b.color.set(pick(CONFETTI));
      }
    },
    hearts(at, count) {
      for (let i = 0; i < count; i++) {
        // to the left and right of the middle, so that they frame the faces and do not hide them
        const b = hearts.take(), side = i % 2 ? 1 : -1, a = side * rand(0.25, 0.75) * Math.PI, v = rand(0.8, 2.2);
        b.x = at.x + side * rand(0.35, 0.55); b.y = at.y + rand(-0.15, 0.1); b.z = at.z + Math.cos(a) * 0.12;
        b.vx = Math.sin(a) * v; b.vz = Math.cos(a) * v * 0.7; b.vy = rand(0.8, 1.9);
        b.az = rand(-0.25, 0.25);
        b.size = i % 4 === 0 ? rand(0.24, 0.3) : rand(0.14, 0.22); b.life = rand(1.3, 2.1);
        b.age = -rand(0, 0.12);
        b.color.set(pick(HEARTS));
      }
    },
    ring: (at, color, radius, seconds) => rings.add(at, color, radius, seconds),
    puff(at, color) {
      const n = 8;
      for (let i = 0; i < n; i++) {
        const b = puffs.take(), a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3), v = i === 0 ? 0.2 : rand(1, 1.7);
        b.x = at.x + Math.sin(a) * 0.08; b.y = at.y + rand(-0.05, 0.1); b.z = at.z + Math.cos(a) * 0.08;
        b.vx = Math.sin(a) * v; b.vz = Math.cos(a) * v; b.vy = rand(0.1, 0.8);
        b.size = i === 0 ? 0.24 : rand(0.11, 0.19); b.life = rand(0.5, 0.75);
        b.color.set('#ffffff').lerp(TINT.set(color), i % 2 ? 0.62 : 0.3);
      }
    },
    words(at, text, color, size = 1) {
      let w = words[0]!;
      for (const c of words) if (c.age / c.life > w.age / w.life) w = c;
      w.at.copy(at);
      // words that start at the same place stack up instead of covering each other
      for (const o of words) if (o !== w && o.age < 0.5 && o.at.distanceTo(w.at) < 0.45) w.at.y = o.at.y + 0.5 * Math.max(o.size, size);
      w.write(text, color);
      w.size = size;
      w.life = 1.15 + 0.35 * size;
      w.age = 0;
      w.top = wordRoom.top;
      w.tilt = rand(-0.07, 0.07);
      w.mesh.renderOrder = order++;
    },
    update(dt, camera) {
      pantry.update();
      facing = camera.quaternion;
      crumbs.run(dt, placeCrumb);
      strips.run(dt, placeConfetti);
      dots.run(dt, placeConfetti);
      hearts.run(dt, placeHeart);
      puffs.run(dt, placePuff);
      rings.update(dt);
      for (const w of words) if (w.age < w.life) w.update(dt, camera, root);
    },
    clear() {
      for (const p of [crumbs, strips, dots, hearts, puffs]) p.clear();
      rings.clear();
      for (const w of words) { w.age = w.life; w.mesh.visible = false; }
    },
    dispose() {
      for (const w of words) w.dispose();
      for (const p of [crumbs, strips, dots, hearts, puffs]) for (const m of p.meshes) m.dispose();
      for (const m of probes) m.dispose();
      root.remove(pantry.root);                             // its shapes are shared and stay for the next stage
      pantry.dispose();
      disposeTree(root);
    },
  };
}
