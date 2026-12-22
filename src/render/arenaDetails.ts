// SPDX-License-Identifier: AGPL-3.0-or-later
/** Finials on wall ends, the gloomies' little house, and the archways at the tunnels. */
import * as THREE from 'three';
import { Tile, type Cell } from '../core/types';
import { candyMaterial, lanternPaper, merge, part, type ArenaKit, type Dressing } from './arenaKit';
import { clock, createGlows, LAYER_NO_MIRROR, patch, type GlowSpot } from './arenaShared';
import { curvesByIsland, MeshBuilder, mixRgb, rgb, sweepSolid, traceIslands } from './arenaShape';
import { addOutline, pen, toon } from './toon';

// ------------------------------------------------------------------------------------------ finials

/** Wall ends that stick out into the maze, mirrored pairs together, well spaced, at most `max`. */
function wallEnds(kit: ArenaKit, max: number): { x: number; z: number }[] {
  const { maze } = kit;
  const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < maze.w && y < maze.h && maze.tiles[y * maze.w + x] === Tile.Wall;
  const ends: { x: number; z: number }[] = [];
  for (let y = 1; y < maze.h - 1; y++) for (let x = 1; x < maze.w - 1; x++) {
    if (!wall(x, y)) continue;
    const l = wall(x - 1, y), r = wall(x + 1, y), u = wall(x, y - 1), d = wall(x, y + 1);
    if (+l + +r + +u + +d !== 1) continue;
    ends.push({ x: x + (l ? 0.14 : r ? -0.14 : 0), z: y + (u ? 0.14 : d ? -0.14 : 0) });
  }
  const cx = (maze.w - 1) / 2;
  const taken: { x: number; z: number }[] = [];
  const free = (p: { x: number; z: number }) => taken.every((t) => Math.hypot(t.x - p.x, t.z - p.z) > 3.4);
  // from the middle outwards: that is where the players look
  for (const p of ends.filter((e) => e.x <= cx).sort((a, b) => Math.abs(b.x - cx * 0.45) - Math.abs(a.x - cx * 0.45))) {
    if (taken.length >= max || !free(p)) continue;
    taken.push(p);
    const twin = ends.find((e) => Math.abs(e.x - (2 * cx - p.x)) < 0.05 && Math.abs(e.z - p.z) < 0.05);
    if (twin && twin !== p && free(twin)) taken.push(twin);
  }
  return taken;
}

function swirlTexture(a: string, b: string): THREE.CanvasTexture {
  const size = 256, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = pen(canvas);
  c.fillStyle = '#fff';
  c.fillRect(0, 0, size, size);
  c.translate(size / 2, size / 2);
  c.fillStyle = a;
  c.beginPath(); c.arc(0, 0, size * 0.49, 0, 7); c.fill();
  c.fillStyle = b;
  for (let k = 0; k < 4; k++) {
    c.beginPath();
    for (let i = 0; i <= 40; i++) { const r = (i / 40) * size * 0.5, t = k * Math.PI / 2 + r * 0.021; c.lineTo(Math.cos(t) * r, Math.sin(t) * r); }
    for (let i = 40; i >= 0; i--) { const r = (i / 40) * size * 0.5, t = k * Math.PI / 2 + r * 0.021 + Math.PI / 4; c.lineTo(Math.cos(t) * r, Math.sin(t) * r); }
    c.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function lollipop(): THREE.BufferGeometry {
  const uvTo = (g: THREE.BufferGeometry, f: (x: number, y: number) => [number, number]) => {
    const p = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, ...f(p.getX(i), p.getY(i)));
    return g;
  };
  const corner = (): [number, number] => [0.01, 0.01];
  const stick = part(uvTo(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 8).translate(0, 0.15, 0), corner), '#ffffff');
  const candy = part(uvTo(new THREE.SphereGeometry(0.17, 28, 16), (x, y) => [0.5 + x * 2.86, 0.5 + y * 2.86]).scale(1, 1, 0.42).rotateX(-0.62).translate(0, 0.41, 0), '#ffffff');
  const bow = [-1, 1].map((s) => part(uvTo(new THREE.SphereGeometry(0.036, 10, 8), corner).scale(1.3, 0.8, 0.6).rotateZ(s * 0.4).translate(s * 0.04, 0.2, 0.02), '#ffd75e'));
  return merge([stick, candy, ...bow]);
}

