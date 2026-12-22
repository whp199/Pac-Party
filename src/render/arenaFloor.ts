// SPDX-License-Identifier: AGPL-3.0-or-later
/** The floor inside the maze: tiles, contact shade and coloured light along the walls, and the mirror. */
import * as THREE from 'three';
import type { Theme } from '../core/themes';
import { Tile, type Maze } from '../core/types';
import type { ArenaKit, Dressing } from './arenaKit';
import { clock, LAYER_NO_MIRROR, mirror, NOISE_GLSL, patch } from './arenaShared';
import { Curve, MeshBuilder, rgb, type Islands, type Loop } from './arenaShape';

/** A rounded rectangle around the maze, `margin` cells wider than the grid on every side. */
export function frameCurve(maze: Maze, margin: number, radius: number): Curve {
  const x0 = -0.5, z0 = -0.5, x1 = maze.w - 0.5, z1 = maze.h - 0.5;
  const loop: Loop = {
    island: 0, hole: false,
    corners: [
      { x: x1, z: z0, ax: 1, az: 0, bx: 0, bz: 1, convex: true },
      { x: x1, z: z1, ax: 0, az: 1, bx: -1, bz: 0, convex: true },
      { x: x0, z: z1, ax: -1, az: 0, bx: 0, bz: -1, convex: true },
      { x: x0, z: z0, ax: 0, az: -1, bx: 1, bz: 0, convex: true },
    ],
  };
  return new Curve(loop, -margin, radius, radius);
}

const TEXELS = 8;
const MAP_MARGIN = 2;

/**
 * What stands on the floor, seen by the floor, eight texels per cell: r = how close a wall is (contact
 * shade), g and b = light from the rims of the two wall colours, a = light from the finials.
 */
