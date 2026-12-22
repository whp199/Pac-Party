// SPDX-License-Identifier: AGPL-3.0-or-later
/** Things abilities leave on the floor: Inky's puddles and Neon's ribbon of light. */
import * as THREE from 'three';
import type { PropState } from '../core/types';
import { LAYER_NO_MIRROR } from './arenaShared';
import { Parts, TAU, ball, clamp01, floorQuad, partsMaterial, popIn, smooth, surface } from './itemsKit';
import { rng } from './toon';

export interface PropModel {
  root: THREE.Object3D;
  update(t: number, left: number, total: number): void;
  dispose(): void;
}

// -------------------------------------------------------------------------------------------- ink puddle

/** A few puddle shapes, shared by all puddles: Inky leaves one on every cell she walks over. */
const PUDDLES = 4;
const puddles: (THREE.BufferGeometry | null)[] = Array.from({ length: PUDDLES }, () => null);
let inkMaterial: THREE.Material | null = null;

function puddle(variant: number): THREE.BufferGeometry {
  const have = puddles[variant];
  if (have) return have;
  const rand = rng(variant * 91 + 17);
  const p = new Parts();
  const waves = [2, 3, 5].map((n, i) => ({ n, k: [0.07, 0.1, 0.06][i]!, at: rand() * TAU }));
  const edge = (a: number): number => 0.345 * waves.reduce((r, w) => r + w.k * Math.sin(a * w.n + w.at), 1);
  const dome = (rx: (a: number) => number, h: number, segments: number, rows: number) => surface(segments, rows, (u, v, o) => {
    // flat on top, plump at the edge, like a drop held together by its skin
    const a = u * TAU, r = rx(a), b = v * Math.PI / 2;
    o.set(Math.sin(a) * r * Math.sin(b) ** 0.8, h * Math.cos(b) ** 0.45, Math.cos(a) * r * Math.sin(b) ** 0.8);
  });
  const black = new THREE.Color('#150b26'), violet = new THREE.Color('#5a35a0');
  p.add(dome(edge, 0.042, 44, 9), (q, o) => {
    const r = Math.hypot(q.x, q.z) / edge(Math.atan2(q.x, q.z));
    o.copy(black).lerp(violet, 0.75 * smooth(0.62, 0.98, r));
  }, { gloss: 0 });
  for (let i = 0; i < 4; i++) {
    const a = rand() * TAU, r = edge(a) + 0.045 + rand() * 0.035, s = 0.026 + rand() * 0.03;
    p.add(dome(() => s, 0.02, 14, 4), '#241340', { at: [Math.sin(a) * r, 0, Math.cos(a) * r], scale: [1.25, 1, 0.95], gloss: 0.7 });
  }
  // painted highlights, up and to the left as everywhere in this world
  const shine = (x: number, z: number, w: number, d: number, yaw: number, c: string) =>
    p.add(ball(1, 14, 6), c, { at: [x, 0.043, z], rot: [0, yaw, 0], scale: [w, 0.006, d], glow: 1, gloss: 0 });
  shine(-0.13, -0.14, 0.095, 0.024, 0.55, '#f4ecff');
  shine(-0.225, -0.03, 0.03, 0.02, 1.1, '#f4ecff');
  shine(0.14, 0.13, 0.085, 0.016, 0.6, '#8d62e8');
  return (puddles[variant] = p.build());
}

function createInk(p: PropState): PropModel {
  inkMaterial ??= partsMaterial({ rim: '#a07cff', rimStrength: 0.5 });
  const root = new THREE.Group();
  const m = new THREE.Mesh(puddle(p.id % PUDDLES), inkMaterial);
  m.rotation.y = 0.25 * Math.sin(p.id * 2.4);
  m.position.y = 0.006;
  m.layers.set(LAYER_NO_MIRROR);
  m.receiveShadow = true;
  root.add(m);
  return {
    root,
    update(t, left, total) {
      const grow = popIn((total - left) / 0.32);
      const dry = smooth(0, 0.9, left);
      const wobble = 1 + 0.02 * Math.sin(t * 3 + p.id);
      const s = Math.max(1e-3, grow * (0.25 + 0.75 * dry) * clamp01(left / 0.12));
      m.scale.set(s * wobble, Math.max(1e-3, grow * dry), s * (2 - wobble));
    },
    // geometry and material belong to all puddles
    dispose: () => root.clear(),
  };
}

