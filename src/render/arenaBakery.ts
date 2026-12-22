// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pastel Bakery: walls of frosted cake on a doily, on a plate, above the clouds. */
import * as THREE from 'three';
import { frameCurve } from './arenaFloor';
import { macaron, merge, part, type ArenaKit, type Dressing } from './arenaKit';
import { LAYER_NO_MIRROR, maskGloss, patch } from './arenaShared';
import { Curve, curvesByIsland, MeshBuilder, mixRgb, rgb, sweepSolid, type RGB } from './arenaShape';
import { addOutline, outlineMaterial, toon } from './toon';

const INSET = 0.15;
const BODY = 0.5;
const TOP = 0.62;
const INK = '#8d5590';

/** Uneven soft lobes along one curve: where to sample it, and how far the icing hangs down there. */
function drips(c: Curve, random: () => number, samples: number[]): { stops: number[]; drop: (s: number) => number; bulge: (s: number) => number } {
  const n = Math.max(3, Math.round(c.length / 0.33));
  const widths = Array.from({ length: n }, () => 0.7 + random() * 0.75);
  const total = widths.reduce((a, b) => a + b, 0);
  const lobes: { s: number; w: number; len: number }[] = [];
  let s = 0;
  for (const w of widths) {
    const width = (w / total) * c.length;
    const long = random();
    lobes.push({ s, w: width, len: 0.035 + 0.05 * random() + (long > 0.62 ? 0.17 * (long - 0.62) / 0.38 : 0) });
    s += width;
  }
  const at = (x: number) => {
    let lo = 0, hi = lobes.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lobes[mid].s <= x) lo = mid; else hi = mid - 1; }
    const l = lobes[lo];
    const u = Math.min(1, Math.max(0, (x - l.s) / l.w)) * 2 - 1;
    return { l, shape: Math.pow(Math.max(0, 1 - u * u), 0.72) };
  };
  const stops: number[] = [];
  for (const l of lobes) for (const u of samples) stops.push(l.s + l.w * u);
  return {
    stops,
    drop: (x) => { const { l, shape } = at(x); return l.len * shape; },
    bulge: (x) => { const { l, shape } = at(x); return shape * Math.min(1, l.len * 6); },
  };
}

