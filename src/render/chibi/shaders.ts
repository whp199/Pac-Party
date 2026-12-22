// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Shaders of the chibi kit. All motion (mouth, hair, arms, feet) happens in the vertex and fragment
 * shaders from two uniforms, so that a frame costs no CPU work and no geometry is ever rewritten.
 * Everything is measured in body radii ("R units") around the centre of the body.
 */
import * as THREE from 'three';
import { toon, type ToonMaterial } from '../toon';

/** Radii of the body in R units: a little wider than tall. */
export const BODY = new THREE.Vector3(1.04, 0.96, 1);
/** Latitudes in degrees covered by the clothing canvas; above it the top row of pixels continues. */
export const CLOTH_EL: readonly [number, number] = [-90, 45];
/** Part of the face plane covered by the face canvas, in stereographic face coordinates. */
export const FACE = { x0: -0.78, x1: 0.78, y0: -0.46, y1: 0.58 } as const;

/** Live values shared by all materials of one chibi. */
export interface ChibiUniforms {
  /** Seconds, run, hug, lean. */
  uPose: { value: THREE.Vector4 };
  uMouth: { value: number };
  uFace: { value: THREE.Texture | null };
}

export interface MouthColors { deep: string; inner: string; tongue: string }

const f = (x: number) => x.toFixed(5);

/** The outline of the mouth on the unit sphere: a small round mouth that grows into a wide, deep smile. */
const MOUTH = /* glsl */`
uniform float uMouth;
const vec3 BODY = vec3(${f(BODY.x)}, ${f(BODY.y)}, ${f(BODY.z)});
// half width in radians, height of the corners, dip of the upper lip, depth of the lower lip
vec4 mouthShape() {
  float o = clamp(uMouth, 0.0, 1.0);
  float drop = 1.0 - pow(1.0 - o, 1.6);
  return vec4(mix(0.13, 1.10, o), mix(-0.17, -0.10, o), mix(0.02, 0.10, o), mix(0.03, 0.53, drop));
}
// How much the cloth below the mouth is pushed together when the jaw drops. It fades out more softly
// than the lip itself, so that nothing tears below the corners of the mouth.
float jawOpen(vec4 s, float az) {
  float a = az / s.x;
  return 1.0 - s.w * pow(max(0.0, 1.0 - a * a), 1.3) / (1.0 + s.y);
}
// signed distance to the lips, negative inside the mouth
float mouthDist(vec3 d) {
  vec4 s = mouthShape();
  float az = atan(d.x, d.z);
  float a = az / s.x;
  float y = d.y - s.y;
  if (abs(a) >= 0.999) return length(vec2(abs(az) - s.x, y));
  float t = 1.0 - a * a;
  float top = (y + s.z * t) / length(vec2(1.0, 2.0 * s.z * a / s.x));
  float bot = (-s.w * pow(t, 0.7) - y) / length(vec2(1.0, 1.4 * s.w * a / (s.x * pow(max(t, 0.06), 0.3))));
  return max(top, bot);
}`;

/**
 * Bones, chosen per vertex by aRoot.w: 0 head and hair, 1 arm, 2 foot, 3 jaw (rides on the cloth below
 * the mouth), 4 ray (breathes in and out). aSway: bend weight, phase, ribbon wave, ink width.
 */
