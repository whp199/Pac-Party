// SPDX-License-Identifier: AGPL-3.0-or-later
/** Everything edible: the pellet field (instanced, animated on the GPU) and the bonus treats. */
import * as THREE from 'three';
import { Pellet, type BeatInfo, type Maze, type TreatKind } from '../core/types';
import type { Theme } from '../core/themes';
import { LAYER_NO_MIRROR } from './arenaShared';
import { disposeTree, outlineMaterial, toon, type ToonMaterial } from './toon';
import {
  FLAME_FRAGMENT, FLAME_VERTEX, SWEET_INK, ball, clamp01, createFlames, discMaterial, extend, flameGeometry, floorQuad,
  inkPart, lerp, partsMaterial, popIn, type Flames,
} from './itemsKit';
import { PARTY_FLAME, fieldMacaron, partyCake, treatShape } from './itemsModels';

// -------------------------------------------------------------------------------------------- the field

export interface PelletField {
  root: THREE.Object3D;
  sync(p: Uint8Array): void;
  eat(x: number, y: number): void;
  update(t: number, dt: number, beat: BeatInfo): void;
  dispose(): void;
}

/** No lemon here: it would look like a big pellet. */
const MACARON_TINTS = ['#ff8fc6', '#7fe6bc', '#c6a4ff', '#8fd0ff'];
const NEVER = -100;

/**
 * Motion of one piece. aCell = grid x, grid y, time it appeared, time it was eaten (negative = still
 * there). Everything that belongs to a piece (body, ink, halo, flame) runs the same function, so
 * nothing has to be moved from JavaScript.
 */
const PIECE = `
  attribute vec4 aCell;
  uniform float uTime, uWave, uWaveGain; uniform vec2 uCenter; uniform vec3 uMotion; // base height, bob, turns
  float pieceSeed() { return fract(sin(dot(aCell.xy, vec2(12.9898, 78.233))) * 43758.5453); }
  float pieceLight() {
    float c = cos(6.28318 * (length(aCell.xy - uCenter) * 0.14 - uWave * 0.5));
    return pow(max(c, 0.0), 5.0) * uWaveGain;
  }
  float pieceScale() {
    float a = clamp((uTime - aCell.z) / 0.42, 0.0, 1.0) - 1.0;
    float s = a <= -1.0 ? 0.0 : 1.0 + 2.9 * a * a * a + 1.9 * a * a;
    if (aCell.w > 0.0) {
      float g = clamp((uTime - aCell.w) / 0.17, 0.0, 1.0);
      s *= g < 0.45 ? mix(1.0, 1.5, g / 0.45) : mix(1.5, 0.0, (g - 0.45) / 0.55);
    }
    return s;
  }
  float pieceY() { return uMotion.x + uMotion.y * sin(uTime * 2.4 + pieceSeed() * 6.28318); }
  mat2 pieceTurn() {
    float a = uTime * uMotion.z + pieceSeed() * 6.28318;
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
  }
  vec3 piecePlace(vec3 p) {
    p *= pieceScale() * (1.0 + 0.16 * pieceLight());
    p.xz = pieceTurn() * p.xz;
    return p + vec3(aCell.x, pieceY(), aCell.y);
  }`;

type Uniforms = Record<string, THREE.IUniform>;

function placeOnBoard(m: ToonMaterial, key: string, uniforms: Uniforms, fragment: string): ToonMaterial {
  return extend(m, `field-${key}-${fragment.length}`, (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${PIECE}\nvarying float vLight; varying vec3 vTint; uniform vec3 uTints[4];`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        objectNormal.xz = pieceTurn() * objectNormal.xz;
        vLight = pieceLight();
        vTint = uTints[int(floor(pieceSeed() * 3.999))];`)
      .replace('#include <begin_vertex>', 'vec3 transformed = piecePlace(position);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLight; varying vec3 vTint;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n${key === 'macaron' ? 'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vTint, vFx.z);' : ''}`)
      .replace('#include <opaque_fragment>', `${fragment}\n#include <opaque_fragment>`);
  });
}