export function dressBakery(kit: ArenaKit): Dressing {
  const { theme, isl, tone, random, group } = kit;
  const low = kit.quality === 'low';
  const curves = curvesByIsland(isl, INSET, 0.3, 0.16);
  const side: RGB[] = [rgb(theme.wallSideA), rgb(theme.wallSideB)];
  const cream = rgb(theme.wallTop);
  // blue icing on pink cake and the other way round, as on the poster
  const icing: RGB[] = [rgb('#aee2fb'), rgb('#ffb9d8')];

  // cake
  const body = new MeshBuilder();
  sweepSolid(body, curves, (c) => c.stops(6), 6, (c, _s, j) => {
    const k = tone[c.island];
    const foot = icing[k], cake = side[k];
    return [
      { e: -0.022, y: 0, c: mixRgb(foot, cake, 0.25) }, { e: -0.022, y: 0.055, c: foot }, { e: 0, y: 0.075, c: foot },
      // the same height: a strip thinner than a pixel shows up as garish dots
      { e: 0, y: 0.075, c: mixRgb(cake, rgb('#a0508c'), 0.16) }, { e: 0, y: 0.26, c: cake }, { e: 0, y: BODY, c: mixRgb(cake, cream, 0.12) },
    ][j];
  }, (i) => side[tone[i]]);
  const bodyMesh = new THREE.Mesh(body.build(), toon({ vertexColors: true, gloss: 0.12, rimStrength: 0.12 }));
  bodyMesh.castShadow = bodyMesh.receiveShadow = true;

  // icing
  const ice = new MeshBuilder();
  const lobes = new Map<Curve, ReturnType<typeof drips>>();
  for (const cs of curves) for (const c of cs) lobes.set(c, drips(c, random, low ? [0, 0.1, 0.35, 0.65, 0.9] : [0, 0.06, 0.22, 0.5, 0.78, 0.94]));
  sweepSolid(ice, curves, (c) => lobes.get(c)!.stops, 8, (c, s, j) => {
    const l = lobes.get(c)!;
    const edge = 0.455 - l.drop(s), fat = l.bulge(s) * 0.018;
    return [
      { e: 0.02, y: edge + 0.012 }, { e: -0.02 - fat, y: edge }, { e: -0.046 - fat, y: edge + 0.03 },
      { e: -0.05 - fat * 0.6, y: Math.max(edge + 0.05, 0.47) }, { e: -0.045, y: 0.545 }, { e: -0.018, y: 0.595 }, { e: 0.03, y: 0.616 }, { e: 0.09, y: TOP },
    ][j];
  }, (i) => icing[tone[i]]);
  const iceMat = patch(toon({ vertexColors: true, gloss: 0.55, rimStrength: 0.22 }), 'icing', (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSide; varying vec2 vSide; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSide = aSide; vW = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSide; varying vec3 vW;')
      .replace('#include <map_fragment>', `
        // lighter clouds of sugar on the lid, a wet line where it bends over the edge
        float lid = smoothstep(1., 1.02, vSide.y);
        float swirl = sin(vW.x * 3.1 + sin(vW.z * 2.3) * 1.6) * sin(vW.z * 3.4 + sin(vW.x * 1.9) * 1.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), .24 * lid * smoothstep(-.2, .75, swirl));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), .5 * smoothstep(.70, .76, vSide.y) * (1. - smoothstep(.83, .9, vSide.y)) * (1. - lid));`);
    maskGloss(sh, '1. - lid');
  });
  const iceMesh = new THREE.Mesh(ice.build(), iceMat);
  iceMesh.receiveShadow = true;
  group.add(bodyMesh, iceMesh);
  if (!low) for (const mesh of [iceMesh, bodyMesh]) addOutline(mesh, INK, 0.013).layers.set(LAYER_NO_MIRROR);

  // sprinkles
  const spots = kit.scatter(low ? 3 : 7, 0.12);
  const colors = ['#ff6fae', '#ffd75e', '#6fd0ff', '#9be58a', '#b592ff', '#ffffff'].map((c) => new THREE.Color(c));
  const sprinkles = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.013, 0.045, 2, 5).rotateZ(Math.PI / 2), toon({ gloss: 0.2 }), spots.length);
  const q = new THREE.Quaternion(), e = new THREE.Euler(), m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  spots.forEach((p, i) => {
    m.compose(new THREE.Vector3(p.x, TOP + 0.006, p.z), q.setFromEuler(e.set(0, random() * Math.PI, 0)), one);
    sprinkles.setMatrixAt(i, m);
    sprinkles.setColorAt(i, colors[(random() * colors.length) | 0]);
  });
  sprinkles.layers.set(LAYER_NO_MIRROR);
  group.add(sprinkles);

  addPlate(kit);
  garnish(kit);
  return { wallTop: TOP, wallInset: INSET, floorMargin: 0.4, floorRadius: 0.75 };
}

/** Checker, paper lace with scallops, then a wide plate with a golden rim. */
function addPlate(kit: ArenaKit): void {
  const { maze, group } = kit;
  const floorEdge = frameCurve(maze, 0.4, 0.75);
  const lace = new MeshBuilder();
  const period = floorEdge.length / Math.round(floorEdge.length / 0.62);
  const white = rgb('#fff3ee');
  const stops = floorEdge.stops(14, period / 10);
  lace.sweep(floorEdge, stops, 4, (s, j) => {
    const scallop = Math.abs(Math.sin((s / period) * Math.PI));
    return { e: [-(0.72 + 0.17 * Math.sqrt(scallop)), -0.5, -0.2, 0][j], y: [-0.035, -0.022, -0.012, -0.004][j] };
  }, white);
  const laceMat = patch(toon({ gloss: 0, rimStrength: 0 }), 'lace', (sh) => {
    sh.uniforms.uPeriod = { value: period };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSide; varying vec2 vSide;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSide = aSide;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSide; uniform float uPeriod;')
      .replace('#include <map_fragment>', `
        float u = fract(vSide.x / uPeriod) - .5, v = 1. - vSide.y;       // v: 0 at the floor, 1 at the scallops
        float w = fwidth(v) + 1e-4;
        vec3 hole = vec3(.95, .55, .72);
        float d = min(length(vec2(u * .62, (v - .74) * .85)) - .10, length(vec2((abs(u) - .5) * .62, (v - .5) * .85)) - .055);
        d = min(d, length(vec2((abs(u) - .25) * .62, (v - .28) * .85)) - .035);
        diffuseColor.rgb = mix(hole, diffuseColor.rgb, smoothstep(-w, w, d));
        diffuseColor.rgb = mix(diffuseColor.rgb, hole, .55 * smoothstep(.02 + w, .02, abs(v - .08)));`);
  });
  const laceMesh = new THREE.Mesh(lace.build(), laceMat);
  laceMesh.receiveShadow = true;

  const plate = new MeshBuilder();
  const rim = frameCurve(maze, 2.35, 2.1);
  const china = rgb('#ffd0e0'), rose = rgb('#ffeaf0'), gold = rgb('#ffd98a');
  const st = rim.stops(16, 2);
  const rows = [
    { e: 1.1, y: -0.75, c: rose }, { e: 0.35, y: -0.42, c: rose }, { e: 0.02, y: -0.14, c: mixRgb(china, rose, 0.4) }, { e: 0, y: -0.02, c: gold },
    { e: 0.05, y: 0.015, c: gold }, { e: 0.1, y: 0, c: gold }, { e: 0.105, y: 0, c: china }, { e: 0.34, y: -0.055, c: china }, { e: 0.35, y: -0.056, c: rose },
    { e: 0.4, y: -0.06, c: rose }, { e: 0.41, y: -0.06, c: china }, { e: 1.15, y: -0.07, c: china },
  ];
  const last = plate.sweep(rim, st, rows.length, (_s, j) => rows[j], china);
  plate.cap({ start: last, n: st.length }, [], china);
  const plateMesh = new THREE.Mesh(plate.build(), toon({ vertexColors: true, gloss: 0, rimStrength: 0.15 }));
  plateMesh.receiveShadow = true;
  for (const o of [laceMesh, plateMesh]) { o.layers.set(LAYER_NO_MIRROR); group.add(o); }
  if (kit.quality !== 'low') {
    const ink = new THREE.Mesh(plateMesh.geometry, outlineMaterial(INK, 0.02));
    ink.layers.set(LAYER_NO_MIRROR);
    group.add(ink);
  }
}

