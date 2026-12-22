// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Renderer, lights, fog and post-processing.
 *
 * There is no tone mapping: the light levels below are balanced so that a fully lit surface shows its
 * own colour, which keeps the pastels as clean as in the promo art. The final pass only bends the last
 * few percent before white and lets very bright neon burn towards white in its core.
 *
 *   high    floor mirror, bloom, 4x multisampling, 2048 shadows
 *   medium  bloom, 2x multisampling, 1024 shadows
 *   low     straight to the canvas, round blob shadows
 */
import * as THREE from 'three';
import type { Theme } from '../core/themes';
import type { Quality, ThemeId } from '../core/types';
import { clock, LAYER_NO_MIRROR, mirror } from './arenaShared';

interface Levels { key: number; /** How far the key light is pulled towards white: warm hair must stay warm in the blue worlds. */ white: number; sky: number; shadow: number; fogFar: number; vignette: number; vignetteColor: string }
const LEVELS: Record<ThemeId, Levels> = {
  pastel_bakery: { key: 2.45, white: 0, sky: 1.3, shadow: 0.62, fogFar: 62, vignette: 0.3, vignetteColor: '#b06ab8' },
  neon_arcade: { key: 2.55, white: 0.55, sky: 1.3, shadow: 0.7, fogFar: 60, vignette: 0.5, vignetteColor: '#0a0428' },
  tea_garden: { key: 2.6, white: 0.5, sky: 1.5, shadow: 0.7, fogFar: 58, vignette: 0.45, vignetteColor: '#081428' },
};

interface Budget { samples: number; shadow: number; mirror: number; bloomLevels: number; pixels: number }
const BUDGET: Record<Quality, Budget> = {
  high: { samples: 4, shadow: 2048, mirror: 0.5, bloomLevels: 6, pixels: 4.2e6 },
  medium: { samples: 2, shadow: 1024, mirror: 0, bloomLevels: 5, pixels: 1.5e6 },
  low: { samples: 0, shadow: 0, mirror: 0, bloomLevels: 0, pixels: 1.4e6 },
};

/** Towards the key light: from the south-west, high up, so that the sides facing the camera are lit. */
const KEY_DIR = new THREE.Vector3(-0.42, 1, 0.5).normalize();
const KEY_RIGHT = new THREE.Vector3(0, 1, 0).cross(KEY_DIR).normalize();
const KEY_UP = new THREE.Vector3().crossVectors(KEY_DIR, KEY_RIGHT);

// three turns the shadow taps by a random angle per pixel, which shows as grain on smooth toon shading.
// With the angle fixed, the five filtered taps give a clean soft edge at this radius.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment
  .replaceAll('interleavedGradientNoise( gl_FragCoord.xy ) * PI2', '0.6');
// A face turned away from the light is in its own, gentle shade whatever the coarse shadow map says
// there, so round things keep a smooth edge between light and shade.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin
  .replace(/getShadow\( directionalShadowMap\[ i \].*?vDirectionalShadowCoord\[ i \] \)/,
    (call) => `mix( 1.0 - 0.4 * directionalLightShadow.shadowIntensity, ${call}, smoothstep( 0.0, 0.3, dot( geometryNormal, directLight.direction ) ) )`);

const FULLSCREEN_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

// --------------------------------------------------------------------------------------- blob shadows

const MAX_BLOBS = 48;
const blobTargets = new Map<THREE.Object3D, number>();

/** Gives an object a round contact shadow that follows it: all there is on 'low', a soft extra otherwise. */
export function addBlob(target: THREE.Object3D, radius = 0.42): void { blobTargets.set(target, radius); }
export function removeBlob(target: THREE.Object3D): void { blobTargets.delete(target); }

/** Is it in the picture, with everything it belongs to? A maze behind the character select is not. */
function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

class Blobs {
  readonly mesh: THREE.InstancedMesh;
  readonly strength = { value: 0.4 };
  readonly color = { value: new THREE.Color() };
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor() {
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uStrength: this.strength, uColor: this.color },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 vP; uniform float uStrength; uniform vec3 uColor;
        void main() { float r = length(vP); gl_FragColor = vec4(uColor, uStrength * smoothstep(1., .35, r));
        #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, MAX_BLOBS);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYER_NO_MIRROR);
    this.mesh.renderOrder = 1;
  }