/** Ink hull for pieces on the board; toon.ts has the same thing for ordinary meshes. */
function boardOutline(uniforms: Uniforms, color: string, width: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms, uColor: { value: new THREE.Color(color) }, uWidth: { value: width } },
    vertexShader: `
      #include <common>
      #include <fog_pars_vertex>
      ${PIECE}
      uniform float uWidth;
      void main() {
        vec3 n = normal;
        n.xz = pieceTurn() * n.xz;
        vec3 p = piecePlace(position) + n * uWidth * min(1.0, pieceScale());
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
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
}

/**
 * The glow around a piece: one quad that faces the camera and one that lies on the floor, for all
 * pieces of a kind in a single draw call. Premultiplied: paint on bright floors, light on dark ones.
 */
function haloMaterial(uniforms: Uniforms, o: { color: string; pool: string; size: number; floor: number; rays: number; alpha: number; dark: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide,
    uniforms: {
      ...uniforms,
      uColor: { value: new THREE.Color(o.color) }, uPool: { value: new THREE.Color(o.pool) },
      uSize: { value: o.size }, uFloor: { value: o.floor }, uRays: { value: o.rays }, uAlpha: { value: o.alpha }, uDark: { value: o.dark },
    },
    vertexShader: `
      ${PIECE}
      uniform float uSize, uFloor;
      varying vec3 vQ; varying float vL; varying float vS; varying float vH;
      void main() {
        vH = 1.0; vQ = position; vS = pieceScale(); vL = pieceLight();
        float grow = min(1.0, vS) * (1.0 + 0.25 * vL);
        if (position.z < 0.5) {
          vec4 mv = modelViewMatrix * vec4(aCell.x, pieceY(), aCell.y, 1.0);
          mv.xy += position.xy * uSize * grow;
          gl_Position = projectionMatrix * mv;
          vH = pieceY() + position.y * uSize * grow * viewMatrix[1][1];     // height above the floor
        } else {
          vec3 p = vec3(aCell.x + position.x * uFloor * grow, 0.014, aCell.y + position.y * uFloor * grow);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          // the floor mirror looks up from below: it should see the glow, but not what is painted on the floor
          if (cameraPosition.y < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }
      }`,
    fragmentShader: `
      uniform vec3 uColor, uPool; uniform float uRays, uAlpha, uDark, uTime;
      varying vec3 vQ; varying float vL; varying float vS; varying float vH;
      void main() {
        float d = length(vQ.xy);
        if (d > 1.0 || vS < 0.01) discard;
        float fall = (1.0 - d) * (1.0 - d);
        if (vQ.z < 0.5) {
          float a = fall * uAlpha * (1.0 + 0.9 * vL);
          float ang = atan(vQ.y, vQ.x);
          float ray = pow(0.5 + 0.5 * cos(ang * 8.0 + uTime * 0.7), 4.0) * smoothstep(1.0, 0.45, d);
          a = min(1.0, a + ray * uRays * (0.75 + 0.25 * sin(uTime * 3.0))) * smoothstep(0.0, 0.26, vH);
          gl_FragColor = vec4(uColor, 1.0);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * mix(0.85, 0.12, uDark));
        } else {
          // a soft contact shadow, and around cakes a pool of light with a breathing ring
          float sh = (1.0 - smoothstep(0.0, uRays > 0.0 ? 0.52 : 1.0, d)) * mix(0.30, 0.42, uDark);
          float wave = fract(uTime * 0.55);
          float ring = smoothstep(0.085, 0.03, abs(d - (0.42 + 0.48 * wave))) * (1.0 - wave * wave);
          float pool = uRays > 0.0 ? fall * 0.35 + ring : fall * 0.55 * vL;
          gl_FragColor = vec4(uPool, 1.0);
          #include <colorspace_fragment>
          vec3 shade = vec3(0.30, 0.10, 0.28) * mix(1.0, 0.2, uDark);
          gl_FragColor = vec4(shade * sh * (1.0 - pool) + gl_FragColor.rgb * pool, max(sh * (1.0 - pool), pool * mix(0.9, 0.25, uDark)));
        }
      }`,
  });
}

let haloQuads: THREE.BufferGeometry | null = null;
function haloGeometry(): THREE.BufferGeometry {
  if (!haloQuads) {
    const p: number[] = [];
    for (const z of [1, 0]) p.push(-1, -1, z, 1, -1, z, 1, 1, z, -1, 1, z);
    haloQuads = new THREE.BufferGeometry();
    haloQuads.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    haloQuads.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  }
  return haloQuads;
}

/** All pieces of one kind. Slots are handed out per cell once and then only switched on and off. */
class Layer {
  readonly cells: THREE.InstancedBufferAttribute;
  private readonly slot: Int16Array;
  private readonly geometries: THREE.InstancedBufferGeometry[] = [];
  private readonly meshes: THREE.Mesh[] = [];
  private count = 0;

  constructor(cellCount: number, capacity: number) {
    this.cells = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.cells.setUsage(THREE.DynamicDrawUsage);
    this.slot = new Int16Array(cellCount).fill(-1);
  }

  mesh(source: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(source.getIndex()!.clone());
    g.setDrawRange(source.drawRange.start, source.drawRange.count);
    for (const [name, a] of Object.entries(source.attributes)) g.setAttribute(name, a.clone());
    g.setAttribute('aCell', this.cells);
    g.instanceCount = 0;
    this.geometries.push(g);
    const m = new THREE.Mesh(g, material);
    m.frustumCulled = false;
    m.visible = false;
    this.meshes.push(m);
    return m;
  }

  set(cell: number, w: number, there: boolean, now: number): void {
    const a = this.cells.array;
    let s = this.slot[cell];
    if (s < 0) {
      if (!there) return;
      s = this.slot[cell] = this.count++;
      a[s * 4] = cell % w; a[s * 4 + 1] = Math.floor(cell / w);
      a[s * 4 + 2] = now; a[s * 4 + 3] = -1;
      for (const g of this.geometries) g.instanceCount = this.count;
      for (const m of this.meshes) m.visible = true;
    } else if (there && a[s * 4 + 3] >= 0) {
      a[s * 4 + 2] = now; a[s * 4 + 3] = -1;
    } else if (!there && a[s * 4 + 3] < 0) {
      a[s * 4 + 3] = 0.001;                                  // long ago: gone without a pop
    } else return;
    this.cells.needsUpdate = true;
  }

  /** True if there was something to eat. */
  eat(cell: number, now: number): boolean {
    const s = this.slot[cell];
    if (s < 0 || this.cells.array[s * 4 + 3] >= 0) return false;
    this.cells.array[s * 4 + 3] = now;
    this.cells.needsUpdate = true;
    return true;
  }
}

/** Perceived brightness of the floor decides how glows are blended. */
const isDark = (theme: Theme): number => {
  const c = new THREE.Color(theme.floorA).convertLinearToSRGB();
  return clamp01(1.15 - 1.35 * (0.3 * c.r + 0.59 * c.g + 0.11 * c.b));
};

export function createPelletField(maze: Maze, theme: Theme): PelletField {
  const root = new THREE.Group();
  root.name = 'pellets';
  const { w, h } = maze;
  const dark = isDark(theme);
  // the clock starts late enough for "appeared long ago"
  const time = { value: 10 };
  const wave = { value: 0 }, waveGain = { value: 0.5 };
  const center = { value: new THREE.Vector2((w - 1) / 2, (h - 1) / 2) };
  const tints = { value: MACARON_TINTS.map((c) => new THREE.Color(c)) };
  const shared = (base: number, bob: number, turns: number): Uniforms => ({
    uTime: time, uWave: wave, uWaveGain: waveGain, uCenter: center, uTints: tints, uMotion: { value: new THREE.Vector3(base, bob, turns) },
  });
  let floorCells = 0;
  for (let i = 0; i < w * h; i++) if (maze.tiles[i] === 0) floorCells++;
  const sugar = new Layer(w * h, floorCells), macarons = new Layer(w * h, floorCells), cakes = new Layer(w * h, floorCells);

  // ---- sugar pearls: the ink is painted on the rim, which saves a second draw for some 180 of them
  {
    const u = shared(0.24, 0.014, 0);
    const pearl = toon({ color: theme.pellet, rimStrength: 0, gloss: 0 });
    placeOnBoard(pearl, 'pearl', { ...u, uDeep: { value: new THREE.Color(theme.pelletGlow) } }, `{
      vec3 pn = normalize(normal); vec3 pv = normalize(vViewPosition);
      float f = clamp(dot(pn, pv), 0.0, 1.0);
      float up = pn.y * 0.5 + 0.5 - pn.x * 0.12;
      vec3 c = mix(uDeep * vec3(0.96, 0.72, 0.42), diffuseColor.rgb, smoothstep(0.12, 0.62, up));
      c = mix(c, vec3(1.0, 0.97, 0.74), smoothstep(0.55, 1.0, up) * 0.55);
      c += uDeep * smoothstep(0.32, 0.05, up) * smoothstep(0.25, 0.6, f) * 0.45;   // light bounced up from the floor
      c = mix(c, vec3(1.0, 0.98, 0.86), vLight * ${lerp(0.22, 0.6, dark).toFixed(2)});   // cream floor, cream pearls
      c = mix(vec3(0.42, 0.16, 0.10), c, smoothstep(0.28, 0.46, f));
      float hl = dot(pn, normalize(vec3(-0.38, 0.52, 0.86)));
      c = mix(c, vec3(1.0), smoothstep(0.93, 0.955, hl));
      outgoingLight = c;
    }`);
    extend(pearl, 'deep', (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uDeep;'); });
    root.add(
      sugar.mesh(haloGeometry(), haloMaterial(u, { color: theme.pelletGlow, pool: theme.pelletGlow, size: 0.235, floor: 0.13, rays: 0, alpha: lerp(0.75, 0.9, dark), dark })),
      sugar.mesh(ball(0.085, 14, 9), pearl),
    );
  }

  // ---- macarons
  {
    const u = shared(0.2, 0.026, 0.8);
    const body = placeOnBoard(partsMaterial(), 'macaron', u, dark > 0.5
      ? 'outgoingLight = min(outgoingLight * 0.86 + diffuseColor.rgb * vLight * 0.08, vec3(0.94));'      // more turns white, and the bloom adds to it
      : 'outgoingLight += diffuseColor.rgb * vLight * 0.25;');
    const g = fieldMacaron();
    root.add(
      macarons.mesh(haloGeometry(), haloMaterial(u, { color: '#fff4fb', pool: theme.pelletGlow, size: 0.3, floor: 0.2, rays: 0, alpha: lerp(0.5, 0.35, dark), dark })),
      macarons.mesh(g, body),
      macarons.mesh(inkPart(g), boardOutline(u, SWEET_INK, 0.012)),
    );
    g.dispose();
  }

  // ---- party cakes
  {
    const u = shared(0.12, 0.045, 0.7);
    const body = placeOnBoard(partsMaterial(), 'cake', u, `outgoingLight = min(outgoingLight + diffuseColor.rgb * (${(0.2 * dark).toFixed(3)} + vLight * 0.14), vec3(${lerp(1, 0.9, dark).toFixed(3)}));`);
    const g = partyCake();
    const flame = new THREE.ShaderMaterial({
      uniforms: { ...u, uFoot: { value: new THREE.Vector3(...PARTY_FLAME) }, uSize: { value: 0.19 } },
      vertexShader: `${PIECE} uniform vec3 uFoot; uniform float uSize; ${FLAME_VERTEX.replace('uniform float uTime;', '')}
        void main() {
          vY = position.y;
          vec3 n = normal; n.xz = pieceTurn() * n.xz;
          vN = normalMatrix * n;
          vec4 mv = modelViewMatrix * vec4(piecePlace(flicker(position, pieceSeed()) * uSize + uFoot), 1.0);
          vV = -mv.xyz;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: FLAME_FRAGMENT,
    });
    root.add(
      cakes.mesh(haloGeometry(), haloMaterial(u, {
        color: dark > 0.5 ? '#ffd27a' : '#ffcf3a', pool: dark > 0.5 ? theme.accent : '#ffb21e', size: 0.86, floor: 0.72, rays: lerp(0.8, 0.42, dark), alpha: lerp(1.1, 0.85, dark), dark,
      })),
      cakes.mesh(g, body),
      cakes.mesh(inkPart(g), boardOutline(u, SWEET_INK, 0.014)),
      cakes.mesh(flameGeometry(), flame),
    );
    g.dispose();
  }

  const layers: [Pellet, Layer][] = [[Pellet.Sugar, sugar], [Pellet.Macaron, macarons], [Pellet.Cake, cakes]];
  const cx = center.value.x, cy = center.value.y;
  const set = (p: Uint8Array, first: boolean): void => {
    for (let i = 0; i < p.length; i++) {
      // new sweets appear from the middle outwards
      const born = first ? NEVER : time.value + Math.hypot((i % w) - cx, Math.floor(i / w) - cy) * 0.035;
      for (const [kind, layer] of layers) layer.set(i, w, p[i] === kind, born);
    }
  };
  set(maze.pellets, true);

  return {
    root,
    sync: (p) => set(p, false),
    eat(x, y) {
      const i = Math.round(y) * w + (((Math.round(x) % w) + w) % w);
      for (const [, layer] of layers) if (layer.eat(i, time.value)) return;
    },
    update(_t, dt, beat) {
      time.value += dt;
      // one crest every two beats; without music the wave drifts on by itself
      wave.value = beat.playing ? beat.beat : wave.value + dt * 0.9;
      const gain = beat.playing ? 0.45 + 0.35 * beat.energy + 0.35 * beat.kick : 0.45;
      waveGain.value += (gain - waveGain.value) * Math.min(1, dt * 14);
    },
    dispose: () => disposeTree(root),
  };
}

