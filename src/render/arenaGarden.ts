// SPDX-License-Identifier: AGPL-3.0-or-later
/** Moonlit Patisserie: clipped hedges with blossoms and a ribbon, on a stone terrace in a lily pond. */
import * as THREE from 'three';
import { frameCurve } from './arenaFloor';
import type { ArenaKit, Dressing } from './arenaKit';
import { LAYER_NO_MIRROR, patch } from './arenaShared';
import { curvesByIsland, MeshBuilder, mixRgb, rgb, sweepSolid, type CurvePoint, type RGB } from './arenaShape';
import { pen, toon } from './toon';

const INSET = 0.16;
const TOP = 0.55;

/** Cheap smooth noise for bumps, about -1..1. */
const bump = (x: number, y: number, z: number): number =>
  (Math.sin(x * 9.1 + Math.sin(z * 5.3) * 1.7) + Math.sin(z * 8.3 + Math.sin(y * 11 + x * 4.1) * 1.9) + Math.sin(y * 13 + x * 6.7 - z * 7.9)) / 3;

/** A tuft of pointed leaves around the origin, opening towards +Y. */
function leafTuft(leaves: number, length: number, width: number, droop: number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + (i % 2) * 0.35, c = Math.cos(a), s = Math.sin(a);
    const len = length * (i % 2 ? 0.8 : 1);
    const put = (r: number, side: number, y: number) => { pos.push(c * r - s * side, y, s * r + c * side); nor.push(c * 0.45, 0.85, s * 0.45); };
    const k = pos.length / 3;
    put(0, 0, 0.01); put(len * 0.45, width, 0.028); put(len * 0.45, -width, 0.028); put(len, 0, -droop);
    idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** A seamless carpet of small leaves, as light and shade only (0.5 = unchanged). */
function leafTexture(random: () => number): THREE.CanvasTexture {
  const size = 512, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = pen(canvas);
  c.fillStyle = '#3a3a3a';
  c.fillRect(0, 0, size, size);
  const count = 900;
  for (let i = 0; i < count; i++) {
    const x = random() * size, y = random() * size, a = random() * 6.283, len = 20 + random() * 13, w = len * 0.42;
    // later leaves lie on top and catch more light
    const v = 62 + 92 * (i / count) + random() * 34;
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      if (x + ox < -40 || x + ox > size + 40 || y + oy < -40 || y + oy > size + 40) continue;
      c.save();
      c.translate(x + ox, y + oy);
      c.rotate(a);
      const g = c.createLinearGradient(0, -w, 0, w);
      g.addColorStop(0, `rgb(${v + 26},${v + 26},${v + 26})`); g.addColorStop(0.49, `rgb(${v + 10},${v + 10},${v + 10})`); g.addColorStop(0.51, `rgb(${v - 14},${v - 14},${v - 14})`); g.addColorStop(1, `rgb(${v - 4},${v - 4},${v - 4})`);
      c.fillStyle = g;
      c.strokeStyle = `rgba(20,20,20,.35)`;
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(-len, 0); c.bezierCurveTo(-len * 0.4, -w * 1.25, len * 0.5, -w, len, 0); c.bezierCurveTo(len * 0.5, w, -len * 0.4, w * 1.25, -len, 0);
      c.fill(); c.stroke();
      c.restore();
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Five round petals and a yellow heart, lying flat, facing +Y. */
function blossom(petal: string, heart: string): THREE.BufferGeometry {
  const b = new MeshBuilder();
  const p = rgb(petal), deep = mixRgb(p, rgb('#ff6fa0'), 0.35), h = rgb(heart);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const at = (r: number, side: number, y: number, col: RGB) => b.vertex(c * r - s * side, y, s * r + c * side, col);
    const o = at(0.004, 0, 0.012, deep), l = at(0.045, 0.03, 0.02, p), r = at(0.045, -0.03, 0.02, p), tl = at(0.072, 0.02, 0.014, p), tr = at(0.072, -0.02, 0.014, p);
    b.index.push(o, l, r, l, tl, r, tl, tr, r);
  }
  const k = b.vertex(0, 0.03, 0, h);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.vertex(Math.cos(a) * 0.017, 0.022, Math.sin(a) * 0.017, h); }
  for (let i = 0; i < 6; i++) b.index.push(k, k + 1 + ((i + 1) % 6), k + 1 + i);
  return b.build();
}

export function dressGarden(kit: ArenaKit): Dressing {
  const { theme, isl, tone, random, group, quality } = kit;
  const low = quality === 'low';
  const curves = curvesByIsland(isl, INSET, 0.29, 0.16);
  const deep = rgb('#17503f');
  const green: RGB[] = [rgb(theme.wallSideA), rgb(theme.wallSideB)];
  const light = rgb(theme.wallTop);

  const hedge = new MeshBuilder();
  const rows = [{ e: 0.035, y: 0 }, { e: 0, y: 0.1 }, { e: -0.012, y: 0.26 }, { e: 0, y: 0.41 }, { e: 0.04, y: 0.5 }, { e: 0.12, y: TOP - 0.02 }];
  const p: CurvePoint = { x: 0, z: 0, nx: 0, nz: 0 };
  sweepSolid(hedge, curves, (c) => c.stops(5, low ? 0.24 : 0.12), rows.length, (c, s, j) => {
    c.at(s, p);
    const r = rows[j], n = bump(p.x, r.y * 2, p.z);
    const c0 = mixRgb(deep, mixRgb(green[tone[c.island]], light, 0.35), Math.min(1, 0.1 + r.y * 1.9));
    return { e: r.e - n * 0.022, y: r.y + (j > 2 ? n * 0.014 : 0), c: mixRgb(c0, n > 0 ? light : deep, Math.abs(n) * 0.35) };
  }, (i) => green[tone[i]], (i) => mixRgb(green[tone[i]], light, 0.45));
  const carpet = leafTexture(random);
  const hedgeMat = patch(toon({ vertexColors: true, gloss: 0, rimStrength: 0.08, rim: '#9fd8ff' }), 'hedge', (sh) => {
    sh.uniforms.uLeaves = { value: carpet };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSide; varying vec2 vLeaf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = aSide.y > 1.5 || aSide.y > .75 ? position.xz : vec2(position.x + position.z, position.y * 1.15 + .3);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLeaf; uniform sampler2D uLeaves;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= .35 + 1.75 * texture2D(uLeaves, vLeaf * .62).r;');
  });
  hedgeMat.addEventListener('dispose', () => carpet.dispose());
  const hedges = new THREE.Mesh(hedge.build(), hedgeMat);
  hedges.castShadow = hedges.receiveShadow = true;
  group.add(hedges);

  // leaves: a carpet on the lid, a looser scatter down the sides
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3();
  const color = new THREE.Color();
  const greens = ['#56b87e', '#6cc98a', '#46a874', '#8ad898', '#4fae7c'].map((c) => new THREE.Color(c));
  const lids = kit.scatter(low ? 5 : 11, 0.02);
  const sides: { x: number; y: number; z: number; nx: number; nz: number }[] = [];
  for (const cs of curves) for (const c of cs) {
    const count = Math.round(c.length * (low ? 2 : 5));
    for (let i = 0; i < count; i++) {
      c.at(random() * c.length, p);
      sides.push({ x: p.x, y: 0.08 + 0.42 * Math.pow(random(), 0.75), z: p.z, nx: p.nx, nz: p.nz });
    }
  }
  const leaves = new THREE.InstancedMesh(leafTuft(5, 0.085, 0.03, 0.02), toon({ gloss: 0, rimStrength: 0.05, side: THREE.DoubleSide }), lids.length + sides.length);
  let i = 0;
  for (const s of lids) {
    q.setFromAxisAngle(up, random() * 6.283);
    n.set((random() - 0.5) * 0.7, 1, (random() - 0.5) * 0.7).normalize();
    m.compose(v.set(s.x, TOP - 0.015 + random() * 0.03, s.z), q2.setFromUnitVectors(up, n).multiply(q), one.setScalar(0.8 + random() * 0.65));
    leaves.setMatrixAt(i, m);
    leaves.setColorAt(i++, color.copy(greens[(random() * greens.length) | 0]).multiplyScalar(0.88 + random() * 0.3));
  }
  for (const s of sides) {
    q.setFromAxisAngle(up, random() * 6.283);
    n.set(s.nx + (random() - 0.5) * 0.5, 0.25 + random() * 0.5, s.nz + (random() - 0.5) * 0.5).normalize();
    m.compose(v.set(s.x + s.nx * 0.012, s.y, s.z + s.nz * 0.012), q2.setFromUnitVectors(up, n).multiply(q), one.setScalar(0.65 + random() * 0.5));
    leaves.setMatrixAt(i, m);
    leaves.setColorAt(i++, color.copy(greens[(random() * greens.length) | 0]).multiplyScalar(0.42 + 0.95 * s.y));
  }
  leaves.receiveShadow = true;
  leaves.layers.set(LAYER_NO_MIRROR);
  group.add(leaves);

  // blossoms: pink on one kind of hedge, cream on the other, in loose groups
  const seeds = kit.scatter(low ? 1 : 2.6, 0.03).filter((s) => Math.sin(s.x * 1.9 + 1) + Math.sin(s.z * 2.3) > -0.35);
  for (const k of [0, 1]) {
    const mine = seeds.filter((s) => tone[s.island] === k);
    const f = new THREE.InstancedMesh(blossom(k ? '#fff0dc' : '#ffb6d2', k ? '#ffb84c' : '#ffe27a'), toon({ vertexColors: true, gloss: 0, rimStrength: 0, emissive: k ? '#4a3c30' : '#4c2038' }), mine.length);
    mine.forEach((s, j) => {
      q.setFromAxisAngle(up, random() * 6.283);
      n.set((random() - 0.5) * 0.6, 1, 0.25 + (random() - 0.5) * 0.5).normalize();
      m.compose(v.set(s.x, TOP + 0.03, s.z), q2.setFromUnitVectors(up, n).multiply(q), one.setScalar(1 + random() * 0.6));
      f.setMatrixAt(j, m);
    });
    group.add(f);
  }

  // ribbon around the shoulder of the hedge; its inner edge is tucked into the leaves
  const ribbon = new MeshBuilder();
  const silk: RGB[] = [rgb(theme.rimB), rgb(theme.rimA)];
  for (const cs of curves) for (const c of cs) {
    ribbon.sweep(c, c.stops(5, 0.25), 6, (s, j) => {
      const w = Math.sin(s * 7) * 0.004;
      return [{ e: -0.012 + w, y: 0.425 }, { e: -0.046 + w, y: 0.445 }, { e: -0.03 + w, y: 0.522 }, { e: 0.02 + w, y: 0.555 }, { e: 0.066 + w, y: 0.55 }, { e: 0.092 + w, y: 0.49 }][j];
    }, silk[tone[c.island]]);
  }
  const silkMat = toon({ vertexColors: true, gloss: 0.25, rimStrength: 0.15, emissive: '#6a5646', emissiveIntensity: 0.6 });
  group.add(new THREE.Mesh(ribbon.build(), silkMat));

  addBank(kit);
  return { wallTop: TOP, wallInset: INSET, floorMargin: 0.8, floorRadius: 1.1 };
}

/** Moss, boulders and grass between the terrace and the water. */
function addBank(kit: ArenaKit): void {
  const { maze, random, group, quality } = kit;
  const edge = frameCurve(maze, 0.72, 1.05);
  const bank = new MeshBuilder();
  const moss = rgb('#3f8a58'), dark = rgb('#24443f'), wet = rgb('#1b2f3a');
  const p: CurvePoint = { x: 0, z: 0, nx: 0, nz: 0 };
  const rows = [{ e: -0.75, y: -0.5, c: wet }, { e: -0.55, y: -0.26, c: dark }, { e: -0.42, y: -0.08, c: moss }, { e: -0.24, y: 0.035, c: mixRgb(moss, rgb('#7cc47c'), 0.45) }, { e: -0.08, y: 0.045, c: moss }, { e: 0.06, y: -0.005, c: dark }];
  bank.sweep(edge, edge.stops(10, 0.2), rows.length, (s, j) => {
    edge.at(s, p);
    const r = rows[j], w = Math.sin(s * 1.9) * 0.09 + Math.sin(s * 4.3 + 1) * 0.05 + Math.sin(s * 9.7) * 0.02;
    return { e: r.e - (j < 4 ? w : w * 0.3), y: r.y + (j > 0 && j < 5 ? bump(p.x, j * 0.3, p.z) * 0.03 : 0), c: r.c };
  }, moss);
  const bankMesh = new THREE.Mesh(bank.build(), toon({ vertexColors: true, gloss: 0, rimStrength: 0.08 }));
  bankMesh.receiveShadow = true;

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s3 = new THREE.Vector3(), c = new THREE.Color();
  const place = (mesh: THREE.InstancedMesh, i: number, off: number, y: number, scale: () => THREE.Vector3, tint: (c: THREE.Color) => void) => {
    edge.at(random() * edge.length, p);
    m.compose(v.set(p.x + p.nx * off, y, p.z + p.nz * off), q.setFromEuler(e.set((random() - 0.5) * 0.4, random() * 6.283, (random() - 0.5) * 0.4)), scale());
    mesh.setMatrixAt(i, m); tint(c); mesh.setColorAt(i, c);
  };
  const count = quality === 'low' ? 50 : 110;
  const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.2, 1), toon({ gloss: 0.05, rimStrength: 0.12 }), count);
  for (let i = 0; i < count; i++) {
    const big = random() < 0.18;
    place(rocks, i, 0.35 + random() * 0.42, -0.14, () => { const k = (big ? 1.5 : 0.6) + random() * 0.5; return s3.set(k * 1.25, k * 0.75, k); }, (k) => k.set('#7d9198').lerp(new THREE.Color('#4d6a6a'), random()));
  }
  const grass = new THREE.InstancedMesh(leafTuft(7, 0.12, 0.018, -0.16), toon({ gloss: 0, rimStrength: 0, side: THREE.DoubleSide }), count * 3);
  for (let i = 0; i < count * 3; i++) place(grass, i, 0.02 + random() * 0.4, 0.02, () => s3.setScalar(0.7 + random() * 0.9), (k) => k.set('#4fa565').lerp(new THREE.Color('#9ad47c'), random() * 0.8));
  for (const o of [bankMesh, rocks, grass]) { o.layers.set(LAYER_NO_MIRROR); group.add(o); }
}
