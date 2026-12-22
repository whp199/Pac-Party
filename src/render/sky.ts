// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Everything around the maze: the sky for the low cameras, and what lies below the horizon for the
 * steep ones (a sea of clouds, a city at night, a lily pond), plus whatever drifts through the air.
 */
import * as THREE from 'three';
import type { Theme } from '../core/themes';
import type { Quality, ThemeId } from '../core/types';
import type { Arena } from './arena';
import { lanternPaper, macaron, merge, part, release } from './arenaKit';
import { clock, createGlows, LAYER_NO_MIRROR, NOISE_GLSL, patch, type GlowSpot } from './arenaShared';
import { rng, toon } from './toon';

type Uniforms = Record<string, THREE.IUniform>;
const color = (c: THREE.ColorRepresentation) => ({ value: new THREE.Color(c) });
/** Mazes are 19 by about 19 cells; the scenery is laid out around their middle. */
const MIDDLE = { x: 9, z: 9.5 };

// --------------------------------------------------------------------------------------------- dome

/** Each theme paints `vec3 sky(vec3 d)` for a view direction. North is -z. */
const SKIES: Record<ThemeId, string> = {
  pastel_bakery: /* glsl */`
    vec3 sky(vec3 d) {
      float h = clamp(d.y, 0., 1.);
      vec3 c = mix(uHorizon, uMid, smoothstep(.0, .22, h));
      c = mix(c, uTop, smoothstep(.16, .75, h));
      // cloud bands laid out on a flat ceiling, so that they flatten towards the horizon
      vec2 p = d.xz / (h + .16);
      float slow = uTime * .006;
      float a = fbm(p * vec2(.55, 1.5) + vec2(slow, 3.)), b = fbm(p * vec2(1.1, 2.7) + vec2(-slow * 1.6, 11.));
      float bank = smoothstep(.50, .60, a) , wisp = smoothstep(.56, .70, b);
      float under = smoothstep(.50, .74, fbm(p * vec2(.55, 1.5) + vec2(slow, 3.12)));
      vec3 lit = mix(vec3(1., .80, .80), vec3(1., .93, .90), smoothstep(.0, .3, h));
      float fade = smoothstep(.005, .10, h) * (1. - smoothstep(.55, .95, h) * .6);
      c = mix(c, mix(lit, uMid * 1.08, under * .75), bank * fade * .82);
      c = mix(c, vec3(1., .88, .93), wisp * fade * .38);
      // two banks of heaped clouds along the horizon, lit from above
      float az = atan(d.x, -d.z);
      for (int i = 0; i < 2; i++) {
        float k = float(i), x = az * (i == 0 ? 7. : 5.) + k * 2.7 + uTime * .002 * (1. + k);
        float swell = .5 + .5 * sin(az * 3. + k * 2.1) * sin(az * 2. + 1. + k);
        float heap = abs(sin(x)) * .6 + abs(sin(x * 2.3 + 1.1)) * .28 + abs(sin(x * 5.1 + .4)) * .12;
        float base = i == 0 ? -.045 : -.075, top = base + (i == 0 ? .115 : .075) * (.35 + .65 * swell) * (.45 + .75 * heap), w = fwidth(d.y);
        vec3 body = mix(uMid * vec3(1., .92, 1.05), i == 0 ? vec3(.98, .74, .86) : vec3(1., .82, .88), smoothstep(base, top, d.y));
        body = mix(body, vec3(1., .94, .92), smoothstep(.028, .004, top - d.y) * .8);
        c = mix(c, body, smoothstep(top + w, top - w, d.y) * .85);
      }
      // first stars above the clouds
      c += stars(d, 60., .985) * smoothstep(.22, .55, h) * (1. - bank) * 1.1;
      return mix(uFog, c, smoothstep(-.048, .005, d.y));
    }`,
  neon_arcade: /* glsl */`
    float tower(float az, float bins, float seed, out float id, out float f) {
      float x = az * bins; id = floor(x) + seed; f = fract(x);
      // neighbouring bins often share a height: wide and slim towers
      float k = hash11(floor(id * .5)) < .5 ? floor(id * .5) * 2. : id;
      float r = hash11(k * 1.7 + seed);
      return .02 + .15 * r * r * (.5 + .5 * hash11(k + 9.)) + .02 * step(.8, r) * step(.4, f) * step(f, .6);
    }
    vec3 sky(vec3 d) {
      float h = clamp(d.y, 0., 1.), az = atan(d.x, -d.z) / 6.28318 + .5;
      vec3 c = mix(uHorizon, uMid, smoothstep(.0, .26, h));
      c = mix(c, uTop, smoothstep(.2, .8, h));
      c += stars(d, 70., .975) * smoothstep(.08, .3, h);
      // the striped sun of every arcade, in the north
      vec3 s = normalize(vec3(-.12, .115, -1.)); vec2 q = vec2(dot(d, normalize(cross(vec3(0., 1., 0.), s))), dot(d, normalize(cross(s, cross(vec3(0., 1., 0.), s)))));
      float r = length(q) / .135, w = fwidth(r);      // outside of the "if": there it has no neighbours at the edge
      if (dot(d, s) > 0.) {
        float bars = smoothstep(-.06, .06, sin(q.y * 210. - .6) + .5 + q.y * 9.);
        vec3 sun = mix(vec3(.86, .10, .50), vec3(1., .60, .20), smoothstep(-.10, .12, q.y));
        c = mix(c, sun, smoothstep(1. + w, 1. - w, r) * mix(1., bars, step(q.y, .05)));
        c += vec3(.75, .12, .55) * exp(-max(r - 1., 0.) * 2.) * .22;
      }
      for (int layer = 0; layer < 2; layer++) {
        float id, f, bins = layer == 0 ? 150. : 88., k = layer == 0 ? 1.15 : .8;
        float top = tower(az, bins, layer == 0 ? 0. : 500., id, f) * k, w = fwidth(d.y);
        float in_ = smoothstep(top + w, top - w, d.y);
        vec3 b = mix(uHorizon * .55, layer == 0 ? vec3(.07, .035, .19) : vec3(.022, .016, .08), smoothstep(-.09, .05, d.y));
        vec2 g = vec2(f * (layer == 0 ? 5. : 7.), d.y * (layer == 0 ? 190. : 120.)); vec2 gi = floor(g), gf = abs(fract(g) - .5);
        float on = step(.62, hash21(gi + id * 3.1)) * step(max(gf.x, gf.y), .3) * step(d.y, top - .006);
        b += mix(vec3(1., .72, .38), hash11(id) < .5 ? uRimA : uRimB, step(.6, hash11(id + 4.))) * on * (layer == 0 ? .18 : .4) * smoothstep(-.08, .02, d.y);
        b += (hash11(id + 2.) < .5 ? uRimA : uRimB) * smoothstep(.0045, .001, abs(top - .0025 - d.y)) * (layer == 0 ? .35 : .8);
        c = mix(c, b, in_);
      }
      return mix(uFog, c, smoothstep(-.10, -.035, d.y));
    }`,
  tea_garden: /* glsl */`
    float ridge(float az, float k) {
      return .020 * sin(az * 3. + k) + .012 * sin(az * 7. + k * 2.3) + .005 * sin(az * 19. + k * 5.) + .003 * abs(sin(az * 61. + k));
    }
    vec3 sky(vec3 d) {
      float h = clamp(d.y, 0., 1.), az = atan(d.x, -d.z);
      vec3 c = mix(uHorizon, uMid, smoothstep(.0, .3, h));
      c = mix(c, uTop, smoothstep(.22, .85, h));
      c += stars(d, 64., .972) * smoothstep(.06, .3, h) * 1.2;
      // the moon, in the north-east, large and close
      vec3 s = normalize(vec3(.32, .145, -1.)), sx = normalize(cross(vec3(0., 1., 0.), s)), sy = cross(s, sx);
      vec2 q = vec2(dot(d, sx), dot(d, sy)) / .085;
      float r = length(q), w = fwidth(r);             // outside of the "if": there it has no neighbours at the edge
      if (dot(d, s) > 0.) {
        float maria = smoothstep(.45, .62, fbm(q * 1.7 + 3.4)), pits = 0.;
        for (int i = 0; i < 7; i++) {
          vec2 o = (hash22(vec2(float(i), 3.)) - .5) * 1.5; float cr = .06 + .13 * hash11(float(i) + .5), e = length(q - o) / cr;
          pits += smoothstep(1.15, .95, e) * (.35 + .65 * smoothstep(.5, 1., e)) * .5 * dot(normalize(q - o + 1e-3), vec2(.6, -.7));
        }
        vec3 m = mix(vec3(1., .965, .85), vec3(.80, .83, .88), maria * .75) + pits * .12;
        m *= .94 + .12 * sqrt(max(0., 1. - r * r));
        c = mix(c, m * 1.08, smoothstep(1. + w, 1. - w, r));
        c += vec3(.55, .72, 1.) * (exp(-max(r - 1., 0.) * 1.5) * .34 + exp(-max(r - 1., 0.) * .35) * .10) * step(1., r + .02);
      }
      // thin veils of cloud, then ridges in the mist, each one closer and darker
      vec2 p = d.xz / (h + .2);
      c += vec3(.35, .45, .65) * smoothstep(.52, .8, fbm(p * vec2(.5, 1.9) + uTime * .005)) * smoothstep(.02, .2, h) * .22;
      for (int i = 0; i < 3; i++) {
        float k = float(i), top = .068 - .022 * k + ridge(az, 1.7 + k * 2.1), w = fwidth(d.y);
        vec3 far = mix(uHorizon, vec3(.035, .085, .13), .25 + .27 * k);
        far = mix(uHorizon * .9, far, smoothstep(-.01, top, d.y));
        c = mix(c, far, smoothstep(top + w, top - w, d.y));
      }
      return mix(uFog, c, smoothstep(-.02, .055, d.y));
    }`,
};