function placeAll(kit: ArenaKit, geometry: THREE.BufferGeometry, material: THREE.Material, at: { x: number; z: number }[], y: number, outline: boolean, shadow: boolean): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, at.length);
  const m = new THREE.Matrix4();
  at.forEach((p, i) => mesh.setMatrixAt(i, m.makeRotationY((kit.random() - 0.5) * 0.5).setPosition(p.x, y, p.z)));
  mesh.castShadow = shadow;
  kit.group.add(mesh);
  if (outline && kit.quality !== 'low') {
    // the shared ink material knows nothing of instances, so the hull is baked into one mesh
    const hull = merge(at.map((_, i) => { mesh.getMatrixAt(i, m); return geometry.clone().applyMatrix4(m); }));
    const ink = new THREE.Mesh(hull, new THREE.MeshBasicMaterial({ visible: false }));
    addOutline(ink, '#7a3f74', 0.012);
    kit.group.add(ink);
  }
  return mesh;
}

/** Returns the light that the finials throw on the floor. */
export function addFinials(kit: ArenaKit, look: Dressing): { x: number; z: number }[] {
  const { theme, group, quality } = kit;
  const at = wallEnds(kit, quality === 'low' ? 6 : 10);
  if (!at.length) return at;
  const y = look.wallTop, spots: GlowSpot[] = [];
  if (theme.id === 'pastel_bakery') {
    placeAll(kit, lollipop(), toon({ map: swirlTexture('#fff4f8', theme.finial), vertexColors: true, gloss: 0.6 }), at, y - 0.02, true, true);
    for (const p of at) spots.push({ x: p.x, y: y + 0.4, z: p.z, size: 1.1, color: theme.finialGlow, strength: 0.16 });
  } else if (theme.id === 'neon_arcade') {
    const post = merge([part(new THREE.CylinderGeometry(0.05, 0.075, 0.05, 14).translate(0, 0.02, 0), '#28306e'), part(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6).translate(0, 0.12, 0), '#5a68b8')]);
    placeAll(kit, post, toon({ vertexColors: true }), at, y, false, true);
    const orb = merge([part(new THREE.SphereGeometry(0.095, 20, 14).translate(0, 0.3, 0), theme.finialGlow, 1.15), part(new THREE.TorusGeometry(0.15, 0.012, 6, 28).rotateX(Math.PI / 2 - 0.3).translate(0, 0.3, 0), theme.finial, 1.5)]);
    placeAll(kit, orb, new THREE.MeshBasicMaterial({ vertexColors: true }), at, y, false, false);
    for (const p of at) spots.push({ x: p.x, y: y + 0.3, z: p.z, size: 1.2, color: theme.finialGlow, strength: 0.32 });
  } else {
    const wood = merge([
      part(new THREE.CylinderGeometry(0.018, 0.024, 0.2, 7).translate(0, 0.06, 0), '#6a4a3a'),
      part(new THREE.CylinderGeometry(0.06, 0.075, 0.03, 14).translate(0, 0.16, 0), '#4a3230'), part(new THREE.CylinderGeometry(0.045, 0.07, 0.035, 14).translate(0, 0.43, 0), '#4a3230'),
      part(new THREE.SphereGeometry(0.018, 8, 6).translate(0, 0.46, 0), '#d8a24c'),
    ]);
    placeAll(kit, wood, toon({ vertexColors: true, gloss: 0 }), at, y, true, true);
    placeAll(kit, lanternPaper().scale(0.135, 0.13, 0.135).translate(0, 0.295, 0), new THREE.MeshBasicMaterial({ vertexColors: true }), at, y, false, false);
    for (const p of at) spots.push({ x: p.x, y: y + 0.3, z: p.z, size: 1.7, color: theme.finialGlow, strength: 0.42 });
  }
  group.add(createGlows(spots, 0.35));
  return at;
}

// --------------------------------------------------------------------------------------------- nook

function heartShape(size: number): THREE.Shape {
  const s = new THREE.Shape(), k = size / 2;
  s.moveTo(0, -k);
  s.bezierCurveTo(-k * 1.5, -k * 0.1, -k * 1.15, k * 1.05, -k * 0.5, k * 0.95);
  s.bezierCurveTo(-k * 0.2, k * 0.9, 0, k * 0.65, 0, k * 0.45);
  s.bezierCurveTo(0, k * 0.65, k * 0.2, k * 0.9, k * 0.5, k * 0.95);
  s.bezierCurveTo(k * 1.15, k * 1.05, k * 1.5, -k * 0.1, 0, -k);
  return s;
}