  update(): void {
    let n = 0;
    for (const [o, r] of blobTargets) {
      if (n >= MAX_BLOBS || !o.parent || !shown(o)) continue;
      this.p.setFromMatrixPosition(o.matrixWorld);
      this.s.setFromMatrixScale(o.matrixWorld);
      const size = r * this.s.x * 1.25;
      this.m.makeScale(size, 1, size * 0.9).setPosition(this.p.x + 0.03, 0.014, this.p.z + 0.02);
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ------------------------------------------------------------------------------------ post-processing

/** Bloom by repeated halving and doubling: a wide, soft glow for a handful of texture reads. */
class Post {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly final: THREE.ShaderMaterial;
  private targets: THREE.WebGLRenderTarget[] = [];

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(g);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    const make = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, blending: THREE.Blending = THREE.NoBlending) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: FULLSCREEN_VERTEX, fragmentShader, blending, depthTest: false, depthWrite: false, transparent: blending !== THREE.NoBlending });
    this.down = make({ map: { value: null }, px: { value: new THREE.Vector2() }, threshold: { value: 1 }, first: { value: 0 } }, `
      varying vec2 vUv; uniform sampler2D map; uniform vec2 px; uniform float threshold; uniform float first;
      vec4 tap(vec2 o) {
        vec3 c = min(texture2D(map, vUv + o * px).rgb, vec3(6.));
        if (first < .5) return vec4(c, 1.);
        float m = max(c.r, max(c.g, c.b));
        c *= smoothstep(threshold + .1, threshold + .6, m);
        return vec4(c, 1.) / (1. + m);                    // tames single bright pixels
      }
      void main() {
        vec4 s = tap(vec2(0.)) * 4. + tap(vec2(-1., -1.)) + tap(vec2(1., -1.)) + tap(vec2(-1., 1.)) + tap(vec2(1., 1.));
        gl_FragColor = vec4(s.rgb / s.a, 1.);
      }`);
    this.up = make({ map: { value: null }, px: { value: new THREE.Vector2() }, amount: { value: 1 } }, `
      varying vec2 vUv; uniform sampler2D map; uniform vec2 px; uniform float amount;
      void main() {
        vec3 s = texture2D(map, vUv + vec2(-1., 0.) * px * 2.).rgb + texture2D(map, vUv + vec2(1., 0.) * px * 2.).rgb
               + texture2D(map, vUv + vec2(0., -1.) * px * 2.).rgb + texture2D(map, vUv + vec2(0., 1.) * px * 2.).rgb;
        s += 2. * (texture2D(map, vUv + vec2(-1., -1.) * px).rgb + texture2D(map, vUv + vec2(1., -1.) * px).rgb
                 + texture2D(map, vUv + vec2(-1., 1.) * px).rgb + texture2D(map, vUv + vec2(1., 1.) * px).rgb);
        gl_FragColor = vec4(s / 12. * amount, 1.);
      }`, THREE.AdditiveBlending);
    this.final = make({
      map: { value: null }, glow: { value: null }, strength: { value: 0 }, vignette: { value: 0 }, vignetteColor: { value: new THREE.Color() }, aspect: { value: 1 },
    }, `
      varying vec2 vUv; uniform sampler2D map, glow; uniform float strength, vignette, aspect; uniform vec3 vignetteColor;
      void main() {
        vec3 c = texture2D(map, vUv).rgb + texture2D(glow, vUv).rgb * strength;
        vec2 v = (vUv - .5) * vec2(mix(1., aspect, .35), 1.);
        c = mix(c, c * vignetteColor, vignette * smoothstep(.32, .95, length(v)));
        float over = max(0., max(c.r, max(c.g, c.b)) - 1.);
        c += over * .22;
        c = mix(c, .9 + .1 * (1. - exp(-(c - .9) / .1)), step(.9, c));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.;
      }`);
  }

  allocate(width: number, height: number, levels: number): void {
    this.free();
    for (let i = 0; i < levels; i++) {
      const t = new THREE.WebGLRenderTarget(Math.max(2, Math.round(width / 2 ** (i + 1))), Math.max(2, Math.round(height / 2 ** (i + 1))), { type: THREE.HalfFloatType, depthBuffer: false });
      this.targets.push(t);
    }
    this.final.uniforms.aspect.value = width / height;
  }

  setTheme(theme: Theme, levels: Levels): void {
    this.down.uniforms.threshold.value = theme.bloom.threshold;
    this.up.uniforms.amount.value = 0.3 + 0.55 * theme.bloom.radius;
    this.final.uniforms.strength.value = theme.bloom.strength;
    this.final.uniforms.vignette.value = levels.vignette;
    this.final.uniforms.vignetteColor.value.set(levels.vignetteColor);
  }

  private pass(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    r.setRenderTarget(to);
    r.render(this.scene, this.camera);
  }

  run(r: THREE.WebGLRenderer, source: THREE.WebGLRenderTarget): void {
    const autoClear = r.autoClear;
    r.autoClear = false;
    let from = source;
    this.targets.forEach((t, i) => {
      this.down.uniforms.map.value = from.texture;
      this.down.uniforms.px.value.set(1 / from.width, 1 / from.height);
      this.down.uniforms.first.value = i === 0 ? 1 : 0;
      this.pass(r, this.down, t);
      from = t;
    });
    for (let i = this.targets.length - 1; i > 0; i--) {
      this.up.uniforms.map.value = this.targets[i].texture;
      this.up.uniforms.px.value.set(0.5 / this.targets[i].width, 0.5 / this.targets[i].height);
      this.pass(r, this.up, this.targets[i - 1]);
    }
    this.final.uniforms.map.value = source.texture;
    this.final.uniforms.glow.value = this.targets[0].texture;
    this.pass(r, this.final, null);
    r.autoClear = autoClear;
  }

  free(): void { for (const t of this.targets) t.dispose(); this.targets = []; }
}

