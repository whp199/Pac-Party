// SPDX-License-Identifier: AGPL-3.0-or-later
/** Stickers of the chibis for menus and speech bubbles: the real model with a white die-cut border. */
import * as THREE from 'three';
import { REST_POSE, type CharId, type Expr } from '../../core/types';
import { createChibi } from './index';
import type { Chibi } from './kit';

/** Border and margin as fractions of the picture. */
const BORDER = 0.022;

/** Kept, because throwing away the last copy of a chibi would also throw away the compiled shaders. */
const models = new Map<CharId, Chibi>();

const composite = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  uniforms: { uMap: { value: null }, uBorder: { value: BORDER } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    varying vec2 vUv;
    uniform sampler2D uMap; uniform float uBorder;
    void main() {
      vec4 c = texture2D(uMap, vUv);
      float a = c.a;
      for (int i = 0; i < 40; i++) {
        float t = float(i) * 0.15707963;
        vec2 d = vec2(cos(t), sin(t));
        a = max(a, texture2D(uMap, vUv + d * uBorder).a);
        a = max(a, texture2D(uMap, vUv + d * uBorder * 0.55).a);
      }
      // premultiplied picture over the white border, then to sRGB without premultiplication
      vec3 rgb = clamp(c.rgb + vec3(a - c.a), 0.0, 1.0) / max(a, 0.001);
      rgb = mix(rgb * 12.92, 1.055 * pow(rgb, vec3(0.41667)) - 0.055, step(0.0031308, rgb));
      gl_FragColor = vec4(rgb, a);
    }`,
});

/** PNG data URL of a chibi seen from the front and slightly above, on a transparent background. */
export function renderPortrait(renderer: THREE.WebGLRenderer, id: CharId, expr: Expr, size: number): string {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#f4ecff', '#e8b8c0', 1.5));
  const sun = new THREE.DirectionalLight('#fff4e8', 2.1);
  sun.position.set(-2.2, 4, 3.4);
  scene.add(sun);
  let chibi = models.get(id);
  const fresh = !chibi;
  if (!chibi) models.set(id, (chibi = createChibi(id)));
  chibi.setPose({ ...REST_POSE, t: 0.4, expr });
  scene.add(chibi.root);
  const camera = new THREE.PerspectiveCamera(9.6, 1, 1, 20);
  camera.position.set(0, 1.75, 8.2);
  camera.lookAt(0, 0.525, 0);

  const target = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
  const clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  const { autoClear, toneMapping } = renderer;
  const shadows = renderer.shadowMap.enabled, xr = renderer.xr.enabled;

  const big = new THREE.WebGLRenderTarget(size * 2, size * 2, { type: THREE.HalfFloatType, samples: 4 });
  const out = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), composite);
  quad.frustumCulled = false;
  composite.uniforms.uMap.value = big.texture;
  const pixels = new Uint8Array(size * size * 4);
  try {
    renderer.autoClear = true;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = false;
    renderer.xr.enabled = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(big);
    renderer.render(scene, camera);
    // The very first draw with new shaders can come out without hair on some drivers. In the game the next
    // frame repairs that, a sticker would keep it. Never seen here, but a second draw costs next to nothing.
    if (fresh) renderer.render(scene, camera);
    renderer.setRenderTarget(out);
    renderer.render(quad, camera);
    renderer.readRenderTargetPixels(out, 0, 0, size, size, pixels);
  } finally {
    renderer.setRenderTarget(target, face, level);
    renderer.setClearColor(clear, alpha);
    renderer.autoClear = autoClear;
    renderer.toneMapping = toneMapping;
    renderer.shadowMap.enabled = shadows;
    renderer.xr.enabled = xr;
    composite.uniforms.uMap.value = null;
    big.dispose(); out.dispose(); quad.geometry.dispose();
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const image = new ImageData(size, size);
  const row = size * 4;
  for (let y = 0; y < size; y++) image.data.set(pixels.subarray((size - 1 - y) * row, (size - y) * row), y * row);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}
