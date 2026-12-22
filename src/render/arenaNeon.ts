// SPDX-License-Identifier: AGPL-3.0-or-later
/** Midnight Arcade: dark slabs with tubes of light, on a platform above the city. */
import * as THREE from 'three';
import { frameCurve } from './arenaFloor';
import type { ArenaKit, Dressing } from './arenaKit';
import { clock, LAYER_NO_MIRROR, maskGloss, patch } from './arenaShared';
import { Curve, curvesByIsland, MeshBuilder, rgb, sweepSolid, type RGB } from './arenaShape';
import { toon } from './toon';

const INSET = 0.16;
const TOP = 0.52;

/** Light tubes: hot in the middle, coloured at the rim, with a slow wave running along them. */
function tubeMaterial(power: number): THREE.Material {
  return patch(new THREE.MeshBasicMaterial({ vertexColors: true }), 'tube', (sh) => {
    Object.assign(sh.uniforms, { uKick: clock.kick, uTime: clock.time, uPower: { value: power } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSide; varying vec3 vN, vE; varying float vS;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvN = normalMatrix * normal; vE = -mvPosition.xyz; vS = aSide.x;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vN, vE; varying float vS; uniform float uKick, uTime, uPower;')
      .replace('#include <opaque_fragment>', `
        float core = pow(clamp(dot(normalize(vN), normalize(vE)), 0., 1.), 2.5);
        float wave = .5 + .5 * sin(vS * .7 - uTime * 2.2);
        outgoingLight = mix(outgoingLight, vec3(1.), core * .2) * uPower * (1. + .1 * wave + .3 * uKick);
        #include <opaque_fragment>`);
  });
}

export function tube(b: MeshBuilder, c: Curve, e: number, y: number, r: number, sides: number, color: RGB, arc = 6): void {
  b.sweep(c, c.stops(arc), sides, (_s, j) => {
    const a = (j / sides) * Math.PI * 2;
    return { e: e - Math.cos(a) * r, y: y + Math.sin(a) * r };
  }, color, true);
}

export function dressNeon(kit: ArenaKit): Dressing {
  const { theme, isl, tone, group, maze } = kit;
  const curves = curvesByIsland(isl, INSET, 0.27, 0.14);
  const rim: RGB[] = [rgb(theme.rimA), rgb(theme.rimB)];

  // slabs; the vertex colour carries the light that falls on them from the tube above
  const slab = new MeshBuilder();
  sweepSolid(slab, curves, (c) => c.stops(6), 5, (_c, _s, j) => [
    { e: 0, y: 0 }, { e: 0, y: 0.2 }, { e: 0, y: TOP - 0.05 }, { e: 0.015, y: TOP - 0.01 }, { e: 0.055, y: TOP },
  ][j], (i) => rim[tone[i]]);
  const glass = patch(toon({ gloss: 0.12, rimStrength: 0.08, rim: '#8a78ff' }), 'slab', (sh) => {
    Object.assign(sh.uniforms, { uKick: clock.kick, uTop: { value: new THREE.Color(theme.wallTop) }, uSide: { value: new THREE.Color(theme.wallSideA) } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 color; attribute vec2 aSide; varying vec3 vTube, vW; varying float vLid;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTube = color; vW = position; vLid = step(1.5, aSide.y);');
    maskGloss(sh, '1. - lid');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTube, vW; varying float vLid; uniform float uKick; uniform vec3 uTop, uSide;')
      .replace('#include <map_fragment>', `
        float lid = smoothstep(.4, .6, vLid);
        diffuseColor.rgb = mix(uSide * .55, uTop * .8, lid);`)
      .replace('#include <opaque_fragment>', `
        float up = clamp(vW.y / ${TOP.toFixed(2)}, 0., 1.);
        float spill = (pow(up, 6.) * .42 + pow(1. - up, 9.) * .16) * (1. - lid);
        // a fine dot matrix on the lids, like a sleeping screen
        vec2 g = abs(fract(vW.xz * 5.) - .5); float gw = fwidth(vW.x) * 5. + .01;
        float dots = (1. - smoothstep(.10 - gw, .10 + gw, length(g))) * (1. - smoothstep(.25, .6, gw));
        float sweep_ = .5 + .5 * sin(vW.x * .9 + vW.z * .7);
        outgoingLight += vTube * (spill * (.8 + .5 * uKick) + lid * (.012 + dots * (.06 + .16 * sweep_ + .16 * uKick)));
        #include <opaque_fragment>`);
  });
  const slabs = new THREE.Mesh(slab.build(), glass);
  slabs.castShadow = slabs.receiveShadow = true;

  const light = new MeshBuilder();
  for (const cs of curves) for (const c of cs) {
    tube(light, c, 0.02, TOP, 0.046, 7, rim[tone[c.island]]);
    tube(light, c, -0.004, 0.018, 0.013, 4, rim[tone[c.island]], 4);
  }
  group.add(slabs, new THREE.Mesh(light.build(), tubeMaterial(1.12)));

  // the platform: a lit edge, then dark panels with strips of light going down
  const edge = frameCurve(maze, 1.0, 0.9);
  const deck = new MeshBuilder();
  const dark = rgb('#0b0e2a'), st = edge.stops(12, 1);
  deck.sweep(edge, st, 5, (_s, j) => [{ e: 0.5, y: -1.5 }, { e: 0, y: -0.9 }, { e: -0.03, y: -0.12 }, { e: -0.03, y: -0.01 }, { e: 0.02, y: 0.004 }][j], dark);
  const panels = patch(toon({ gloss: 0, rimStrength: 0.12, rim: '#6a5cff', vertexColors: true }), 'deck', (sh) => {
    Object.assign(sh.uniforms, { uA: { value: new THREE.Color(theme.rimA) }, uB: { value: new THREE.Color(theme.rimB) }, uTime: clock.time });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSide; varying vec2 vSide; varying float vY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSide = aSide; vY = position.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSide; varying float vY; uniform vec3 uA, uB; uniform float uTime;')
      .replace('#include <opaque_fragment>', `
        float id = floor(vSide.x * 1.5), f = abs(fract(vSide.x * 1.5) - .5);
        float strip = smoothstep(.09, .05, f) * smoothstep(-.95, -.8, vY) * smoothstep(-.16, -.22, vY);
        float run = .35 + .65 * smoothstep(.6, 1., sin(vY * 5. + uTime * 2. + id * 1.7));
        outgoingLight += mix(uA, uB, step(.5, fract(id * .5))) * strip * run * .8;
        #include <opaque_fragment>`);
  });
  const deckMesh = new THREE.Mesh(deck.build(), panels);
  const trim = new MeshBuilder();
  tube(trim, edge, 0, 0.012, 0.03, 6, rim[1], 12);
  tube(trim, frameCurve(maze, 0.72, 0.66), 0, 0.008, 0.012, 4, rim[0], 12);
  const trimMesh = new THREE.Mesh(trim.build(), tubeMaterial(1.15));
  for (const o of [deckMesh, trimMesh]) { o.layers.set(LAYER_NO_MIRROR); group.add(o); }
  return { wallTop: TOP, wallInset: INSET, floorMargin: 1.0, floorRadius: 0.9 };
}
