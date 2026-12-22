// SPDX-License-Identifier: AGPL-3.0-or-later
/** Small things that stage, arena and sky share: layers, the floor reflection, glows, noise. */
import * as THREE from 'three';

/** Objects on this layer are seen by the camera but not by the floor mirror. */
export const LAYER_NO_MIRROR = 1;

/**
 * The stage writes the mirrored picture here and every reflecting floor reads it. `on` is 0 whenever
 * the picture is not being updated, so a floor can fade back to its painted gloss.
 */
export const mirror = {
  map: { value: null as THREE.Texture | null },
  matrix: { value: new THREE.Matrix4() },
  on: { value: 0 },
  /** Floors that want the picture; the stage skips the extra pass when there are none. */
  users: 0,
};

/** Animated by the stage once per frame, read by many materials. */
export const clock = { time: { value: 0 }, kick: { value: 0 } };

export const NOISE_GLSL = /* glsl */`
  float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float a = 0., k = .5; for (int i = 0; i < 4; i++) { a += k * vnoise(p); p = p * 2.03 + 17.; k *= .5; } return a; }`;

type Patch = (sh: THREE.WebGLProgramParametersWithUniforms) => void;

/** Adds shader changes to a material without losing the ones it already has. */
export function patch<M extends THREE.Material>(m: M, key: string, fn: Patch): M {
  const before = m.onBeforeCompile, oldKey = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => { before.call(m, sh, r); fn(sh); };
  m.customProgramCacheKey = () => `${oldKey}|${key}`;
  return m;
}

export interface GlowSpot { x: number; y: number; z: number; size: number; color: THREE.ColorRepresentation; strength: number }

/** toon()'s candy highlight belongs on round things; on wide flat lids it would cover half the screen. */
export function maskGloss(sh: THREE.WebGLProgramParametersWithUniforms, mask: string): void {
  sh.fragmentShader = sh.fragmentShader.replace('* uGloss;', `* uGloss * (${mask});`);
}

/** Soft round glows that always face the camera: one draw call for all of them. */
export function createGlows(spots: GlowSpot[], beat: number): THREE.Mesh {
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  const at = new Float32Array(spots.length * 4), col = new Float32Array(spots.length * 3);
  const c = new THREE.Color();
  spots.forEach((s, i) => {
    at.set([s.x, s.y, s.z, s.size], i * 4);
    c.set(s.color).multiplyScalar(s.strength);
    col.set([c.r, c.g, c.b], i * 3);
  });
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4));
  g.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
  g.instanceCount = spots.length;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uKick: clock.kick, uTime: clock.time, uBeat: { value: beat } },
    vertexShader: /* glsl */`
      attribute vec4 aAt; attribute vec3 aCol; varying vec3 vCol; varying vec2 vP;
      uniform float uKick, uTime, uBeat;
      void main() {
        float breathe = 1. + uBeat * uKick + .06 * sin(uTime * 1.7 + aAt.x * 2. + aAt.z);
        vCol = aCol * breathe; vP = position.xy * 2.;
        vec4 mv = viewMatrix * modelMatrix * vec4(aAt.xyz, 1.);
        mv.xy += position.xy * aAt.w * (1. + .08 * uBeat * uKick);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying vec2 vP;
      void main() {
        float r = length(vP); float a = exp(-r * r * 4.5) * smoothstep(1., .7, r);
        gl_FragColor = vec4(vCol * a, a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.layers.set(LAYER_NO_MIRROR);
  mesh.renderOrder = 5;
  return mesh;
}