// ------------------------------------------------------------------------------------------- light trail

const TRAIL_VERTEX = `
  varying vec2 vP; varying vec2 vWorld;
  uniform float uHalf;
  void main() {
    vP = vec2(position.x, position.z * uHalf);               // across -1..1, along in cells
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

// Three ribbons that wave once per cell, so that the piece on the next cell carries on where this one ends.
const TRAIL_FRAGMENT = `
  varying vec2 vP; varying vec2 vWorld;
  uniform float uFade, uTime, uHalf, uAxis;
  void ribbon(inout vec4 c, float x, float mid, float w, vec3 col) {
    float d = abs(x - mid) / w;
    float body = smoothstep(1.0, 0.82, d);
    vec3 k = mix(col, vec3(1.0), smoothstep(0.55, 0.0, d) * 0.8);
    float glow = exp(-d * d * 0.55) * 0.45;
    float a = max(body, glow);
    c.rgb = mix(c.rgb, k, a);
    c.a = max(c.a, a);
  }
  void main() {
    float s = (uAxis > 0.5 ? vWorld.y : vWorld.x) * 6.28318;
    vec3 cyan = vec3(0.04, 0.80, 1.0), pink = vec3(1.0, 0.10, 0.72);
    float w = mix(0.05, 0.15, uFade);
    vec4 c = vec4(mix(cyan, pink, 0.5), 0.0);
    ribbon(c, vP.x, 0.34 * sin(s + 2.1), w * 0.8, mix(cyan, pink, 0.5 + 0.5 * sin(s * 0.5 + uTime * 2.0)));
    ribbon(c, vP.x, 0.46 * sin(s), w, cyan);
    ribbon(c, vP.x, 0.46 * sin(s + 3.6), w, pink);
    float ends = smoothstep(uHalf, uHalf - 0.12, abs(vP.y));
    gl_FragColor = vec4(c.rgb, c.a * ends * smoothstep(0.0, 0.7, uFade) * 0.95);
    #include <colorspace_fragment>
  }`;

function createTrail(p: PropState): PropModel {
  const root = new THREE.Group();
  const half = 0.56;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uFade: { value: 1 }, uTime: { value: 0 }, uHalf: { value: half }, uAxis: { value: p.dir % 2 === 0 ? 1 : 0 } },
    vertexShader: TRAIL_VERTEX, fragmentShader: TRAIL_FRAGMENT,
  });
  const mesh = new THREE.Mesh(floorQuad(), m);
  mesh.scale.set(0.36, 1, half);
  mesh.rotation.y = p.dir % 2 === 0 ? 0 : Math.PI / 2;
  mesh.position.y = 0.022;
  mesh.renderOrder = 4;
  mesh.layers.set(LAYER_NO_MIRROR);
  root.add(mesh);
  return {
    root,
    update(t, left, total) {
      m.uniforms.uTime.value = t;
      m.uniforms.uFade.value = clamp01(left / total);
    },
    dispose: () => m.dispose(),
  };
}

// -------------------------------------------------------------------------------------------------- all

/** The caller moves nothing: the model stands where the prop is. Decoys are chibis and made elsewhere. */
export function createProp(p: PropState): PropModel {
  const model = p.kind === 'ink' ? createInk(p) : p.kind === 'trail' ? createTrail(p)
    : { root: new THREE.Group(), update: () => undefined, dispose: () => undefined };
  model.root.position.set(p.x, 0, p.y);
  return model;
}