const RIG = /* glsl */`
uniform vec4 uPose;
attribute vec4 aRoot;
attribute vec4 aSway;
vec2 turn(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
void rig(inout vec3 p, inout vec3 n) {
  float t = uPose.x, run = uPose.y, hug = uPose.z, lean = uPose.w;
  float w = aSway.x, ph = aSway.y, bone = aRoot.w;
  float side = aRoot.x < 0.0 ? -1.0 : 1.0;
  vec3 r = p - aRoot.xyz;
  if (bone < 0.5) {
    if (w > 0.0 || aSway.z > 0.0) {
      float back = w * (run * (1.1 + 0.16 * sin(t * 9.0 + ph)) + 0.05 * sin(t * 1.9 + ph));
      float across = w * (0.07 * sin(t * 1.5 + ph * 1.7) + 0.2 * run * sin(t * 7.0 + ph) - 0.8 * lean);
      r.yz = turn(r.yz, back); n.yz = turn(n.yz, back);
      r.xy = turn(r.xy, across); n.xy = turn(n.xy, across);
      p = aRoot.xyz + r;
      float wave = aSway.z * (0.35 + 0.65 * run);
      p.x += wave * sin(t * 7.0 - w * 5.0 + ph);
      p.y += wave * 0.6 * sin(t * 6.0 - w * 4.0 + ph * 1.3);
      // hair slides over the round body instead of sinking into it
      vec3 q = p / BODY;
      float l = length(q);
      if (l < 1.05) p = mix(p, p * (1.05 / l), smoothstep(0.0, 0.25, w));
    }
  } else if (bone < 1.5) {
    float lift = side * (0.06 * sin(t * 2.6 + side) + run * 0.38 * sin(t * 13.0 + side * 1.57) + hug * 0.35);
    r.xy = turn(r.xy, lift); n.xy = turn(n.xy, lift);
    float fwd = hug * side * 1.25;
    r.x += side * abs(r.x) * 0.55 * hug;
    r.xz = turn(r.xz, fwd); n.xz = turn(n.xz, fwd);
    p = aRoot.xyz + r;
  } else if (bone < 2.5) {
    float c = t * 13.0 + (side > 0.0 ? 3.14159 : 0.0);
    float tip = run * 0.55 * cos(c + 0.6);
    r.yz = turn(r.yz, tip); n.yz = turn(n.yz, tip);
    p = aRoot.xyz + r;
    p.z += run * 0.26 * sin(c);
    p.y += run * 0.15 * max(0.0, cos(c));
  } else if (bone < 3.5) {
    vec3 d = normalize(aRoot.xyz / BODY);
    float az = atan(d.x, d.z);
    float y1 = -1.0 + (d.y + 1.0) * jawOpen(mouthShape(), az);
    float a = (asin(clamp(y1, -1.0, 1.0)) - asin(d.y)) * w;
    vec2 h = vec2(sin(az), cos(az));
    vec2 k = turn(vec2(dot(p.xz, h), p.y), a);
    vec2 m = turn(vec2(dot(n.xz, h), n.y), a);
    p.xz += h * (k.x - dot(p.xz, h)); p.y = k.y;
    n.xz += h * (m.x - dot(n.xz, h)); n.y = m.y;
  } else {
    float grow = 1.0 + 0.05 * sin(t * 2.4 + ph) + 0.05 * run * sin(t * 9.0 + ph);
    float nod = w * (0.06 * sin(t * 1.8 + ph) - 0.5 * lean + 0.1 * run * sin(t * 7.0 + ph));
    r *= grow;
    r.xy = turn(r.xy, nod); n.xy = turn(n.xy, nod);
    r.yz = turn(r.yz, w * run * 0.18); n.yz = turn(n.yz, w * run * 0.18);
    p = aRoot.xyz + r;
  }
}`;

const SRGB = /* glsl */`
vec3 toGamma(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(0.41667)) - 0.055, step(0.0031308, c)); }
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }`;

/** Part of the light that does not depend on the scene, so that nobody goes grey in a dark maze. */
const LIFT = 0.4;

function extend(m: ToonMaterial, key: string, patch: (sh: THREE.WebGLProgramParametersWithUniforms) => void): ToonMaterial {
  const base = m.onBeforeCompile;
  const baseKey = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => { base.call(m, sh, r); patch(sh); };
  m.customProgramCacheKey = () => `${baseKey}:${key}`;
  return m;
}