const CUSHION = {
  pastel_bakery: { base: '#d9b8f5', seam: '#b48adf', button: '#fff0a8', glow: 0 },
  neon_arcade: { base: '#2a1c6e', seam: '#ff48cc', button: '#34e4ff', glow: 0.55 },
  tea_garden: { base: '#c9576b', seam: '#8f3450', button: '#ffd470', glow: 0 },
} as const;

/** A quilted cushion, a bar across the door, and a front with lit windows and a heart: somebody lives here. */
export function addNook(kit: ArenaKit, look: Dressing): void {
  const { maze, theme, group } = kit;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= maze.w || y >= maze.h ? Tile.Wall : maze.tiles[y * maze.w + x]);
  const rooms = traceIslands(maze.w, maze.h, (x, y) => at(x, y) === Tile.Nook);
  if (!rooms.count) return;

  const style = CUSHION[theme.id];
  const b = new MeshBuilder();
  const base = rgb(style.base), deep = mixRgb(base, rgb(style.seam), 0.6);
  const inset = -look.wallInset + 0.05;
  sweepSolid(b, curvesByIsland(rooms, inset, 0.26, 0.12), (c) => c.stops(6), 5, (_c, _s, j) => [
    { e: 0.03, y: 0, c: deep }, { e: 0, y: 0.02, c: deep }, { e: 0.015, y: 0.042 }, { e: 0.07, y: 0.055 }, { e: 0.14, y: 0.056 },
  ][j], () => base);
  const quilt = patch(toon({ vertexColors: true, gloss: 0, rimStrength: 0.1 }), 'quilt', (sh) => {
    Object.assign(sh.uniforms, { uSeam: { value: new THREE.Color(style.seam) }, uButton: { value: new THREE.Color(style.button) }, uGlow: { value: style.glow } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform vec3 uSeam, uButton; uniform float uGlow; float qSeam, qButton;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 q = mat2(.7071, -.7071, .7071, .7071) * vW.xz * 2.83;      // diamonds, two to a cell
        vec2 qf = abs(fract(q) - .5); float qw = fwidth(q.x) + .001;
        float puff = (1. - 2. * qf.x) * (1. - 2. * qf.y);
        qSeam = smoothstep(.5 - .035 - qw, .5, max(qf.x, qf.y));
        qButton = 1. - smoothstep(.10 - qw, .10 + qw, length(.5 - qf));
        diffuseColor.rgb *= .84 + .3 * sqrt(puff);
        diffuseColor.rgb = mix(diffuseColor.rgb, uSeam, qSeam * .75);
        diffuseColor.rgb = mix(diffuseColor.rgb, uButton, qButton);`)
      .replace('#include <opaque_fragment>', 'outgoingLight += (uSeam * qSeam * .7 + uButton * qButton) * uGlow;\n#include <opaque_fragment>');
  });
  const cushion = new THREE.Mesh(b.build(), quilt);
  cushion.receiveShadow = true;
  group.add(cushion);

  const doors: Cell[] = [];
  for (let y = 0; y < maze.h; y++) for (let x = 0; x < maze.w; x++) if (at(x, y) === Tile.Door) doors.push({ x, y });
  const long = 2 * (0.5 + look.wallInset) + 0.04;
  for (const d of doors) {
    const across = at(d.x - 1, d.y) === Tile.Wall;
    const bar = doorBar(kit, long);
    bar.position.set(d.x, 0, d.y);
    if (!across) bar.rotation.y = Math.PI / 2;
    group.add(bar);
  }

  // the front that the camera sees: the south side of the wall below the nook
  const xs = maze.nook.map((c) => c.x), south = Math.max(...maze.nook.map((c) => c.y)) + 1;
  const x0 = Math.min(...xs), x1 = Math.max(...xs), mid = (x0 + x1) / 2;
  if (at(Math.round(mid), south) !== Tile.Wall || at(Math.round(mid), south + 1) !== Tile.Floor) return;
  const z = south + 0.5 - look.wallInset;
  const frame = { pastel_bakery: '#fff6ee', neon_arcade: '#4a3ab0', tea_garden: '#5a3c30' }[theme.id];
  const solid: THREE.BufferGeometry[] = [], lit: THREE.BufferGeometry[] = [];
  const spots: GlowSpot[] = [];
  for (const dx of [-0.85, 0.85]) {
    const x = mid + dx;
    solid.push(part(new THREE.BoxGeometry(0.27, 0.25, 0.05).translate(x, 0.21, z), frame), part(new THREE.BoxGeometry(0.31, 0.03, 0.09).translate(x, 0.08, z + 0.01), frame));
    lit.push(part(new THREE.BoxGeometry(0.21, 0.19, 0.055).translate(x, 0.21, z + 0.002), '#ffd884', 1.15));
    solid.push(part(new THREE.BoxGeometry(0.022, 0.2, 0.06).translate(x, 0.21, z + 0.003), frame), part(new THREE.BoxGeometry(0.22, 0.022, 0.06).translate(x, 0.21, z + 0.003), frame));
    spots.push({ x, y: 0.2, z: z + 0.08, size: 0.9, color: '#ffc46a', strength: 0.3 });
  }
  const heart = new THREE.ExtrudeGeometry(heartShape(0.24), { depth: 0.03, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.018, bevelSegments: 3, curveSegments: 10 });
  lit.push(part(mergeable(heart.translate(mid, 0.23, z + 0.03)), '#ff6fae', 1.05));
  spots.push({ x: mid, y: 0.23, z: z + 0.1, size: 0.9, color: '#ff6fae', strength: 0.28 });
  const front = new THREE.Mesh(merge(solid), toon({ vertexColors: true, gloss: 0 }));
  if (kit.quality !== 'low') addOutline(front, '#6a3a6a', 0.008);
  group.add(front, new THREE.Mesh(merge(lit), new THREE.MeshBasicMaterial({ vertexColors: true })), createGlows(spots, 0.2));
}

/** Extruded shapes come without an index; the rest of the kit has one. */
function mergeable(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
  return g;
}

function doorBar(kit: ArenaKit, length: number): THREE.Object3D {
  const { theme } = kit;
  if (theme.id === 'neon_arcade') {
    const out = new THREE.Group();
    const beams = merge([0.07, 0.15].map((y) => part(new THREE.CylinderGeometry(0.018, 0.018, length, 8).rotateZ(Math.PI / 2).translate(0, y, 0), theme.rimB, 1.5)));
    const posts = merge([-1, 1].map((s) => part(new THREE.BoxGeometry(0.07, 0.22, 0.12).translate(s * length / 2, 0.11, 0), '#3a3f8e')));
    out.add(new THREE.Mesh(beams, new THREE.MeshBasicMaterial({ vertexColors: true })), new THREE.Mesh(posts, toon({ vertexColors: true })));
    return out;
  }
  if (theme.id === 'tea_garden') {
    const canes = [-0.07, 0, 0.07].flatMap((z, k) => {
      const tint = ['#a8c86a', '#bcd67c', '#98ba62'][k];
      return [part(new THREE.CylinderGeometry(0.032, 0.032, length, 10).rotateZ(Math.PI / 2).translate(0, 0.045 + (k === 1 ? 0.03 : 0), z), tint),
        ...[-0.42, -0.1, 0.22, 0.5].map((x) => part(new THREE.TorusGeometry(0.032, 0.008, 6, 12).rotateY(Math.PI / 2).translate(x + k * 0.05, 0.045 + (k === 1 ? 0.03 : 0), z), '#7a9a4a'))];
    });
    const rope = [-0.35, 0.35].map((x) => part(new THREE.TorusGeometry(0.075, 0.014, 6, 16).scale(0.62, 1, 1).rotateY(Math.PI / 2).translate(x, 0.055, 0), '#d8b27c'));
    const mesh = new THREE.Mesh(merge([...canes, ...rope]), toon({ vertexColors: true }));
    if (kit.quality !== 'low') addOutline(mesh, '#33482c', 0.008);
    mesh.receiveShadow = true;
    return mesh;
  }
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, length - 0.1, 8, 16).rotateZ(Math.PI / 2), barCandy());
  const uv = mesh.geometry.getAttribute('uv'), pos = mesh.geometry.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setX(i, pos.getX(i) * 0.4);
  mesh.position.y = 0.075;
  if (kit.quality !== 'low') addOutline(mesh, '#8d3f6a', 0.01);
  const holder = new THREE.Group();
  holder.add(mesh);
  return holder;
}
const barCandy = () => candyMaterial('#ffffff', '#ff5f9e', 12);

// ------------------------------------------------------------------------------------------ tunnels

/** An archway at every tunnel mouth, with a shimmering veil and arrows of light on the floor. */
export function addTunnels(kit: ArenaKit): void {
  const { maze, theme, group } = kit;
  if (!maze.tunnels.length) return;
  const arches: THREE.BufferGeometry[] = [], veils: THREE.BufferGeometry[] = [], knobs: THREE.BufferGeometry[] = [];
  const spots: GlowSpot[] = [];
  const R = 0.7, tall = 1.62;
  const { a, b, glow } = {
    pastel_bakery: { a: '#ffffff', b: '#6cc6f4', glow: '#ffd0ea' },
    neon_arcade: { a: theme.rimA, b: theme.rimB, glow: theme.rimA },
    tea_garden: { a: '#d8604c', b: '#b84a40', glow: '#ffd08a' },
  }[theme.id];
  for (const row of maze.tunnels) for (const side of [-1, 1]) {
    const x = side < 0 ? -0.56 : maze.w - 1 + 0.56;
    const arch = new THREE.TorusGeometry(R, 0.055, 10, 36, Math.PI).scale(1, tall / 1.05, 1).rotateY(Math.PI / 2).translate(x, 0, row);
    arches.push(part(arch, theme.id === 'neon_arcade' ? glow : '#ffffff', theme.id === 'neon_arcade' ? 1.25 : 1));
    const veil = new THREE.CircleGeometry(R, 28, 0, Math.PI).scale(1, tall / 1.05, 1).rotateY(Math.PI / 2).translate(x, 0, row);
    veils.push(part(veil, '#000000'));
    // floor strip: u runs outwards, v across
    const strip = new THREE.PlaneGeometry(1.0, 1.16).rotateX(-Math.PI / 2);
    if (side < 0) strip.rotateY(Math.PI);
    veils.push(part(strip.translate(x + side * 0.12, 0.022, row), '#ffffff'));
    for (const z of [-R, R]) knobs.push(part(new THREE.SphereGeometry(0.1, 16, 12).translate(x, 0.06, row + z), b));
    knobs.push(part(new THREE.SphereGeometry(0.085, 16, 12).translate(x, R * tall / 1.05 + 0.05, row), theme.finial));
    spots.push({ x, y: 0.5, z: row, size: 2.6, color: glow, strength: theme.id === 'neon_arcade' ? 0.3 : 0.16 });
  }
  const bow = new THREE.Mesh(merge(arches), theme.id === 'pastel_bakery' ? candyMaterial(a, b, 11) : theme.id === 'neon_arcade' ? new THREE.MeshBasicMaterial({ vertexColors: true }) : toon({ color: a, gloss: 0.2 }));
  bow.castShadow = theme.id !== 'neon_arcade';
  const balls = new THREE.Mesh(merge(knobs), toon({ vertexColors: true, gloss: 0.5 }));
  if (kit.quality !== 'low' && theme.id !== 'neon_arcade') { addOutline(bow, '#6a3a62', 0.012); addOutline(balls, '#6a3a62', 0.012); }
  const veilMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uGlow: { value: new THREE.Color(glow) }, uTime: clock.time, uKick: clock.kick, uPower: { value: theme.id === 'neon_arcade' ? 0.5 : 0.34 } },
    vertexShader: 'attribute vec3 color; varying vec2 vP; varying float vFloor; void main() { vP = uv; vFloor = color.r; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }',
    fragmentShader: `
      varying vec2 vP; varying float vFloor; uniform vec3 uGlow; uniform float uTime, uKick, uPower;
      void main() {
        float a;
        if (vFloor > .5) {
          float v = abs(vP.y - .5) * 2.;
          float arrow = fract(vP.x * 2.4 - v * .42 - uTime * .7), w = fwidth(vP.x * 2.4) + .02;
          a = smoothstep(.0, w * 2., arrow) * smoothstep(.42 + w, .42, arrow) * smoothstep(1., .75, v) * smoothstep(0., .25, vP.x) * smoothstep(1., .55, vP.x) * 1.3;
        } else {
          float r = length((vP - vec2(.5)) * 2.);
          a = .35 + .65 * smoothstep(.55, 1., r) + .2 * sin(r * 14. - uTime * 3.);
        }
        a *= uPower * (1. + .4 * uKick);
        gl_FragColor = vec4(uGlow * a, a);
        #include <colorspace_fragment>
      }`,
  });
  const veil = new THREE.Mesh(merge(veils), veilMat);
  veil.renderOrder = 4;
  veil.layers.set(LAYER_NO_MIRROR);
  group.add(bow, balls, veil, createGlows(spots, 0.3));
}
