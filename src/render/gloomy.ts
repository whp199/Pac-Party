// SPDX-License-Identifier: AGPL-3.0-or-later
/** The four gloomies: jelly gremlins of the machine who had a bad day and need a hug. */
import * as THREE from 'three';
import type { GloomyKind, GloomyStatus } from '../core/types';
import { GLOOMIES } from '../core/roster';
import { LAYER_NO_MIRROR } from './arenaShared';
import { bubbleHearts, dizzyStars, gloomyShape, rainCloud } from './gloomyBody';
import { EMOTES, FACES, LOOKS, SHEET_COLUMNS, SHEET_ROWS, emotes, faceSheet, type Look } from './gloomyFace';
import { ball, clamp01, extend, lerp, partsMaterial, popIn } from './itemsKit';
import { addBlob, removeBlob } from './stage';
import { outlineMaterial, type ToonMaterial } from './toon';

export interface GloomyPose {
  t: number;
  status: GloomyStatus;
  yaw: number;
  moving: boolean;
  /** Shy and about to end: blink. */
  ending: boolean;
  lag: number;
}

export interface GloomyModel {
  root: THREE.Group;
  setPose(p: GloomyPose): void;
  dispose(): void;
}

const INK = '#2a1c3a';
const SHY = new THREE.Color('#aab4ff');
const CALM = new THREE.Color('#ffc08e');
const ROSY = new THREE.Color('#ff9fc4');
const PALE = new THREE.Color('#ffffff');

// ------------------------------------------------------------------------------------------------- jelly

interface JellyUniforms {
  uT: { value: number };
  /** Size of the hem's ripple. */
  uRipple: { value: number };
  /** How far the head hangs back: sideways, forwards. */
  uSway: { value: THREE.Vector2 };
  /** x widens, y stretches. */
  uSquash: { value: THREE.Vector2 };
}

/** The same bend for skin and outline. Rests on the floor whatever happens. */
const JELLY = `
  uniform float uT, uRipple; uniform vec2 uSway, uSquash;
  vec3 jelly(vec3 p) {
    float low = 1.0 - smoothstep(0.03, 0.34, p.y);
    float a = atan(p.x, p.z);
    float w = 0.6 * sin(a * 3.0 + uT * 5.0) + 0.4 * sin(a * 5.0 - uT * 7.3);
    p.xz *= 1.0 + low * w * uRipple;
    p.y += low * smoothstep(0.02, 0.1, p.y) * 0.45 * uRipple * sin(a * 4.0 + uT * 6.0);
    float breath = 0.018 * sin(uT * 2.6);
    p.y *= uSquash.y * (1.0 + breath);
    p.xz *= uSquash.x * (1.0 - 0.6 * breath);
    p.xz += uSway * p.y * p.y;
    return p;
  }`;

interface FaceUniforms {
  uTint: { value: THREE.Color };
  uFace: { value: THREE.Texture };
  uCells: { value: THREE.Vector3 };
  uLookAt: { value: THREE.Vector2 };
  uSpin: { value: number };
  uEyes: { value: THREE.Vector4 };
  uFaceAt: { value: THREE.Vector4 };
}

