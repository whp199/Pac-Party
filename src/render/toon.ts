// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The one look everything shares: soft three-step cel shading with a coloured rim light, plus ink
 * outlines made from an inverted hull. Use these helpers for characters, treats and props so that they
 * sit in the same picture.
 */
import * as THREE from 'three';

let ramp: THREE.DataTexture | null = null;

/** Soft-edged light ramp: a lifted shadow, a mid tone, full light. */
export function toonRamp(): THREE.DataTexture {
  if (ramp) return ramp;
  const n = 64;
  const data = new Uint8Array(n * 4);
  const step = (e: number, w: number, v: number) => Math.min(1, Math.max(0, (v - e + w) / (2 * w)));
  for (let i = 0; i < n; i++) {
    const v = i / (n - 1);
    const l = 0.62 + 0.2 * step(0.42, 0.05, v) + 0.18 * step(0.66, 0.06, v);
    data.fill(Math.round(l * 255), i * 4, i * 4 + 3);
    data[i * 4 + 3] = 255;
  }
  ramp = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  return ramp;
}

export interface ToonOptions {
  color?: THREE.ColorRepresentation;
  map?: THREE.Texture | null;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  emissiveMap?: THREE.Texture | null;
  /** Colour and strength of the light that wraps around the silhouette. */
  rim?: THREE.ColorRepresentation;
  rimStrength?: number;
  /** Size of the sugary highlight, 0 = none. */
  gloss?: number;
  vertexColors?: boolean;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
}

export type ToonMaterial = THREE.MeshToonMaterial & {
  /** Live uniforms: set `.value`. `flash` mixes the surface towards white. */
  toon: { flash: { value: number }; rimStrength: { value: number }; rim: { value: THREE.Color } };
};

/**
 * The pen for a picture that becomes a texture. `willReadFrequently` keeps the canvas in main memory: with some
 * graphics drivers (seen on AMD under Linux) a canvas painted by the graphics card arrives black in WebGL.
 */
export function pen(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

export function toon(o: ToonOptions = {}): ToonMaterial {
  const m = new THREE.MeshToonMaterial({
    color: o.color ?? 0xffffff,
    map: o.map ?? null,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
    emissiveMap: o.emissiveMap ?? null,
    gradientMap: toonRamp(),
    vertexColors: o.vertexColors ?? false,
    transparent: o.transparent ?? false,
    opacity: o.opacity ?? 1,
    side: o.side ?? THREE.FrontSide,
  }) as ToonMaterial;
  const gloss = o.gloss ?? 0.35;
  m.toon = {
    flash: { value: 0 },
    rimStrength: { value: o.rimStrength ?? 0.35 },
    rim: { value: new THREE.Color(o.rim ?? 0xffffff) },
  };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFlash = m.toon.flash;
    sh.uniforms.uRimStrength = m.toon.rimStrength;
    sh.uniforms.uRim = m.toon.rim;
    sh.uniforms.uGloss = { value: gloss };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uFlash; uniform float uRimStrength; uniform vec3 uRim; uniform float uGloss;`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 tv = normalize(vViewPosition);
          float ndv = clamp(dot(normalize(normal), tv), 0.0, 1.0);
          float rimT = smoothstep(0.55, 0.95, 1.0 - ndv);
          outgoingLight += uRim * rimT * uRimStrength;
          // one crisp candy highlight, up and to the left as in the promo art
          float hl = dot(normalize(normal), normalize(tv + vec3(-0.45, 0.75, 0.25)));
          outgoingLight += vec3(1.0) * smoothstep(0.965, 0.985, hl) * uGloss;
          outgoingLight = mix(outgoingLight, vec3(1.0), uFlash);
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'pac-toon-1';
  return m;
}

const outlineMats = new Map<string, THREE.ShaderMaterial>();

/** Ink outline material: back faces pushed out along the normal by `width` world units. */
export function outlineMaterial(color: THREE.ColorRepresentation = '#2a1c3a', width = 0.014): THREE.ShaderMaterial {
  const c = new THREE.Color(color);
  const key = `${c.getHexString()}:${width}`;
  let m = outlineMats.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: c }, uWidth: { value: width } }]),
      fog: true,
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        uniform float uWidth;
        void main() {
          vec3 n = normalize(mat3(modelMatrix) * normal);
          vec4 mvPosition = viewMatrix * (modelMatrix * vec4(position, 1.0) + vec4(n * uWidth, 0.0));
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform vec3 uColor;
        void main() {
          gl_FragColor = vec4(uColor, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    outlineMats.set(key, m);
  }
  return m;
}

/** Adds an outline hull as a child of `mesh` (same geometry, so it needs smooth normals). */
export function addOutline(mesh: THREE.Mesh, color: THREE.ColorRepresentation = '#2a1c3a', width = 0.014): THREE.Mesh {
  const o = new THREE.Mesh(mesh.geometry, outlineMaterial(color, width));
  o.name = 'outline';
  o.castShadow = o.receiveShadow = false;
  mesh.add(o);
  return o;
}

/** Deterministic pseudo-random numbers for building models and scenery. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Frees geometries, materials and textures below `root`. Cached shared outline materials are kept. */
export function disposeTree(root: THREE.Object3D): void {
  const shared = new Set<THREE.Material>(outlineMats.values());
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      if (shared.has(m)) continue;
      for (const v of Object.values(m)) if (v instanceof THREE.Texture && v !== ramp) v.dispose();
      m.dispose();
    }
  });
}