export function bodyMaterial(u: ChibiUniforms, cloth: THREE.Texture, ink: string, rim: string, gloss: number): ToonMaterial {
  const inkColor = { value: new THREE.Color(ink) };
  return extend(toon({ gloss, rim, rimStrength: 0.22 }), 'chibi-body-1', (sh) => {
    Object.assign(sh.uniforms, u, { uCloth: { value: cloth }, uInk: inkColor });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDir;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vDir = position / vec3(${f(BODY.x)}, ${f(BODY.y)}, ${f(BODY.z)});`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vDir;
        uniform sampler2D uCloth; uniform sampler2D uFace; uniform vec3 uInk;
        ${MOUTH}
        ${SRGB}`)
      .replace('void main() {', `void main() {
        vec3 dir = normalize(vDir);
        float lips = mouthDist(dir);
        bool open = uMouth > 0.03;
        if (open && lips < 0.0) discard;`)
      .replace('#include <map_fragment>', `
        float faceInk;
        {
          float az = atan(dir.x, dir.z);
          vec4 ms = mouthShape();
          float am = az / ms.x;
          float upper = ms.y - ms.z * max(0.0, 1.0 - am * am);
          float y = dir.y < upper ? -1.0 + (dir.y + 1.0) / jawOpen(ms, az) : dir.y;
          vec2 uv = vec2(az / 6.2831853 + 0.5, (degrees(asin(clamp(y, -1.0, 1.0))) - ${f(CLOTH_EL[0])}) / ${f(CLOTH_EL[1] - CLOTH_EL[0])});
          vec2 dx = dFdx(uv), dy = dFdy(uv);
          dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);   // no seam at the back
          vec3 cloth = textureGrad(uCloth, uv, dx, dy).rgb;
          // stereographic: a circle painted on the canvas stays a circle on the ball
          vec2 s = 2.0 * dir.xy / (1.0 + max(dir.z, 0.0));
          vec4 face = texture2D(uFace, (s - vec2(${f(FACE.x0)}, ${f(FACE.y0)})) / vec2(${f(FACE.x1 - FACE.x0)}, ${f(FACE.y1 - FACE.y0)}));
          face *= step(0.0, dir.z) * step(${f(FACE.x0)}, s.x) * step(s.x, ${f(FACE.x1)}) * step(${f(FACE.y0)}, s.y) * step(s.y, ${f(FACE.y1)});
          // the painted smile gives way to the real mouth
          face *= 1.0 - smoothstep(0.015, 0.06, uMouth) * step(abs(s.x), 0.17) * step(s.y, -0.07);
          diffuseColor.rgb = toLinear(toGamma(cloth) * (1.0 - face.a) + face.rgb);
          faceInk = face.a;
        }`)
      .replace('#include <aomap_fragment>', `
        {
          float lift = mix(${f(LIFT)}, 0.8, faceInk * faceInk);
          reflectedLight.directDiffuse *= 1.0 - lift;
          reflectedLight.indirectDiffuse *= 1.0 - lift;
          totalEmissiveRadiance += diffuseColor.rgb * lift;
        }`)
      .replace('#include <opaque_fragment>', `
        if (open) {
          // from the direction, not from the distance: that one has a crease below the corners
          vec3 dw = fwidth(dir);
          float px = max(dw.x, max(dw.y, dw.z));
          outgoingLight = mix(uInk, outgoingLight, smoothstep(0.022, 0.022 + px * 1.5, lips));
        }
        #include <opaque_fragment>`);
  });
}