function jellyMaterial(j: JellyUniforms, f: FaceUniforms): ToonMaterial {
  return extend(partsMaterial({ rimStrength: 0.3 }), 'jelly', (sh) => {
    Object.assign(sh.uniforms, j, f);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        ${JELLY}
        uniform vec4 uFaceAt; varying vec3 vFaceP; varying float vUp;`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = jelly(position);
        {
          // the face is projected on to the skin along a line that points up and forwards
          vec3 dir = vec3(0.0, sin(uFaceAt.w), cos(uFaceAt.w));
          vec3 up = vec3(0.0, dir.z, -dir.y);
          vec3 q = position - vec3(0.0, uFaceAt.x, uFaceAt.y);
          vFaceP = vec3(q.x, dot(q, up), dot(normal, dir)) / vec3(uFaceAt.z, uFaceAt.z, 1.0);
          vUp = position.y;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uTint, uCells; uniform sampler2D uFace; uniform vec2 uLookAt; uniform float uSpin; uniform vec4 uEyes;
        varying vec3 vFaceP; varying float vUp;
        vec4 faceCell(float i, vec2 p) {
          vec2 q = clamp(p * 0.5 + 0.5, 0.01, 0.99);
          vec2 c = vec2(mod(i, ${SHEET_COLUMNS}.0), floor(i / ${SHEET_COLUMNS}.0));
          return texture2D(uFace, vec2((c.x + q.x) / ${SHEET_COLUMNS}.0, 1.0 - (c.y + 1.0 - q.y) / ${SHEET_ROWS}.0)) * step(-0.5, i);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(uTint, vec3(1.0), max(0.0, vFx.z));`)
      .replace('#include <opaque_fragment>', `
        {
          float skin = 1.0 - max(0.0, vFx.z);
          float light = clamp(dot(outgoingLight, vec3(0.33)) / max(0.05, dot(diffuseColor.rgb, vec3(0.33))), 0.0, 1.05);
          vec3 jn = normalize(normal), jv = normalize(vViewPosition);
          float ndv = clamp(dot(jn, jv), 0.0, 1.0);
          // light soaks through jelly and collects low down, on the side away from the lamp
          vec3 rich = diffuseColor.rgb * diffuseColor.rgb;
          outgoingLight = mix(outgoingLight, rich * light * 1.05, skin * 0.34 * smoothstep(0.25, 0.95, ndv) * smoothstep(0.1, 0.7, vUp));
          float soak = smoothstep(0.42, 0.05, vUp) * 0.55 + 0.45 * smoothstep(0.2, 0.95, dot(jn, normalize(vec3(0.55, -0.55, 0.45))));
          outgoingLight += diffuseColor.rgb * soak * 0.34 * skin;
          // wide soft window light next to the crisp one
          float win = dot(jn, normalize(jv + vec3(-0.62, 0.62, 0.1)));
          outgoingLight += vec3(0.13) * smoothstep(0.88, 0.97, win) * skin;
          float spot = dot(jn, normalize(jv + vec3(-0.55, 0.7, 0.2)));
          outgoingLight += vec3(smoothstep(0.981, 0.989, spot)) * step(abs(vFx.z), 0.5) * smoothstep(0.28, 0.42, vUp);

          vec2 p = vFaceP.xy;
          float on = step(abs(vFx.z), 0.5) * smoothstep(0.08, 0.22, vFaceP.z) * step(max(abs(p.x), abs(p.y)), 1.0) * (1.0 - uFlash);
          if (on > 0.0) {
            vec4 back = faceCell(uCells.x, p);
            vec2 e = p.x < 0.0 ? uEyes.xy : uEyes.zw;
            float s = p.x < 0.0 ? uSpin : -uSpin;
            vec2 q = p - e - uLookAt;
            q = vec2(q.x * cos(s) - q.y * sin(s), q.x * sin(s) + q.y * cos(s)) + e;
            vec4 iris = faceCell(uCells.y, q);
            vec4 front = faceCell(uCells.z, p);
            float lit = mix(0.62, 1.0, light);
            outgoingLight = mix(outgoingLight, back.rgb * lit, back.a * on);
            outgoingLight = mix(outgoingLight, iris.rgb * lit, iris.a * back.a * on);
            outgoingLight = mix(outgoingLight, front.rgb * lit, front.a * on);
          }
        }
        #include <opaque_fragment>`);
  });
}