function createDome(theme: Theme): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const m = new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: {
      uTop: color(theme.sky.top), uMid: color(theme.sky.mid), uHorizon: color(theme.sky.horizon), uFog: color(theme.fog),
      uRimA: color(theme.rimA), uRimB: color(theme.rimB), uTime: clock.time,
    },
    // drawn at the far plane; the ray through every pixel comes from the camera itself
    vertexShader: `varying vec3 vRay;
      void main() {
        vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1., 1.);
        vRay = transpose(mat3(viewMatrix)) * (v.xyz / v.w);
        gl_Position = vec4(position.xy, 1., 1.);
      }`,
    fragmentShader: `
      varying vec3 vRay; uniform vec3 uTop, uMid, uHorizon, uFog, uRimA, uRimB; uniform float uTime;
      ${NOISE_GLSL}
      vec3 stars(vec3 d, float scale, float rare) {
        vec3 a = abs(d); vec2 p = a.y > max(a.x, a.z) ? d.xz / a.y : a.x > a.z ? d.yz / a.x + 7. : d.xy / a.z + 13.;
        p *= scale * .5; vec2 i = floor(p), f = fract(p) - .5; float r = hash21(i);
        if (r < rare - .02) return vec3(0.);
        vec2 o = (hash22(i + 5.) - .5) * .6; float s = length(f - o), w = fwidth(p.x);
        float size = mix(.05, .13, fract(r * 91.)), twinkle = .65 + .35 * sin(uTime * (1. + 3. * fract(r * 37.)) + r * 60.);
        vec2 q = abs(f - o); float cross_ = smoothstep(.05, .0, min(q.x, q.y)) * smoothstep(size * 3.2, .0, max(q.x, q.y)) * step(.75, fract(r * 13.));
        return mix(vec3(1.), mix(vec3(1., .86, .7), vec3(.76, .92, 1.), fract(r * 7.)), .6) * (smoothstep(size + w, size * .4, s) + cross_ * .7) * twinkle * step(.5, fract(r * 3.7) + .25);
      }
      ${SKIES[theme.id]}
      void main() {
        gl_FragColor = vec4(sky(normalize(vRay)), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 100;                      // last of the opaque things: only the pixels nobody covered
  mesh.layers.set(LAYER_NO_MIRROR);
  return mesh;
}

// ------------------------------------------------------------------------------------------- ground

/** A big disc below the maze whose colour is painted by `vec3 ground(vec2 p, float dist)`; joins the fog, by the share `haze`. */
function createGround(y: number, uniforms: Uniforms, paint: string, radius = 170, haze = 1): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: clock.time, uKick: clock.kick, ...uniforms },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        vFogDepth *= ${haze.toFixed(2)};
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      varying vec3 vW; uniform float uTime, uKick;
      ${NOISE_GLSL}
      ${paint}
      void main() {
        gl_FragColor = vec4(ground(vW.xz, length(vW - cameraPosition)), 1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 48).rotateX(-Math.PI / 2), m);
  mesh.position.set(MIDDLE.x, y, MIDDLE.z);
  mesh.layers.set(LAYER_NO_MIRROR);
  mesh.renderOrder = 50;
  return mesh;
}

/** Random places in a wide ring around the maze, denser close to it. */
function around(random: () => number, inner: number, outer: number): { x: number; z: number } {
  for (;;) {
    const a = random() * Math.PI * 2, r = 3 + (outer - 3) * Math.pow(random(), 0.72);
    const x = Math.cos(a) * r * 1.25, z = Math.sin(a) * r;
    if (Math.max(Math.abs(x), Math.abs(z)) > inner) return { x: MIDDLE.x + x, z: MIDDLE.z + z };
  }
}

function clouds(theme: Theme, quality: Quality, random: () => number, root: THREE.Group): void {
  root.add(createGround(-2.6, { uA: color('#f6b8d8'), uB: color('#c9a2ea'), uC: color('#ffe6ee') }, `
    uniform vec3 uA, uB, uC;
    vec3 ground(vec2 p, float dist) {
      float a = fbm(p * .13 + uTime * .008), b = fbm(p * .31 - uTime * .011);
      vec3 c = mix(uB, uA, smoothstep(.3, .6, a));
      return mix(c, uC, smoothstep(.48, .62, a * .55 + b * .5) * .8);
    }`, 78));
  const puffs: { x: number; y: number; z: number; r: number }[] = [];
  const clusters = quality === 'low' ? 60 : 105;
  for (let i = 0; i < clusters; i++) {
    // a heap: one big puff, smaller ones leaning on it, the smallest at the rim
    const at = around(random, 8, 46), size = 1 + random() * 1.1, n = 6 + ((random() * 5) | 0), long = 1 + random() * 0.8;
    const top = -0.55 - random() * 0.7;
    for (let k = 0; k < n; k++) {
      const u = k / n, r = size * (1 - 0.62 * u) * (0.9 + random() * 0.2), a = k * 2.4 + i, far = size * 1.25 * Math.sqrt(u);
      // the plate hangs over the nearest clouds: they must stay below it
      puffs.push({ x: at.x + Math.cos(a) * far * long, y: top - r * 0.74 - u * size * 0.45, z: at.z + Math.sin(a) * far * 0.8, r });
    }
  }
  const g = new THREE.SphereGeometry(1, quality === 'high' ? 14 : 11, quality === 'high' ? 6 : 5, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const m = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: clock.time, uLit: color('#fff4f2'), uSoft: color('#ffd2e2'), uShade: color('#d3aceb') },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vN, vE; varying float vH; uniform float uTime;
      void main() {
        vec4 w = instanceMatrix * vec4(position, 1.);
        vec3 at = instanceMatrix[3].xyz;
        w.x += sin(uTime * .11 + at.z * .4) * .35; w.y += sin(uTime * .35 + at.x * .7) * .06;
        vN = normalize(mat3(instanceMatrix) * (normal / vec3(1., .55, 1.))); vH = position.y;
        vec4 mvPosition = viewMatrix * w; vE = cameraPosition - w.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      varying vec3 vN, vE; varying float vH; uniform vec3 uLit, uSoft, uShade;
      void main() {
        vec3 n = normalize(vN); float l = dot(n, normalize(vec3(-.42, 1., .5)));
        vec3 c = mix(uShade, uSoft, smoothstep(.30, .52, l));
        c = mix(c, uLit, smoothstep(.70, .84, l));
        c = mix(c, uShade, smoothstep(.45, -.1, vH) * .55);
        c += vec3(1., .85, .9) * pow(1. - clamp(dot(n, normalize(vE)), 0., 1.), 3.) * .12;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(g, m, puffs.length), mat = new THREE.Matrix4();
  puffs.forEach((p, i) => mesh.setMatrixAt(i, mat.makeScale(p.r * 1.15, p.r * 0.74, p.r).setPosition(p.x, p.y, p.z)));
  mesh.frustumCulled = false;
  mesh.layers.set(LAYER_NO_MIRROR);
  root.add(mesh);
  sweets(quality, random, root);
}

/** Giant sweets resting in the clouds, half sunk in. */
function sweets(quality: Quality, random: () => number, root: THREE.Group): void {
  const dough = '#f2c68c';
  const donut = merge([part(new THREE.TorusGeometry(1, 0.46, 14, 36).rotateX(Math.PI / 2), dough), part(new THREE.TorusGeometry(1, 0.475, 14, 36).rotateX(Math.PI / 2).scale(1, 0.92, 1).translate(0, 0.08, 0), '#ffffff')]);
  const lolly = merge([part(new THREE.CylinderGeometry(0.07, 0.07, 3, 10), '#ffffff'), part(new THREE.SphereGeometry(0.95, 24, 16).scale(1, 1, 0.4).rotateX(-0.5).translate(0, 1.9, 0), '#ffffff')]);
  const shell = macaron().scale(6.4, 6.4, 6.4).translate(0, -0.7, 0);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const share = quality === 'low' ? 0.6 : 1;
  const taken: { x: number; z: number }[] = [];
  for (const k of [
    { g: donut, n: 7, y: -0.85, tilt: 0.7, tints: ['#ff9cc8', '#9fdcf6', '#ffe3a0'] },
    { g: shell, n: 11, y: -1.0, tilt: 0.45, tints: ['#a9e6d3', '#ffb3d4', '#c9b6f7', '#ffdf9e'] },
    { g: lolly, n: 9, y: -1.0, tilt: 0.3, tints: ['#ffa9cf', '#a6dcf8', '#d5c0fa'] },
  ]) {
    const n = Math.round(k.n * share), mesh = new THREE.InstancedMesh(k.g, toon({ vertexColors: true, gloss: 0.4 }), n);
    for (let i = 0; i < n; i++) {
      let p = around(random, 14.5, 30);
      while (taken.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 4)) p = around(random, 14.5, 30);
      taken.push(p);
      const s = 0.75 + random() * 0.6;
      m.compose(new THREE.Vector3(p.x, k.y, p.z), q.setFromEuler(e.set((random() - 0.3) * k.tilt, random() * 0.8 - 0.4, (random() - 0.5) * k.tilt)), new THREE.Vector3(s, s, s));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, new THREE.Color(k.tints[i % k.tints.length]));
    }
    mesh.frustumCulled = false;
    mesh.layers.set(LAYER_NO_MIRROR);
    root.add(mesh);
  }
}

function city(theme: Theme, quality: Quality, random: () => number, root: THREE.Group): void {
  const STREET = -15;
  // the air over the city is clearer than over the maze, or it would end in a black gap below the skyline
  const CLEAR = 0.6;
  root.add(createGround(STREET, { uA: color(theme.rimA), uB: color(theme.rimB), uDark: color('#0a0724') }, `
    uniform vec3 uA, uB, uDark;
    vec3 ground(vec2 p, float dist) {
      vec2 q = (p - vec2(${MIDDLE.x.toFixed(1)}, ${MIDDLE.z.toFixed(1)})) / 4.5; vec2 i = floor(q), f = abs(fract(q) - .5); float w = fwidth(q.x) + .004;
      vec3 c = uDark * (.7 + .6 * hash21(i));
      float ew = smoothstep(.40 - w, .40 + w, f.y), ns = smoothstep(.40 - w, .40 + w, f.x);
      c = mix(c, vec3(.05, .03, .13), max(ew, ns));
      // traffic: white-gold one way, red the other
      float lane = floor(q.y + .5), run = fract(p.x * .11 + uTime * .12 * (hash11(lane) - .5) * 3. + hash11(lane + 3.)), cars = smoothstep(.75, 1., run) * step(.3, hash21(vec2(floor(p.x * .11 + uTime * .12 * (hash11(lane) - .5) * 3. + hash11(lane + 3.)), lane)));
      c += mix(vec3(1., .75, .4), vec3(1., .2, .35), step(.5, hash11(lane))) * cars * smoothstep(.455, .5, f.y) * 1.2;
      float col = floor(q.x + .5), run2 = fract(p.y * .11 - uTime * .12 * (hash11(col + 40.) - .5) * 3. + hash11(col)), cars2 = smoothstep(.75, 1., run2);
      c += mix(vec3(1., .75, .4), vec3(1., .2, .35), step(.5, hash11(col + 9.))) * cars2 * smoothstep(.455, .5, f.x) * 1.2;
      c += mix(uA, uB, step(.5, hash11(lane + col))) * (smoothstep(.39 + w, .395, abs(f.y - .0) ) * smoothstep(.375, .39, f.y) + smoothstep(.39 + w, .395, f.x) * smoothstep(.375, .39, f.x)) * .22;
      return c;
    }`, 170, CLEAR));
  const blocks: { x: number; z: number; w: number; d: number; h: number }[] = [];
  const reach = quality === 'low' ? 10 : 14;
  for (let i = -reach; i <= reach; i++) for (let j = -reach + 2; j <= reach - 2; j++) {
    const cx = MIDDLE.x + (i + 0.5) * 4.5, cz = MIDDLE.z + (j + 0.5) * 4.5;
    const r = Math.hypot(cx - MIDDLE.x, cz - MIDDLE.z), tall = 4 + random() * 7 + (r > 24 ? random() * 3 : 0);
    if (random() < 0.45) blocks.push({ x: cx, z: cz, w: 3.1, d: 3.1, h: tall });
    else for (const [ox, oz] of [[-0.85, -0.85], [0.85, -0.85], [-0.85, 0.85], [0.85, 0.85]]) {
      if (random() < 0.12) continue;
      blocks.push({ x: cx + ox, z: cz + oz, w: 1.35, d: 1.35, h: tall * (0.45 + random() * 0.6) });
    }
  }
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const m = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: clock.time, uKick: clock.kick, uA: color(theme.rimA), uB: color(theme.rimB), uHaze: color('#2a1266') },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vP; flat varying vec3 vN, vS; flat varying float vId; varying float vY, vSteep;
      void main() {
        vec3 size = vec3(instanceMatrix[0][0], instanceMatrix[1][1], instanceMatrix[2][2]);
        vec4 w = instanceMatrix * vec4(position, 1.);
        vP = position * size; vN = normal; vS = size; vId = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9, 78.2))) * 437.5); vY = w.y;
        vSteep = normalize(cameraPosition - w.xyz).y;
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        vFogDepth *= ${CLEAR};
      }`,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      varying vec3 vP; flat varying vec3 vN, vS; flat varying float vId; varying float vY, vSteep; uniform float uTime, uKick; uniform vec3 uA, uB, uHaze;
      ${NOISE_GLSL}
      void main() {
        vec3 neon = vId < .5 ? uA : uB;
        vec3 c;
        if (vN.y > .5) {
          vec2 e = vS.xz * .5 - abs(vP.xz); float d = min(e.x, e.y), w = fwidth(d) + .01;
          c = vec3(.022, .016, .075) * (.8 + .5 * vId);
          c += neon * smoothstep(.05 + w, .05, abs(d - .10)) * (.17 + .16 * uKick);
          float pad = max(abs(vP.x - (vId - .5) * .6), abs(vP.z + (vId - .5) * .5));       // machinery, now and then a sign
          c = mix(c, vec3(.045, .035, .12), smoothstep(.26 + w, .26, pad));
          c += neon * .5 * smoothstep(.12 + w, .12, pad) * step(.8, fract(vId * 17.)) * (.6 + .4 * sin(uTime * 2. + vId * 40.));
        } else {
          vec2 q = vec2(abs(vN.x) > .5 ? vP.z : vP.x, vP.y) * vec2(2.9, 2.2); vec2 i = floor(q), f = abs(fract(q) - .5), w = fwidth(q);
          float on = step(.74, hash21(i + vId * 91. + vN.xz * 13.)), near_ = 1. - smoothstep(.3, .9, max(w.x, w.y));
          float pane = smoothstep(.30 + w.x, .30 - w.x, f.x) * smoothstep(.32 + w.y, .32 - w.y, f.y);
          vec3 lamp = mix(vec3(1., .74, .42), mix(vec3(.5, .8, 1.), vec3(1., .5, .85), step(.5, fract(vId * 7.))), step(.72, hash21(i + 5.)));
          c = vec3(.02, .015, .07) * (vN.z > .5 ? 1.5 : 1.);
          c += lamp * on * mix(.12, pane, near_) * .28;
          c += neon * smoothstep(.10, .0, vS.y - vP.y) * .3;
        }
        c = mix(uHaze * .4, c, smoothstep(-15.5, -7., vY));
        // seen from high above, the city steps back behind the maze
        c *= 1. - .5 * smoothstep(.35, .8, vSteep);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(g, m, blocks.length), mat = new THREE.Matrix4();
  blocks.forEach((b, i) => mesh.setMatrixAt(i, mat.makeScale(b.w, b.h, b.d).setPosition(b.x, STREET, b.z)));
  mesh.frustumCulled = false;
  mesh.layers.set(LAYER_NO_MIRROR);
  root.add(mesh);
}