/** Material of everything that is not the body. The kind of surface is a vertex attribute, see model.ts. */
export function partsMaterial(u: ChibiUniforms, shade: string, rim: string): ToonMaterial {
  const shadeColor = { value: new THREE.Color(shade) };
  return extend(toon({ vertexColors: true, gloss: 0.9, rim, rimStrength: 0.15 }), 'chibi-parts-1', (sh) => {
    Object.assign(sh.uniforms, u, { uShade: shadeColor });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aHi; attribute vec4 aSurf;
        varying vec4 vHi; varying vec4 vSurf; varying vec3 vRest;
        ${MOUTH}
        ${RIG}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal; vec3 rigged = position; rig(rigged, objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = rigged; vHi = aHi; vSurf = aSurf; vRest = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vHi; varying vec4 vSurf; varying vec3 vRest;
        uniform vec3 uShade;
        float hash1(float x) { return fract(sin(x * 91.345) * 47453.5453); }
        float noise1(float x) { float i = floor(x), k = fract(x); return mix(hash1(i), hash1(i + 1.0), k * k * (3.0 - 2.0 * k)); }`)
      .replace('* uGloss', '* uGloss * surfGloss')
      // less rim light on dark things, or black hair looks dusty
      .replace('* uRimStrength', '* uRimStrength * (0.25 + 0.75 * max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)))')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float surfGloss = 0.0;
        {
          float kind = floor(vHi.w + 0.5), across = vSurf.x, along = vSurf.y;
          float seed = floor(vSurf.z * 1024.0 + 0.5) / 1024.0;
          vec3 c = diffuseColor.rgb;
          if (kind < 0.5) {
            surfGloss = across;
          } else if (kind < 1.5 || kind > 3.5) {
            // hair: broad soft strands, a few drawn lines, darker edges, a jagged ring of light at the crown
            float close = 1.0 - smoothstep(0.06, 0.25, fwidth(across));
            float strands = (vHi.w - kind) * 2.5, lines = 0.0;
            c *= 1.0 + close * strands * 0.30 * (noise1(across * 3.0 + seed * 31.0) - 0.5);
            if (kind < 1.5) {
              for (int i = 0; i < 2; i++) {
                float k = float(i), at = (k - 0.5) * 0.85 + 0.35 * (hash1(seed + k) - 0.5);
                float from = 0.12 + 0.35 * hash1(seed + 7.0 + k);
                float w = 0.038 * smoothstep(from, from + 0.3, along) * (1.0 - smoothstep(0.75, 0.97, along));
                float e = fwidth(across);
                lines = max(lines, 1.0 - smoothstep(w, w + e, abs(across - at * (1.0 - 0.3 * along))) - step(w, 0.004));
              }
              c = mix(c, c * uShade, smoothstep(0.55, 1.0, abs(across)) * 0.7);
            } else {
              float x = abs(fract(across) - 0.5);
              lines = (1.0 - smoothstep(0.02, 0.02 + fwidth(across), x)) * smoothstep(0.2, 0.4, along);
            }
            c = mix(c, c * uShade, clamp(lines, 0.0, 1.0) * close * strands);
            float h = normalize(vRest).y;
            float saw = abs(fract(across * 1.35 + seed * 3.7) - 0.5) * 2.0;
            float saw2 = abs(fract(across * 2.9 + seed * 5.1) - 0.5) * 2.0;
            float lo = 0.60 + 0.08 * saw + 0.045 * saw2 + 0.05 * hash1(seed);
            float hi = 0.80 - 0.05 * saw + 0.05 * hash1(seed + 3.0);
            float e = fwidth(h) + 0.004;
            float ring = smoothstep(lo - e, lo + e, h) * (1.0 - smoothstep(hi - e, hi + e, h));
            ring *= kind < 1.5 ? 1.0 - smoothstep(0.66, 0.70 + fwidth(across), abs(across)) : 0.5;
            c = mix(c, vHi.rgb, ring * 0.8);
          } else if (kind < 2.5) {
            float x = fract(along * seed);
            float e = fwidth(along * seed);
            c = mix(c, vHi.rgb, smoothstep(0.5 - e, 0.5, x) * (1.0 - smoothstep(1.0 - e, 1.0, x)));
          } else {
            // knitting: two colours in broad stripes, small V stitches
            c = mix(c, vHi.rgb, step(0.58, fract(along * seed)));
            float cu = across * 7.0, cv = along * seed * 6.0 + abs(fract(cu) - 0.5) * 1.1;
            float detail = 1.0 - smoothstep(0.25, 0.6, max(fwidth(cu), fwidth(along * seed * 6.0)));
            float v = abs(fract(cv) - 0.5) * 2.0;
            float gap = abs(fract(cu + 0.5) - 0.5) * 2.0;
            c *= 1.0 - detail * (0.24 * smoothstep(0.62, 1.0, v) + 0.16 * smoothstep(0.75, 1.0, 1.0 - gap));
          }
          diffuseColor.rgb = c;
        }`)
      .replace('#include <aomap_fragment>', `
        {
          float lift = max(${f(LIFT)}, vSurf.w);
          reflectedLight.directDiffuse *= 1.0 - lift;
          reflectedLight.indirectDiffuse *= 1.0 - lift;
          totalEmissiveRadiance += diffuseColor.rgb * (lift + 0.6 * vSurf.w);
        }`);
  });
}