/** Whipped cream, strawberries and macarons around the plate, as on a party cake. */
function garnish(kit: ArenaKit): void {
  const { maze, group, random } = kit;
  const path = frameCurve(maze, 1.72, 1.6);
  const n = Math.round(path.length / 0.62);
  const swirl = new THREE.LatheGeometry([[0.001, 0.36], [0.03, 0.33], [0.075, 0.25], [0.13, 0.15], [0.17, 0.06], [0.165, 0], [0.001, 0]].reverse().map(([x, y]) => new THREE.Vector2(x, y)), 24);
  const p = swirl.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), r = Math.hypot(x, z) * (1 + 0.17 * Math.cos(a * 6 + y * 15));
    p.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
  }
  swirl.computeVertexNormals();
  const berry = merge([
    part(new THREE.LatheGeometry([[0.001, 0], [0.05, 0.02], [0.1, 0.09], [0.115, 0.15], [0.085, 0.2], [0.001, 0.215]].map(([x, y]) => new THREE.Vector2(x, y)), 18), '#ff4660'),
    ...[0, 1, 2, 3, 4].map((k) => part(new THREE.SphereGeometry(0.045, 8, 6).scale(1.2, 0.25, 0.5).translate(0.045, 0.212, 0).rotateY(k * 1.257), '#6cc26a')),
  ]).rotateX(Math.PI).translate(0, 0.21, 0);
  const kinds = [
    { g: part(swirl, '#fff8f2'), at: [] as number[], tints: ['#ffffff', '#ffe3ee', '#e6f4ff'], every: (i: number) => i % 3 !== 1 },
    { g: berry, at: [] as number[], tints: ['#ffffff'], every: (i: number) => i % 6 === 1 },
    { g: macaron(), at: [] as number[], tints: ['#ffb3d4', '#a9e6d3', '#c9b6f7', '#ffdf9e'], every: (i: number) => i % 6 === 4 },
  ];
  // a gap at every tunnel mouth keeps the archways clear
  const c = { x: 0, z: 0, nx: 0, nz: 0 };
  for (let i = 0; i < n; i++) {
    path.at((i / n) * path.length, c);
    if (maze.tunnels.some((row) => Math.abs(c.z - row) < 1.0 && Math.abs(c.nx) > 0.9)) continue;
    kinds.find((k) => k.every(i))!.at.push(i);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), color = new THREE.Color();
  for (const k of kinds) {
    const mesh = new THREE.InstancedMesh(k.g, toon({ vertexColors: true, gloss: 0.35, emissive: '#7a3450', emissiveIntensity: 0.5 }), k.at.length);
    k.at.forEach((i, j) => {
      path.at((i / n) * path.length, c);
      m.compose(new THREE.Vector3(c.x, -0.055, c.z), q.setFromEuler(e.set(0, random() * 6.28, 0)), new THREE.Vector3().setScalar(1.15 + random() * 0.25));
      mesh.setMatrixAt(j, m);
      mesh.setColorAt(j, color.set(k.tints[j % k.tints.length]));
    });
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.layers.set(LAYER_NO_MIRROR);
    group.add(mesh);
  }
}