// ---------------------------------------------------------------------------------------------- stage

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 400);

  private quality: Quality;
  private theme: Theme | null = null;
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private readonly key = new THREE.DirectionalLight(0xffffff, 2);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  private readonly fog = new THREE.Fog(0xffffff, 20, 80);
  private fogFar = 60;
  private readonly blobs = new Blobs();
  private readonly post = new Post();
  private target: THREE.WebGLRenderTarget | null = null;
  private mirrorTarget: THREE.WebGLRenderTarget | null = null;
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private shadowHalf = 0;
  private readonly v = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    // The canvas itself is multisampled because 'low' draws straight into it and may be chosen at any time.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.camera.layers.enable(LAYER_NO_MIRROR);
    this.mirrorCamera.matrixAutoUpdate = true;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.camera.near = 1;
    this.key.shadow.camera.far = 90;
    this.scene.fog = this.fog;
    this.scene.add(this.key, this.key.target, this.hemi, this.blobs.mesh);
    this.quality = quality;
    this.setQuality(quality);
  }

  setTheme(theme: Theme): void {
    this.theme = theme;
    const l = LEVELS[theme.id];
    this.key.color.set(theme.light).lerp(new THREE.Color(1, 1, 1), l.white);
    this.key.intensity = l.key;
    this.key.shadow.intensity = l.shadow;
    this.hemi.color.set(theme.ambientSky);
    this.hemi.groundColor.set(theme.ambientGround);
    this.hemi.intensity = l.sky;
    this.fog.color.set(theme.fog);
    this.fogFar = l.fogFar;
    this.renderer.setClearColor(theme.fog, 1);
    this.blobs.color.value.set(theme.fog).multiplyScalar(0.12);
    this.post.setTheme(theme, l);
  }

  setQuality(q: Quality): void {
    this.quality = q;
    const b = BUDGET[q];
    const shadows = b.shadow > 0;
    // Materials notice this through the lights they are compiled for; no manual recompiling needed.
    this.renderer.shadowMap.enabled = shadows;
    this.key.castShadow = shadows;
    if (this.key.shadow.map) { this.key.shadow.map.dispose(); this.key.shadow.map = null; }
    if (shadows) this.key.shadow.mapSize.set(b.shadow, b.shadow);
    this.shadowHalf = 0;
    this.blobs.strength.value = shadows ? 0.16 : 0.42;
    this.allocate();
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(1, width); this.height = Math.max(1, height); this.dpr = dpr;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.allocate();
  }

  private allocate(): void {
    const b = BUDGET[this.quality];
    const fit = (pixels: number) => Math.min(this.dpr, Math.sqrt(pixels / (this.width * this.height)));
    const direct = this.quality === 'low';
    // only 'high' is worth a last pass over every pixel of a large screen; else the browser enlarges the canvas
    this.renderer.setPixelRatio(this.quality === 'high' ? Math.min(this.dpr, 2) : fit(b.pixels));
    this.renderer.setSize(this.width, this.height, true);
    this.target?.dispose();
    this.mirrorTarget?.dispose();
    this.target = this.mirrorTarget = null;
    this.post.free();
    mirror.map.value = null;
    if (direct) return;
    const scale = fit(b.pixels);
    const w = Math.max(2, Math.round(this.width * scale)), h = Math.max(2, Math.round(this.height * scale));
    this.target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: b.samples });
    this.post.allocate(w, h, b.bloomLevels);
    if (b.mirror > 0) {
      this.mirrorTarget = new THREE.WebGLRenderTarget(Math.round(w * b.mirror), Math.round(h * b.mirror), {
        type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
      });
      mirror.map.value = this.mirrorTarget.texture;
    }
  }

  render(dt: number): void {
    const r = this.renderer;
    clock.time.value += dt;
    r.info.reset();
    this.camera.updateMatrixWorld();
    this.scene.updateMatrixWorld();
    this.fitFog();
    this.blobs.update();
    if (this.key.castShadow) this.fitShadow();

    const mirrored = this.mirrorTarget !== null && mirror.users > 0 && this.camera.position.y > 0.05;
    mirror.on.value = mirrored ? 1 : 0;
    if (mirrored) {
      // The shadows of the last picture are good enough for a blurred mirror, and it must not draw them
      // itself: it does not see everything that casts one.
      r.shadowMap.autoUpdate = this.key.shadow.map === null;
      this.renderMirror(this.mirrorTarget!);
      r.shadowMap.autoUpdate = true;
    }
    if (!this.target) {
      r.setRenderTarget(null);
      r.render(this.scene, this.camera);
      return;
    }
    r.setRenderTarget(this.target);
    r.render(this.scene, this.camera);
    this.post.run(r, this.target);
  }

  /** Fog starts behind what the camera looks at, so that the far overview stays as clear as a close-up. */
  private fitFog(): void {
    const f = this.forward.set(0, 0, -1).transformDirection(this.camera.matrixWorld);
    const d = Math.min(60, this.camera.position.y / Math.max(0.16, -f.y));
    this.fog.near = d * 1.1 + 5;
    this.fog.far = d * 1.1 + this.fogFar;
  }

  /** Aims the shadow map at the visible part of the floor, moving in whole texels so that nothing swims. */
  private fitShadow(): void {
    const { camera, v } = this;
    const reach = Math.max(14, camera.position.y * 2.1);
    let r0 = Infinity, r1 = -Infinity, u0 = Infinity, u1 = -Infinity;
    for (let i = 0; i < 4; i++) {
      v.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, 0.5).unproject(camera).sub(camera.position).normalize();
      const t = v.y < -0.02 ? Math.min(reach, -camera.position.y / v.y) : reach;
      v.multiplyScalar(t).add(camera.position);
      v.y = 0;
      const a = v.dot(KEY_RIGHT), b = v.dot(KEY_UP);
      r0 = Math.min(r0, a); r1 = Math.max(r1, a); u0 = Math.min(u0, b); u1 = Math.max(u1, b);
    }
    const need = Math.min(20, Math.max(r1 - r0, u1 - u0) / 2 + 1);
    const cam = this.key.shadow.camera;
    if (need > this.shadowHalf || need < this.shadowHalf - 2.5) {
      this.shadowHalf = Math.ceil(need / 1.5) * 1.5;
      cam.left = cam.bottom = -this.shadowHalf;
      cam.right = cam.top = this.shadowHalf;
      cam.updateProjectionMatrix();
    }
    const texel = 2 * this.shadowHalf / this.key.shadow.mapSize.x;
    this.key.shadow.radius = Math.min(3, Math.max(1.2, 0.04 / texel));
    this.key.shadow.normalBias = 0.012 + texel * 1.5;
    const a = Math.round((r0 + r1) / 2 / texel) * texel, b = Math.round((u0 + u1) / 2 / texel) * texel;
    const at = this.key.target.position;
    at.copy(KEY_RIGHT).multiplyScalar(a).addScaledVector(KEY_UP, b);
    this.key.position.copy(at).addScaledVector(KEY_DIR, 45);
    this.key.updateMatrixWorld();
    this.key.target.updateMatrixWorld();
  }

  private renderMirror(to: THREE.WebGLRenderTarget): void {
    const { camera, mirrorCamera: m, renderer: r } = this;
    const e = camera.matrixWorld.elements;
    m.position.set(camera.position.x, -camera.position.y, camera.position.z);
    m.up.set(e[4], -e[5], e[6]);
    m.lookAt(this.v.set(camera.position.x - e[8], -(camera.position.y - e[9]), camera.position.z - e[10]));
    m.updateMatrixWorld();
    m.projectionMatrix.copy(camera.projectionMatrix);
    m.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirror.matrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // a floor must not read the texture that is being drawn; it is on the other layer, so it does not
    r.setClearAlpha(0);
    r.setRenderTarget(to);
    r.render(this.scene, m);
    r.setClearAlpha(1);
  }

  /** The theme in use, for previews and tools. */
  get currentTheme(): Theme | null { return this.theme; }
  get currentQuality(): Quality { return this.quality; }
}