/** Ink hull. Wider in the distance, so that it neither vanishes at game size nor gets clumsy in close-ups. */
export function inkMaterial(u: ChibiUniforms, ink: string, body: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...u, uInk: { value: new THREE.Color(ink) } },
    vertexShader: `
      #include <common>
      #include <fog_pars_vertex>
      ${MOUTH}
      ${body ? '' : RIG}
      varying vec3 vDir;
      void main() {
        vec3 p = position, n = normal;
        float width = 1.0;
        ${body ? '' : 'rig(p, n); width = aSway.w;'}
        vDir = position / BODY;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        width *= clamp(0.0035 + 0.00068 * -mvPosition.z, 0.0045, 0.016);
        mvPosition.xyz += normalize(normalMatrix * n) * width;
        ${body ? '' : '// a touch further away, or the ink flickers where parts sink into the body\n        mvPosition.z -= width * 0.6;'}
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      uniform vec3 uInk;
      varying vec3 vDir;
      ${body ? MOUTH : ''}
      void main() {
        ${body ? 'if (uMouth > 0.03 && mouthDist(normalize(vDir)) < 0.0) discard;' : ''}
        gl_FragColor = vec4(uInk, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** Inside of the mouth: a pocket between the lips that reaches back into the body, with a tongue. */
export function mouthMaterial(u: ChibiUniforms, c: MouthColors, ink: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...u,
      uDeep: { value: new THREE.Color(c.deep) }, uInner: { value: new THREE.Color(c.inner) },
      uTongue: { value: new THREE.Color(c.tongue) }, uInk: { value: new THREE.Color(ink) },
    },
    vertexShader: `
      #include <common>
      #include <fog_pars_vertex>
      ${MOUTH}
      varying vec2 vUv;
      vec3 onBody(float az, float y) { float r = sqrt(max(0.0, 1.0 - y * y)); return vec3(sin(az) * r, y, cos(az) * r); }
      void main() {
        vUv = uv;
        vec4 s = mouthShape();
        // a little larger than the opening: its rim hides behind the lips
        float a = uv.x * 2.0 - 1.0, az = a * (s.x + 0.04);
        float t = max(0.0, 1.0 - a * a);
        float top = s.y - s.z * t + 0.03, bot = s.y - s.w * pow(t, 0.7) - 0.03;
        vec3 lip = onBody(az, mix(top, bot, uv.y));
        vec3 hinge = onBody(az, mix(top, bot, 0.45)) * vec3(0.55, 0.9, 0.12);
        float deep = pow(sin(uv.y * PI), 0.62) * pow(t, 0.45);
        vec3 p = mix(lip, hinge, deep) * 0.982;
        // the tongue is a soft hill on the floor of the mouth
        vec2 q = vec2(a / 0.52, (uv.y - 0.74) / 0.2);
        p.y += 0.17 * uMouth * exp(-dot(q, q) * 1.3);
        vec4 mvPosition = modelViewMatrix * vec4(p * BODY, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      varying vec2 vUv;
      uniform vec3 uDeep, uInner, uTongue, uInk;
      uniform float uMouth;
      void main() {
        float a = vUv.x * 2.0 - 1.0, v = vUv.y;
        vec3 c = mix(uDeep, uInner, max(smoothstep(0.55, 1.0, v) * 0.9, 0.9 - 1.6 * uMouth));
        c = mix(c, uInner, 0.35 * (1.0 - smoothstep(0.0, 0.2, v)));
        vec2 q = vec2(a / 0.60, (v - 0.77) / 0.235);
        float d = length(q), e = fwidth(d);
        vec3 tongue = mix(uTongue * 0.72, uTongue, smoothstep(0.58, 0.72, v));
        tongue = mix(tongue, uTongue * 0.8, (1.0 - smoothstep(0.02, 0.06, abs(a))) * smoothstep(0.62, 0.7, v) * (1.0 - smoothstep(0.82, 0.88, v)));
        tongue = mix(tongue, vec3(1.0), 0.35 * (1.0 - smoothstep(0.10, 0.16, length(vec2(a + 0.22, (v - 0.8) * 1.6)))));
        c = mix(tongue, c, smoothstep(1.0 - e, 1.0 + e, d));
        // the upper lip throws a shadow
        c = mix(uInk, c, 0.45 + 0.55 * smoothstep(0.02, 0.16, v));
        c = mix(c, uDeep * 0.7, 0.85 * smoothstep(0.55, 0.95, abs(a)) * smoothstep(0.2, 0.5, uMouth));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** Shadows follow the pose as well. */
export function depthMaterial(u: ChibiUniforms, body: boolean): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    if (body) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vDir;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDir = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vDir;\n${MOUTH}`)
        .replace('void main() {', 'void main() {\nif (uMouth > 0.03 && mouthDist(normalize(vDir / BODY)) < 0.0) discard;');
    } else {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${MOUTH}\n${RIG}`)
        .replace('#include <begin_vertex>', 'vec3 transformed = position; vec3 unusedN = vec3(0.0, 1.0, 0.0); rig(transformed, unusedN);');
    }
  };
  m.customProgramCacheKey = () => (body ? 'chibi-depth-body-1' : 'chibi-depth-parts-1');
  return m;
}