// ------------------------------------------------------------------------------------------------ treats

export interface TreatModel {
  root: THREE.Group;
  update(t: number, dt: number, left: number): void;
  dispose(): void;
}

const BLINK_FROM = 2.5;

export function createTreat(kind: TreatKind): TreatModel {
  const shape = treatShape(kind);
  const root = new THREE.Group();
  root.name = `treat-${kind}`;
  const tilted = new THREE.Group();
  tilted.rotation.x = shape.tilt;
  const turning = new THREE.Group();
  tilted.add(turning);
  const material = partsMaterial();
  // the geometry is shared by all treats of this kind and never disposed
  const body = new THREE.Mesh(shape.geometry, material);
  body.castShadow = true;
  turning.add(body);
  const ink = new THREE.Mesh(shape.ink, outlineMaterial(SWEET_INK, kind === 'giant_cake' ? 0.016 : 0.014));
  body.add(ink);
  let flames: Flames | null = null;
  if (shape.flames.length) {
    flames = createFlames(shape.flames, shape.flameSize);
    turning.add(flames.mesh);
  }
  const shade = discMaterial('#4a1f48', 0.42, 0);
  const glow = discMaterial('#ffdf94', 0.85, 0.2);
  glow.uniforms.uCore.value = 0.1;
  const pool = new THREE.Mesh(floorQuad(), glow);
  pool.scale.setScalar(shape.disc);
  pool.position.y = 0.012;
  const shadow = new THREE.Mesh(floorQuad(), shade);
  shadow.scale.setScalar(shape.disc * 0.62);
  shadow.position.y = 0.016;
  pool.renderOrder = 1; shadow.renderOrder = 2;
  pool.layers.set(LAYER_NO_MIRROR); shadow.layers.set(LAYER_NO_MIRROR);
  root.add(pool, shadow, tilted);

  let age = 0;
  let blink = 0;
  return {
    root,
    update(t, dt, left) {
      age += dt;
      const grow = popIn(age / 0.45) * clamp01(left / 0.18);
      tilted.scale.setScalar(Math.max(grow, 1e-3));
      const bob = Math.sin(t * 2.6);
      tilted.position.y = shape.lift + 0.035 + 0.03 * bob;
      turning.rotation.y = shape.sway ? 0.62 * Math.sin(t * 0.9) : t * 0.75;
      // blinks faster and faster towards the end
      if (left < BLINK_FROM) blink += dt * lerp(7.5, 3, clamp01(left / BLINK_FROM));
      else blink = 0;
      const off = blink % 1 > 0.55;
      material.toon.flash.value = off ? 0.55 : 0;
      ink.visible = !off;
      if (flames) { flames.time.value = t; flames.mesh.visible = !off; }
      shadow.scale.setScalar(shape.disc * 0.62 * grow * (1 - 0.05 * bob));
      glow.uniforms.uAlpha.value = (off ? 0.35 : 0.8) * (0.92 + 0.08 * Math.sin(t * 4)) * clamp01(grow);
      shade.uniforms.uAlpha.value = 0.42 - 0.05 * bob;
    },
    dispose() {
      material.dispose(); shade.dispose(); glow.dispose();
      if (flames) { flames.mesh.geometry.dispose(); (flames.mesh.material as THREE.Material).dispose(); }
    },
  };
}