function jellyInk(j: JellyUniforms, width: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { ...j, uColor: { value: new THREE.Color(INK) }, uWidth: { value: width } },
    vertexShader: `${JELLY} uniform float uWidth;
      void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(jelly(position) + normal * uWidth, 1.0); }`,
    fragmentShader: `uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** Flat see-through copy of the body for Laggy's after-images. */
function echoMaterial(j: JellyUniforms, color: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { ...j, uColor: { value: new THREE.Color(color) }, uAlpha: { value: 0 } },
    vertexShader: `${JELLY} varying float vF;
      void main() {
        vec4 mv = modelViewMatrix * vec4(jelly(position), 1.0);
        vF = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying float vF;
      void main() { gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35 * (1.0 - vF)), uAlpha * mix(1.0, 0.6, vF));
        #include <colorspace_fragment>
      }`,
  });
}

// ------------------------------------------------------------------------------ signs above the head, bubble

/** Quad that always faces the camera; `glsl` defines vec4 drawSign(vec2 p), p in -1..1. */
function signMaterial(uniforms: Record<string, THREE.IUniform>, glsl: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uSize: { value: 0.2 }, uTilt: { value: 0 }, ...uniforms },
    vertexShader: `
      varying vec2 vP; uniform float uSize, uTilt;
      void main() {
        vP = position.xy;
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float s = length(modelMatrix[1].xyz) * uSize;
        mv.xy += mat2(cos(uTilt), sin(uTilt), -sin(uTilt), cos(uTilt)) * position.xy * s;
        mv.z += 0.25;                                        // in front of ears and hats
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vP; ${glsl}
      void main() { gl_FragColor = drawSign(vP); if (gl_FragColor.a < 0.01) discard;
        #include <colorspace_fragment>
      }`,
  });
}

const EMOTE = `
  uniform sampler2D uMap; uniform float uCell;
  vec4 drawSign(vec2 p) { return texture2D(uMap, vec2((uCell + p.x * 0.5 + 0.5) / 4.0, p.y * 0.5 + 0.5)); }`;

const LOADING = `
  uniform float uT, uShow;
  vec4 drawSign(vec2 p) {
    float a = atan(p.x, p.y) / 6.28318;
    float n = 8.0, k = floor(a * n + 0.5);
    float an = k / n * 6.28318;
    float age = fract(k / n - floor(uT * 12.0) / n);          // the head of the comet is 1
    float r = mix(0.10, 0.19, age);
    float d = length(p - vec2(sin(an), cos(an)) * 0.68) - r;
    float aa = fwidth(d);
    vec3 col = mix(vec3(0.35, 0.62, 0.78), vec3(1.0), age * age);
    float ink = 1.0 - smoothstep(0.0, aa * 1.5, d - 0.075);
    float dot_ = 1.0 - smoothstep(0.0, aa * 1.5, d);
    return vec4(mix(vec3(0.10, 0.10, 0.28), col, dot_), ink * uShow);
  }`;

let quad: THREE.BufferGeometry | null = null;
const signQuad = (): THREE.BufferGeometry => (quad ??= new THREE.PlaneGeometry(2, 2));
let bubbleGeometry: THREE.BufferGeometry | null = null;

function bubbleMaterial(uT: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uT },
    vertexShader: `
      varying vec3 vN, vV, vO; uniform float uT;
      void main() {
        vec3 p = position * (1.0 + 0.018 * sin(uT * 3.0 + position.y * 9.0) + 0.012 * sin(uT * 4.3 + position.x * 11.0));
        vO = position; vN = normalMatrix * normal;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); vV = -mv.xyz; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vN, vV, vO; uniform float uT;
      void main() {
        vec3 n = normalize(vN), v = normalize(vV);
        float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        float band = f * 5.0 + n.y * 1.6 + uT * 0.5;
        vec3 film = 0.72 + 0.28 * cos(band + vec3(0.0, 2.1, 4.2));
        float a = 0.08 + 0.62 * smoothstep(0.45, 1.0, f);
        float hl = smoothstep(0.975, 0.985, dot(n, normalize(vec3(-0.5, 0.62, 0.62))));
        float hl2 = smoothstep(0.993, 0.996, dot(n, normalize(vec3(-0.18, 0.78, 0.6))));
        float low = smoothstep(0.90, 0.97, dot(n, normalize(vec3(0.62, -0.5, 0.45)))) * 0.45;
        float ink = smoothstep(0.90, 0.97, f);
        vec3 c = mix(film, vec3(0.62, 0.42, 0.78), ink * 0.6);
        float w = clamp(hl + hl2 + low, 0.0, 1.0);
        gl_FragColor = vec4(mix(c, vec3(1.0), w), max(a, w * 0.92));
        #include <colorspace_fragment>
      }`,
  });
}

/** Puffs that whistle out of Oomi's ears; they move on their own. */
function steamMesh(uT: { value: number }, gain: { value: number }): THREE.Mesh {
  const src = ball(1, 14, 10), g = new THREE.InstancedBufferGeometry();
  g.setIndex(src.getIndex());
  g.setAttribute('position', src.getAttribute('position'));
  g.setAttribute('normal', src.getAttribute('normal'));
  g.setAttribute('aPuff', new THREE.InstancedBufferAttribute(new Float32Array([-1, 0, -1, 0.33, -1, 0.66, 1, 0.16, 1, 0.5, 1, 0.83]), 2));
  g.instanceCount = 6;
  const m = new THREE.ShaderMaterial({
    uniforms: { uT, uGain: gain },
    vertexShader: `
      attribute vec2 aPuff; uniform float uT, uGain; varying vec3 vN, vV;
      void main() {
        float k = fract(uT * 1.1 + aPuff.y);
        float s = 0.075 * uGain * smoothstep(0.0, 0.25, k) * (1.0 - smoothstep(0.55, 1.0, k));
        vec3 c = vec3(aPuff.x * (0.36 + 0.26 * k), 0.72 + 0.34 * k * (1.6 - k), -0.04 - 0.03 * k);
        vec4 mv = modelViewMatrix * vec4(position * s + c, 1.0);
        vN = normalMatrix * normal; vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vN, vV;
      void main() {
        vec3 n = normalize(vN);
        float f = dot(n, normalize(vV));
        vec3 c = mix(vec3(0.72, 0.66, 0.86), vec3(1.0, 0.98, 1.0), smoothstep(-0.1, 0.45, n.y * 0.8 - n.x * 0.3));
        gl_FragColor = vec4(mix(vec3(0.17, 0.10, 0.23), c, smoothstep(0.34, 0.46, f)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

/** Five drops falling out of the cloud. */
function rainMesh(uT: { value: number }): THREE.Mesh {
  const src = ball(1, 7, 6), g = new THREE.InstancedBufferGeometry();
  g.setIndex(src.getIndex());
  g.setAttribute('position', src.getAttribute('position'));
  g.setAttribute('aDrop', new THREE.InstancedBufferAttribute(new Float32Array([-0.15, 0, -0.07, 0.4, 0.02, 0.75, 0.1, 0.2, 0.18, 0.6]), 2));
  g.instanceCount = 5;
  const m = new THREE.ShaderMaterial({
    uniforms: { uT },
    vertexShader: `
      attribute vec2 aDrop; uniform float uT; varying float vH;
      void main() {
        float k = fract(uT * 1.5 + aDrop.y);
        float s = smoothstep(0.0, 0.15, k) * (1.0 - smoothstep(0.8, 1.0, k));
        vec3 p = position * vec3(0.013, 0.036, 0.013) * s + vec3(aDrop.x, -0.07 - 0.32 * k * k, 0.03);
        vH = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `varying float vH;
      void main() { gl_FragColor = vec4(mix(vec3(0.35, 0.62, 1.0), vec3(0.16, 0.34, 0.86), vH * 0.5 + 0.5), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

/** Shared by everybody, never disposed: made of the parts material with its own ink. */
let trinket: ToonMaterial | null = null;
function trinketMesh(g: { body: THREE.BufferGeometry; ink: THREE.BufferGeometry }, width = 0.012): THREE.Mesh {
  trinket ??= partsMaterial();
  const m = new THREE.Mesh(g.body, trinket);
  m.add(new THREE.Mesh(g.ink, outlineMaterial(INK, width)));
  return m;
}

// ---------------------------------------------------------------------------------------------- creature

const damp = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-rate * dt));
/** Walking sideways it turns a little less than asked, so that both eyes stay in the picture. */
const facing = (yaw: number): number => {
  const y = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  return y - 0.28 * Math.sin(y);
};
const lookFor = (s: GloomyStatus): Look => {
  switch (s) {
    case 'shy': return LOOKS.shy;
    case 'stunned': return LOOKS.stunned;
    case 'calm': return LOOKS.calm;
    case 'happy': return LOOKS.happy;
    case 'nook': return LOOKS.doze;
    default: return LOOKS.gloomy;
  }
};
const ECHOES = 3;
const TRACK = 24;

export function createGloomy(kind: GloomyKind): GloomyModel {
  const shape = gloomyShape(kind);
  const spec = FACES[kind];
  const own = new THREE.Color(GLOOMIES[kind].color);
  const uT = { value: 0 };
  const jelly: JellyUniforms = { uT, uRipple: { value: 0.05 }, uSway: { value: new THREE.Vector2() }, uSquash: { value: new THREE.Vector2(1, 1) } };
  const face: FaceUniforms = {
    uTint: { value: own.clone() }, uFace: { value: faceSheet(kind) }, uCells: { value: new THREE.Vector3(0, 1, 2) },
    uLookAt: { value: new THREE.Vector2() }, uSpin: { value: 0 },
    uEyes: { value: new THREE.Vector4(spec.eyes[0].x, -spec.eyes[0].y, spec.eyes[1].x, -spec.eyes[1].y) },
    uFaceAt: { value: new THREE.Vector4(shape.face.y, shape.face.z, shape.face.size, shape.face.tilt) },
  };

  const root = new THREE.Group();
  root.name = `gloomy-${kind}`;
  const float = new THREE.Group();                            // everything that hops, floats and trembles
  const turn = new THREE.Group();
  float.add(turn);
  root.add(float);
  const skin = jellyMaterial(jelly, face), ink = jellyInk(jelly, 0.014);
  const body = new THREE.Mesh(shape.body, skin);
  body.castShadow = true;
  turn.add(body, new THREE.Mesh(shape.ink, ink));

  const owned: { dispose(): void }[] = [skin, ink];
  const sign = (uniforms: Record<string, THREE.IUniform>, glsl: string): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> => {
    const m = signMaterial(uniforms, glsl), mesh = new THREE.Mesh(signQuad(), m);
    mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 12;
    mesh.layers.set(LAYER_NO_MIRROR);
    owned.push(m);
    return mesh;
  };

  const emote = sign({ uMap: { value: emotes() }, uCell: { value: 0 } }, EMOTE);
  emote.position.y = shape.top + 0.1;
  const stars = trinketMesh(dizzyStars());
  stars.position.y = shape.top - 0.1;
  const cloud = trinketMesh(rainCloud());
  const rain = rainMesh(uT);
  owned.push(rain.geometry, rain.material as THREE.Material);
  cloud.add(rain);
  bubbleGeometry ??= ball(1, 36, 24);
  const film = bubbleMaterial(uT);
  owned.push(film);
  const bubble = new THREE.Mesh(bubbleGeometry, film);
  bubble.position.y = 0.44; bubble.renderOrder = 11;
  const hearts = trinketMesh(bubbleHearts(), 0.01);
  float.add(emote, stars, cloud, bubble, hearts);
  stars.visible = cloud.visible = bubble.visible = hearts.visible = false;

  const steamGain = { value: 1 };
  let steam: THREE.Mesh | null = null;
  if (kind === 'oomi') {
    steam = steamMesh(uT, steamGain);
    owned.push(steam.geometry, steam.material as THREE.Material);
    turn.add(steam);
  }

  // Laggy only: the loading ring, and where it was a moment ago
  let ring: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  const echoes: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  const track = new Float32Array(TRACK * 4);                  // time, x, z, yaw
  let trackAt = 0, trackLength = 0, catchUp = 0;
  if (kind === 'laggy') {
    ring = sign({ uT, uShow: { value: 0 } }, LOADING);
    ring.position.y = shape.top + 0.06;
    float.add(ring);
    for (let i = 0; i < ECHOES; i++) {
      const m = echoMaterial(jelly, '#4fd8f0'), e = new THREE.Mesh(shape.body, m);
      e.visible = false; e.renderOrder = 8 - i;
      e.layers.set(LAYER_NO_MIRROR);
      echoes.push(e); owned.push(m); root.add(e);
    }
  }

  addBlob(root, 0.4);

  let last = NaN, move = 0, yawBefore = 0, turnRate = 0, wobble = 0, wobbleV = 0;
  let status: GloomyStatus | null = null, since = 0, happy = 0, cloudy = 0, blinkIn = 1 + own.g * 3;
  const tint = new THREE.Color().copy(own), want = new THREE.Color();

  const placeEchoes = (p: GloomyPose, dt: number): void => {
    if (dt <= 0) return;                                      // paused: leave them where they are
    if (p.lag > 0.5) catchUp = 1.6;
    else catchUp = Math.max(0, catchUp - dt);
    const e = root.matrixWorld.elements, x = e[12]!, z = e[14]!;
    trackAt = (trackAt + 1) % TRACK; trackLength = Math.min(TRACK, trackLength + 1);
    track.set([p.t, x, z, p.yaw], trackAt * 4);
    const on = p.moving && p.lag < 0.4 && catchUp > 0 && (p.status === 'chase' || p.status === 'scatter');
    echoes.forEach((echo, i) => {
      echo.visible = false;
      if (!on) return;
      const then = p.t - 0.075 * (i + 1);
      for (let k = 1; k < trackLength; k++) {
        const s = ((trackAt - k + TRACK) % TRACK) * 4;
        if (track[s]! > then) continue;
        const dx = track[s + 1]! - x, dz = track[s + 2]! - z, d = Math.hypot(dx, dz);
        // nothing to show when it hardly moved, nor right after a tunnel
        if (d > 0.04 && d < 2) {
          echo.visible = true;
          echo.position.set(dx, 0, dz);
          echo.rotation.y = facing(track[s + 3]!);
          echo.scale.setScalar(1 - 0.04 * (i + 1));
          echo.material.uniforms.uAlpha!.value = [0.62, 0.42, 0.24][i]! * Math.min(1, catchUp * 3);
        }
        break;
      }
    });
  };

  const mood = (s: GloomyStatus): void => {
    wobbleV += status === null ? 0 : 5;
    if (status === null) tint.copy(tintFor(s));
    status = s;
    since = 0;
    const l = lookFor(s);
    face.uCells.value.set(l.back, l.iris, l.front);
  };
  const tintFor = (s: GloomyStatus): THREE.Color => {
    want.copy(own);
    if (s === 'shy') return want.copy(SHY);
    if (s === 'calm') return want.lerp(CALM, 0.93);
    if (s === 'happy') return want.lerp(ROSY, 0.78);
    if (s === 'stunned') return want.lerp(PALE, 0.22);
    return want;
  };

  return {
    root,
    setPose(p) {
      const dt = Number.isFinite(last) ? Math.min(0.1, Math.max(0, p.t - last)) : 0;
      last = p.t;
      if (p.status !== status) mood(p.status);
      since += dt;
      const s = p.status, t = p.t;
      const gloomy = s === 'chase' || s === 'scatter' || s === 'leave';
      uT.value = t;

      // colour: eases over, except for the blinking at the end of a cake
      const blinkOn = s === 'shy' && p.ending && (t * 5.2) % 1 < 0.5;
      tint.lerp(tintFor(s), dt > 0 ? 1 - Math.exp(-10 * dt) : 0);
      face.uTint.value.copy(tint);
      if (blinkOn) face.uTint.value.copy(own).lerp(PALE, 0.25);

      // motion
      move = damp(move, p.moving ? 1 : 0, 10, dt);
      if (dt > 0) {
        const d = Math.atan2(Math.sin(p.yaw - yawBefore), Math.cos(p.yaw - yawBefore)) / dt;
        turnRate = damp(turnRate, THREE.MathUtils.clamp(d, -12, 12), 12, dt);
        wobbleV += (-wobble * 230 - wobbleV * 9) * dt;
        wobble = THREE.MathUtils.clamp(wobble + wobbleV * dt, -0.3, 0.3);
      }
      yawBefore = p.yaw;
      happy = damp(happy, s === 'happy' ? 1 : 0, 9, dt);          // a happy one floats home looking at us
      turn.rotation.y = facing(p.yaw) * (1 - 0.75 * happy);
      const step = Math.sin(t * 9 + own.r * 5);
      const hop = gloomy || s === 'shy' || s === 'calm' ? move * 0.035 * Math.abs(step) : 0;
      const sleepy = s === 'nook' ? 0.05 * (0.5 + 0.5 * Math.sin(t * 2.2 + own.b * 6)) : 0;
      const tremble = s === 'shy' ? 0.011 * Math.sin(t * 61) : 0;
      float.position.set(tremble, hop + sleepy + happy * (0.2 + 0.05 * Math.sin(t * 2.4)), tremble * 0.6);
      float.rotation.z = s === 'stunned' ? 0.13 * Math.sin(t * 3.1) : happy * 0.1 * Math.sin(t * 1.9);
      float.rotation.x = s === 'stunned' ? 0.1 * Math.cos(t * 3.1) : 0;
      const size = 1 - 0.12 * happy;
      turn.scale.setScalar(size);
      const stretch = move * 0.03 * step + wobble + (s === 'stunned' ? -0.05 : 0);
      jelly.uSquash.value.set(1 - stretch * 0.6, 1 + stretch);
      jelly.uRipple.value = 0.034 + 0.03 * move + (s === 'shy' ? 0.02 : 0);
      jelly.uSway.value.set(THREE.MathUtils.clamp(-turnRate * 0.03, -0.24, 0.24) + 0.03 * Math.sin(t * 1.7), -0.1 * move - 0.04 + 0.03 * step * move);

      // eyes: where it is going, or drifting about; now and then a blink
      if (gloomy) {
        blinkIn -= dt;
        if (blinkIn < -0.13) blinkIn = 1.8 + 2.6 * (0.5 + 0.5 * Math.sin(t * 12.9 + own.g * 40));
        // without whites and irises the lids seem to close all the way
        const open = blinkIn >= 0;
        face.uCells.value.set(open ? LOOKS.gloomy.back : -1, open ? LOOKS.gloomy.iris : -1, LOOKS.gloomy.front);
      }
      const ahead = Math.sin(p.yaw), look = face.uLookAt.value;
      if (s === 'stunned') look.set(0, 0);
      else {
        const far = s === 'shy' ? 0.5 : 1;
        look.set(damp(look.x, (0.1 * ahead + 0.022 * Math.sin(t * 0.9 + own.r * 9)) * far, 9, dt), damp(look.y, (s === 'shy' ? 0.02 : -0.035) * (0.4 + move), 6, dt));
      }
      face.uSpin.value = s === 'stunned' ? t * 7 : spec.swirl && gloomy ? t * 2.6 : 0;

      // signs above the head
      const pop = popIn(since / 0.28);
      const showEmote = s === 'shy' || s === 'nook';
      emote.visible = showEmote;
      if (s === 'shy') {
        const beat = (t * 0.55 + own.g) % 2 < 1 && since > 0.9;
        emote.material.uniforms.uCell!.value = beat ? EMOTES.heart : EMOTES.surprise;
        emote.material.uniforms.uTilt!.value = 0.12 * Math.sin(t * 5);
        emote.material.uniforms.uSize!.value = (beat ? 0.135 : 0.17) * pop * (1 + 0.08 * Math.sin(t * 9));
        emote.position.set(0.0, shape.top + 0.08 + 0.02 * Math.sin(t * 6), 0);
      } else if (s === 'nook') {
        const k = (t * 0.5 + own.r) % 1;
        emote.material.uniforms.uCell!.value = EMOTES.sleep;
        emote.material.uniforms.uTilt!.value = -0.2 + 0.25 * Math.sin(t * 2);
        emote.material.uniforms.uSize!.value = 0.17 * Math.sin(Math.PI * k) ** 0.6;
        emote.position.set(0.2 + 0.16 * k, shape.top - 0.12 + 0.3 * k, 0);
      }
      stars.visible = s === 'stunned';
      if (stars.visible) { stars.rotation.set(0.16 * Math.sin(t * 2.7), t * 3.6, 0.12); stars.scale.setScalar(pop); }
      bubble.visible = hearts.visible = happy > 0.03;
      if (bubble.visible) {
        bubble.scale.setScalar(0.57 * popIn(clamp01(happy)));
        hearts.rotation.y = 0.35 * Math.sin(t * 1.3); hearts.scale.setScalar(happy * (1 + 0.05 * Math.sin(t * 7))); hearts.position.y = 0.05 * Math.sin(t * 2.1);
      }
      cloudy = damp(cloudy, s === 'scatter' ? 1 : 0, 9, dt);
      cloud.visible = cloudy > 0.03;
      if (cloud.visible) {
        cloud.scale.setScalar(cloudy * (1 + 0.03 * Math.sin(t * 4)));
        cloud.position.set(-0.05 + 0.03 * Math.sin(t * 1.3), shape.top + 0.17 + 0.02 * Math.sin(t * 2.1), -0.02);
      }
      if (steam) {
        steamGain.value = damp(steamGain.value, s === 'chase' ? 1 : s === 'scatter' || s === 'leave' ? 0.6 : 0, 8, dt);
        steam.visible = steamGain.value > 0.02;
      }
      if (ring) {
        const show = gloomy ? p.lag : 0;
        ring.visible = show > 0.02;
        ring.material.uniforms.uShow!.value = clamp01(show * 1.6);
        ring.material.uniforms.uSize!.value = 0.2 * lerp(0.4, 1, popIn(show));
        placeEchoes(p, dt);
      }
    },
    dispose() { removeBlob(root); for (const o of owned) o.dispose(); },
  };
}