function bakeWalls(maze: Maze, isl: Islands, tone: Uint8Array, inset: number, lights: { x: number; z: number }[]): THREE.DataTexture {
  const W = (maze.w + 2 * MAP_MARGIN) * TEXELS, H = (maze.h + 2 * MAP_MARGIN) * TEXELS;
  const data = new Uint8Array(W * H * 4);
  const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < maze.w && y < maze.h && maze.tiles[y * maze.w + x] === Tile.Wall;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const px = (i + 0.5) / TEXELS - MAP_MARGIN - 0.5, pz = (j + 0.5) / TEXELS - MAP_MARGIN - 0.5;
    const cx = Math.round(px), cz = Math.round(pz);
    const best = [9, 9];
    for (let y = cz - 1; y <= cz + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
      if (!wall(x, y)) continue;
      const x0 = x - 0.5 + (wall(x - 1, y) ? 0 : inset), x1 = x + 0.5 - (wall(x + 1, y) ? 0 : inset);
      const z0 = y - 0.5 + (wall(x, y - 1) ? 0 : inset), z1 = y + 0.5 - (wall(x, y + 1) ? 0 : inset);
      const d = Math.hypot(Math.max(x0 - px, 0, px - x1), Math.max(z0 - pz, 0, pz - z1));
      const k = tone[isl.label[y * maze.w + x]];
      best[k] = Math.min(best[k], d);
    }
    const o = (j * W + i) * 4;
    data[o] = Math.round(255 * Math.exp(-Math.min(best[0], best[1]) * 6.5));
    data[o + 1] = Math.round(255 * Math.exp(-best[0] * 3.4));
    data[o + 2] = Math.round(255 * Math.exp(-best[1] * 3.4));
    let lit = 0;
    for (const l of lights) lit += Math.exp(-((l.x - px) ** 2 + (l.z - pz) ** 2) / 1.7);
    data[o + 3] = Math.round(255 * Math.min(1, lit));
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Each theme paints `vec3 tile(vec2 p, inout float gloss, inout vec3 shine)`; `out_` is the distance outside the maze. */
const TILES: Record<Theme['id'], string> = {
  pastel_bakery: /* glsl */`
    vec3 tile(vec2 p, float out_, inout float gloss, inout vec3 shine) {
      vec2 cell = floor(p + .5), f = fract(p + .5);
      vec3 c = mix(uA, uB, checker(p + .5));
      c *= .985 + .03 * hash21(cell);
      // a pressed, glazed tile: light along the upper left edge, a thin sugar joint
      vec2 e = min(f, 1. - f); float w = max(fwidth(p.x), fwidth(p.y));
      float joint = smoothstep(.016 + w, .016 - w * .2, min(e.x, e.y));
      float lit = smoothstep(.075, .03, min(f.x, f.y)) * (1. - joint);
      c = mix(c, vec3(1., .985, .97), lit * .32);
      c = mix(c, uGrout, joint * .42);
      // lazy diagonal sheen, as on the poster
      float s = sin((p.x + p.y) * .9) * .5 + .5;
      c += vec3(.05, .035, .045) * smoothstep(.72, 1., s);
      return c;
    }`,
  neon_arcade: /* glsl */`
    vec3 tile(vec2 p, float out_, inout float gloss, inout vec3 shine) {
      vec2 cell = floor(p + .5), f = fract(p + .5);
      vec3 c = mix(uA, uB, checker(p + .5));
      vec2 e = min(f, 1. - f); float w = max(fwidth(p.x), fwidth(p.y));
      float line = smoothstep(.014 + w * 1.2, .0, min(e.x, e.y));
      shine += uGrout * line * .3;
      c += uA * .5 * smoothstep(.12, .0, min(f.x, f.y));
      // outside the walls the tiles dissolve into a glowing grid
      float far = smoothstep(.05, .5, out_);
      vec2 g = abs(fract(p * 2.) - .5); float grid = smoothstep(.5 - .03 - w * 2., .5, max(g.x, g.y));
      shine += mix(uRimB, uRimA, .5 + .5 * sin(p.x * .4 + p.y * .3 + uTime * .5)) * grid * far * .22;
      gloss *= 1. - .5 * far;
      return c;
    }`,
  tea_garden: /* glsl */`
    vec3 tile(vec2 p, float out_, inout float gloss, inout vec3 shine) {
      // hand-cut slabs, one and a half to a cell, corners rounded, moss in the joints
      vec2 q = (p + .5) * vec2(1.5, 1.5); float row = floor(q.y);
      q.x += .5 * mod(row, 2.) + .16 * (hash11(row) - .5);
      vec2 cell = floor(q), f = fract(q);
      float h = hash21(cell);
      vec3 c = mix(uA, uB, h) * (.98 + .2 * hash21(cell + 3.));
      c = mix(c, c * vec3(1.06, 1., .93), step(.7, h));
      float n = fbm(p * 4. + h * 9.);
      c *= .9 + .2 * n;
      vec2 r = abs(f - .5) - (.5 - .036 - .02 * hash21(cell + 7.) - .12);
      float d = length(max(r, 0.)) + min(max(r.x, r.y), 0.) - .12;
      float w = max(fwidth(q.x), fwidth(q.y));
      float slab = smoothstep(w + .008, -w - .008, d);
      float lip = smoothstep(-.07, -.015, d) * slab;
      c += vec3(.10, .115, .12) * lip * step(f.y + f.x, .95);
      c *= 1. - .16 * lip * step(1.05, f.y + f.x);
      float blade = vnoise(p * 26.);
      vec3 moss = mix(uMoss * .5, uMoss, blade);
      float tuft = smoothstep(.70, .84, fbm(p * 1.7 + 4.)) * smoothstep(.4, .7, blade) * smoothstep(-.2, .0, d);
      c = mix(moss, c, slab * (1. - tuft));
      gloss *= slab * (1. - tuft) * (.6 + .8 * n);
      return c;
    }`,
};

export function createFloor(kit: ArenaKit, look: Dressing, lights: { x: number; z: number }[]): THREE.Mesh {
  const { maze, theme, isl, tone } = kit;
  const walls = bakeWalls(maze, isl, tone, look.wallInset, lights);
  const id = theme.id;
  const color = (c: string) => ({ value: new THREE.Color(c) });
  const uniforms = {
    uA: color(theme.floorA), uB: color(theme.floorB), uGrout: color(theme.grout), 
    // light on a dark floor looks right a shade deeper than its source
    uRimA: color(id === 'neon_arcade' ? '#1c8cff' : theme.rimA), uRimB: color(id === 'neon_arcade' ? '#b42cff' : theme.rimB),
    uLamp: color(theme.finialGlow), uLampPower: { value: { pastel_bakery: 0.02, neon_arcade: 0.1, tea_garden: 0.34 }[id] }, uBase: { value: id === 'pastel_bakery' ? 0.07 : 0 },
    uMoss: color('#4c8f63'), uGloss: { value: theme.floorGloss }, uGlow: { value: { pastel_bakery: 0.06, neon_arcade: 0.85, tea_garden: 0.05 }[id] }, uWalls: { value: walls },
    uFrame: { value: new THREE.Vector4((maze.w - 1) / 2, (maze.h - 1) / 2, maze.w / 2, maze.h / 2) },
    uMirror: mirror.map, uMirrorMatrix: mirror.matrix, uMirrorOn: mirror.on, uTime: clock.time, uKick: clock.kick,
    uShade: color({ pastel_bakery: '#c56a9c', neon_arcade: '#02020c', tea_garden: '#16242c' }[id]),
  };
  const m = patch(new THREE.MeshLambertMaterial(), `floor-${id}`, (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix * vec4(transformed, 1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW;
        uniform vec3 uA, uB, uGrout, uRimA, uRimB, uMoss, uShade, uLamp; uniform float uGloss, uGlow, uMirrorOn, uTime, uKick, uLampPower, uBase;
        uniform sampler2D uWalls, uMirror; uniform mat4 uMirrorMatrix; uniform vec4 uFrame;
        ${NOISE_GLSL}
        // box-filtered checkerboard: crisp close up, no shimmer far away
        float checker(vec2 p) {
          vec2 w = fwidth(p) + 1e-4;
          vec2 i = 2. * (abs(fract((p - .5 * w) * .5) - .5) - abs(fract((p + .5 * w) * .5) - .5)) / w;
          return .5 - .5 * i.x * i.y;
        }
        ${TILES[id]}`)
      .replace('#include <map_fragment>', `
        float gloss = uGloss; vec3 shine = vec3(0.);
        vec2 away = abs(vW.xz - uFrame.xy) - uFrame.zw;
        float out_ = length(max(away, 0.)) + min(max(away.x, away.y), 0.);
        vec4 near_ = texture2D(uWalls, (vW.xz + .5 + ${MAP_MARGIN}.) / (uFrame.zw * 2. + ${2 * MAP_MARGIN}.));
        diffuseColor.rgb = tile(vW.xz, out_, gloss, shine);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uShade, near_.r * .62);`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 toEye = normalize(cameraPosition - vW);
          float facing = clamp(toEye.y, 0., 1.);
          float fresnel = mix(.42, 1., pow(1. - facing, 2.5));
          vec3 pool = uRimA * near_.g + uRimB * near_.b;
          shine += pool * uGlow * (.3 + .16 * uKick) + pool * pool * uGlow * .3;
          shine += uLamp * near_.a * uLampPower * (.25 + diffuseColor.rgb * 1.6) * (1. + .2 * uKick) + diffuseColor.rgb * uBase;
          // a broad reflection of the key light keeps the glaze alive without the mirror
          vec3 h = normalize(toEye + vec3(-.42, 1., .5) * .86);
          shine += vec3(1., .97, .95) * pow(clamp(h.y, 0., 1.), 60.) * gloss * .16;
          if (uMirrorOn > .5) {
            vec4 q = uMirrorMatrix * vec4(vW, 1.);
            vec2 uv = q.xy / q.w;
            // glazed, not polished: a coarse mip level, smoothed by four neighbours
            float lod = 1.7 + 1.1 * (1. - gloss);
            vec2 px = exp2(lod) * .7 / vec2(textureSize(uMirror, 0));
            vec4 r = (textureLod(uMirror, uv + px * vec2(.9, .4), lod) + textureLod(uMirror, uv + px * vec2(-.4, .9), lod)
              + textureLod(uMirror, uv + px * vec2(-.9, -.4), lod) + textureLod(uMirror, uv + px * vec2(.4, -.9), lod)) * .25;
            float a = clamp(gloss * fresnel * 1.25, 0., .8);
            outgoingLight = outgoingLight * (1. - a * clamp(r.a, 0., 1.)) + min(r.rgb, vec3(1.6)) * a;
          }
          outgoingLight += shine;
        }
        #include <opaque_fragment>`);
  });
  const b = new MeshBuilder();
  const frame = frameCurve(maze, look.floorMargin, look.floorRadius);
  const stops = frame.stops(10);
  const p = { x: 0, z: 0, nx: 0, nz: 0 };
  const white = rgb('#ffffff');
  for (const s of stops) { frame.at(s, p); b.vertex(p.x, 0, p.z, white); }
  b.cap({ start: 0, n: stops.length }, [], white, 0);
  const mesh = new THREE.Mesh(b.build(), m);
  mesh.receiveShadow = true;
  mesh.layers.set(LAYER_NO_MIRROR);
  mesh.name = 'floor';
  // disposeTree finds textures through material fields, not uniforms
  m.addEventListener('dispose', () => walls.dispose());
  return mesh;
}