function pond(theme: Theme, quality: Quality, random: () => number, root: THREE.Group): void {
  const LEVEL = -0.3;
  root.add(createGround(LEVEL, { uDeep: color('#0d2a44'), uShallow: color('#1f5668'), uSky: color('#5f86b8'), uMoon: color('#fff0c8') }, `
    uniform vec3 uDeep, uShallow, uSky, uMoon;
    float rings(vec2 p, float k) {
      vec2 i = floor(p), f = fract(p) - .5; vec2 o = (hash22(i + k) - .5) * .5;
      float age = fract(uTime * .16 + hash21(i + k + 3.)), r = length(f - o), w = fwidth(p.x) * 1.5;
      return smoothstep(.022 + w, .0, abs(r - age * .42)) * (1. - age) * (1. - age) * step(.55, hash21(i + k + 8.));
    }
    vec3 ground(vec2 p, float dist) {
      vec3 e = normalize(cameraPosition - vec3(p.x, ${LEVEL.toFixed(2)}, p.y));
      vec2 wob = vec2(vnoise(p * 1.1 + uTime * .22), vnoise(p * 1.1 + 40. - uTime * .19)) - .5;
      vec3 n = normalize(vec3(wob.x * .22, 1., wob.y * .22));
      float edge = length(max(abs(p - vec2(9., 9.5)) - vec2(10., 10.5), 0.));
      vec3 c = mix(uShallow, uDeep, smoothstep(.5, 5., edge + wob.x * 1.5));
      float fres = pow(1. - clamp(dot(n, e), 0., 1.), 2.2);
      c = mix(c, uSky, .08 + fres * .75);
      // soft drawn ripples, as in a print
      float line = abs(fract(p.y * .55 + vnoise(p * vec2(.35, .9) + uTime * .05) * 2.6) - .5) * 2., lw = fwidth(p.y) * 1.3;
      c += uSky * smoothstep(.955 - lw, 1., line) * smoothstep(.45, .7, vnoise(p * vec2(.23, .5) + 9.)) * .42;
      c += uSky * (rings(p * .33, 0.) + rings(p * .21 + 5.3, 20.)) * .7;
      // the moon breaks into glitter towards the viewer
      vec3 h = normalize(e + normalize(vec3(.32, .145, -1.)));
      vec3 n2 = normalize(vec3(wob.x * .7 + (vnoise(p * 4.3 + uTime * .5) - .5) * .35, 1., wob.y * .7 + (vnoise(p * 4.3 - uTime * .45 + 9.) - .5) * .35));
      c += uMoon * (pow(max(dot(n2, h), 0.), 220.) * .4 + pow(max(dot(n, h), 0.), 24.) * .10) * smoothstep(.75, .4, e.y);
      return c;
    }`));

  const many = quality === 'low' ? 0.5 : 1;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), tint = new THREE.Color();
  const inner = 11.8;
  // lily pads in families, with a notch and pale veins
  const pads: { x: number; z: number; r: number }[] = [];
  for (let i = 0; i < 70 * many; i++) {
    const at = around(random, inner, 34);
    const n = 2 + ((random() * 5) | 0);
    for (let k = 0; k < n; k++) {
      const r = 0.32 + random() * 0.5, x = at.x + (random() - 0.5) * 3.4, z = at.z + (random() - 0.5) * 3;
      if (pads.every((p) => Math.hypot(p.x - x, p.z - z) > (p.r + r) * 0.92)) pads.push({ x, z, r });
    }
  }
  const leaf = new THREE.CircleGeometry(1, 30, 0.22, Math.PI * 2 - 0.44).rotateX(-Math.PI / 2);
  const lp = leaf.getAttribute('position');
  for (let i = 1; i < lp.count; i++) lp.setY(i, 0.05);
  leaf.computeVertexNormals();
  const padMat = patch(toon({ gloss: 0, rimStrength: 0, side: THREE.DoubleSide }), 'lily', (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLily;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLily = position.xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLily;').replace('#include <color_fragment>', `#include <color_fragment>
      float r = length(vLily), a = atan(vLily.y, vLily.x), w = fwidth(r);
      float vein = smoothstep(.93 - w * 2., 1., abs(sin(a * 6.5))) * smoothstep(.05, .3, r) * smoothstep(.95, .7, r);
      diffuseColor.rgb *= .82 + .32 * r;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + .04, vein * .6);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.35 + vec3(.05, .06, .0), smoothstep(.9 - w, .93, r));`);
  });
  const lilies = new THREE.InstancedMesh(leaf, padMat, pads.length);
  pads.forEach((p, i) => {
    m.compose(v.set(p.x, LEVEL + 0.015, p.z), q.setFromEuler(e.set(0, random() * 6.28, 0)), s.setScalar(p.r));
    lilies.setMatrixAt(i, m);
    lilies.setColorAt(i, tint.set('#3f8f62').lerp(new THREE.Color('#7fc06a'), random()));
  });

  // lotus flowers on some of them
  const petals: THREE.BufferGeometry[] = [];
  for (const [count, open, len, c] of [[8, 1.15, 0.3, '#ff9ec6'], [8, 0.75, 0.27, '#ffbdd8'], [5, 0.35, 0.2, '#ffe0ec']] as const) for (let i = 0; i < count; i++) {
    petals.push(part(new THREE.SphereGeometry(1, 7, 4).scale(0.075, len / 2, 0.028).translate(0, len / 2, 0).rotateX(open).rotateY((i / count) * 6.283 + open), c));
  }
  petals.push(part(new THREE.SphereGeometry(0.05, 10, 6).translate(0, 0.05, 0), '#ffd95a'));
  const seats = pads.filter((p) => p.r > 0.5 && random() < 0.42);
  const lotus = new THREE.InstancedMesh(merge(petals), toon({ vertexColors: true, gloss: 0, rimStrength: 0.2, emissive: '#50243c', emissiveIntensity: 0.6 }), seats.length);
  seats.forEach((p, i) => { m.compose(v.set(p.x + 0.1, LEVEL + 0.05, p.z), q.setFromEuler(e.set(0, random() * 6.28, 0)), s.setScalar(0.95 + random() * 0.5)); lotus.setMatrixAt(i, m); });

  // paper lanterns adrift
  const count = Math.round(26 * many), spots: GlowSpot[] = [];
  const boats = new THREE.InstancedMesh(lanternPaper().scale(0.24, 0.2, 0.24).translate(0, 0.16, 0), new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }), count);
  for (let i = 0; i < count; i++) {
    const p = around(random, inner + 0.6, 30);
    boats.setMatrixAt(i, m.makeScale(1.1, 1.1, 1.1).setPosition(p.x, LEVEL, p.z));
    spots.push({ x: p.x, y: LEVEL + 0.2, z: p.z, size: 3.2, color: theme.finialGlow, strength: 0.34 });
  }
  for (const o of [lilies, lotus, boats]) { o.frustumCulled = false; o.layers.set(LAYER_NO_MIRROR); root.add(o); }
  root.add(createGlows(spots, 0.15));
}

// -------------------------------------------------------------------------------------- in the air

interface Drift { count: number; size: [number, number]; box: [number, number, number]; velocity: [number, number, number]; colors: string[]; kind: 'petal' | 'sparkle' | 'mote' }
const DRIFT: Record<ThemeId, Drift> = {
  pastel_bakery: { count: 70, size: [0.1, 0.24], box: [30, 7, 26], velocity: [0.15, 0.12, 0.05], colors: ['#ffffff', '#fff0b8', '#ffd0ec'], kind: 'sparkle' },
  neon_arcade: { count: 80, size: [0.05, 0.12], box: [30, 8, 26], velocity: [0.1, 0.42, -0.05], colors: ['#34e4ff', '#ff48cc', '#b48aff'], kind: 'mote' },
  tea_garden: { count: 170, size: [0.075, 0.13], box: [30, 9, 26], velocity: [0.55, -0.42, 0.22], colors: ['#ffc2dc', '#ff9ec6', '#ffe2ee'], kind: 'petal' },
};

/** Things in the air fill a box that travels with the focus and wraps around, all in the vertex shader. */
function createDrift(theme: Theme, quality: Quality, random: () => number): { mesh: THREE.Mesh; focus: THREE.Vector3 } {
  const o = DRIFT[theme.id], count = quality === 'low' ? o.count >> 1 : o.count;
  const petal = o.kind === 'petal';
  const base = petal ? new THREE.PlaneGeometry(1, 1.25, 2, 2) : new THREE.PlaneGeometry(1, 1);
  if (petal) {
    // cup the petal a little so that it catches the light while it tumbles
    const p = base.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, (p.getX(i) ** 2 + p.getY(i) ** 2) * 0.35);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.getAttribute('position'));
  g.setAttribute('uv', base.getAttribute('uv'));
  const seed = new Float32Array(count * 4), col = new Float32Array(count * 4), c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    seed.set([random(), random(), random(), random()], i * 4);
    c.set(o.colors[(random() * o.colors.length) | 0]);
    col.set([c.r, c.g, c.b, o.size[0] + (o.size[1] - o.size[0]) * random()], i * 4);
  }
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 4));
  g.instanceCount = count;
  const focus = new THREE.Vector3();
  const m = new THREE.ShaderMaterial({
    transparent: !petal, depthWrite: petal, side: THREE.DoubleSide, blending: petal ? THREE.NormalBlending : THREE.AdditiveBlending,
    defines: { [o.kind.toUpperCase()]: 1 },
    uniforms: { uTime: clock.time, uKick: clock.kick, uFocus: { value: focus }, uBox: { value: new THREE.Vector3(...o.box) }, uVel: { value: new THREE.Vector3(...o.velocity) } },
    vertexShader: `
      attribute vec4 aSeed, aCol; varying vec2 vP; varying vec3 vCol; varying float vL;
      uniform float uTime, uKick; uniform vec3 uFocus, uBox, uVel;
      void main() {
        vP = uv * 2. - 1.;
        vec3 at = aSeed.xyz * uBox + uVel * uTime * (.6 + .8 * aSeed.w);
        at.x += sin(uTime * (.4 + aSeed.w) + aSeed.y * 40.) * .5; at.z += cos(uTime * (.3 + aSeed.x) + aSeed.z * 40.) * .4;
        vec3 low = vec3(uFocus.x, .15, uFocus.z) - vec3(uBox.x * .5, 0., uBox.z * .55);
        vec3 rel = mod(at - low, uBox); at = low + rel;
        vec3 edge = min(rel, uBox - rel); float fade = smoothstep(0., 1.2, min(edge.x, min(edge.y, edge.z)));
        // nothing flies into the lens
        vCol = aCol.rgb; float size = aCol.a * fade * smoothstep(1.2, 3.6, distance(at, cameraPosition));
        #ifdef PETAL
          float a = uTime * (1. + 1.6 * aSeed.w) + aSeed.x * 40., b = uTime * (.7 + aSeed.z) + aSeed.y * 40.;
          mat3 ra = mat3(cos(a), 0., -sin(a), 0., 1., 0., sin(a), 0., cos(a)), rb = mat3(1., 0., 0., 0., cos(b), sin(b), 0., -sin(b), cos(b));
          vec3 n = ra * rb * vec3(0., 0., 1.); vL = .74 + .34 * abs(dot(n, normalize(vec3(-.42, 1., .5))));
          gl_Position = projectionMatrix * viewMatrix * vec4(at + ra * rb * position * size, 1.);
        #else
          vL = pow(.5 + .5 * sin(uTime * (1.2 + 2. * aSeed.w) + aSeed.x * 60.), 3.) + .35 * uKick;
          vec4 mv = viewMatrix * vec4(at, 1.); mv.xy += position.xy * size * (.6 + .6 * vL);
          gl_Position = projectionMatrix * mv;
        #endif
      }`,
    fragmentShader: `
      varying vec2 vP; varying vec3 vCol; varying float vL;
      void main() {
        #ifdef PETAL
          // a cherry petal: rounded, narrow at the stem, a notch at the tip
          float half_ = .82 * sqrt(max(0., 1. - vP.y * vP.y)) * (.62 + .38 * vP.y);
          if (abs(vP.x) > half_ || vP.y > .86 + .5 * abs(vP.x)) discard;
          gl_FragColor = vec4(mix(vCol, vec3(1., .45, .68), smoothstep(.2, -1., vP.y) * .55) * vL, 1.);
        #elif defined(SPARKLE)
          vec2 q = abs(vP); float star = max(0., 1. - pow(pow(q.x, .5) + pow(q.y, .5), 2.) * 1.02);
          float a = (smoothstep(0., .25, star) + exp(-dot(vP, vP) * 9.) * .35) * vL * .8;
          gl_FragColor = vec4(vCol * a, a);
        #else
          float a = (exp(-dot(vP, vP) * 5.) + .8 * smoothstep(.34, .22, length(vP))) * (.35 + .65 * vL) * .5 * smoothstep(1., .8, length(vP));
          gl_FragColor = vec4(vCol * a, a);
        #endif
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.layers.set(LAYER_NO_MIRROR);
  mesh.renderOrder = 6;
  return { mesh, focus };
}

// ---------------------------------------------------------------------------------------------- sky

const GROUND: Record<ThemeId, typeof clouds> = { pastel_bakery: clouds, neon_arcade: city, tea_garden: pond };

export function createSky(theme: Theme, quality: Quality): Arena {
  const root = new THREE.Group();
  root.name = 'sky';
  const random = rng(4711);
  root.add(createDome(theme));
  GROUND[theme.id](theme, quality, random, root);
  const drift = createDrift(theme, quality, random);
  root.add(drift.mesh);
  return {
    root,
    update(_t, _dt, beat, focus) {
      clock.kick.value = beat.kick;
      drift.focus.copy(focus);
    },
    dispose() {
      release(root);
    },
  };
}
