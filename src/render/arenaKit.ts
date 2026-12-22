// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the theme builders get to work with, what they give back, and a few parts that several of them use. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Theme } from '../core/themes';
import { Tile, type Maze, type Quality } from '../core/types';
import { clock, patch } from './arenaShared';
import type { Islands } from './arenaShape';
import { disposeTree, toon } from './toon';

export interface ArenaKit {
  maze: Maze;
  theme: Theme;
  quality: Quality;
  isl: Islands;
  /** 0 or 1 per wall island. */
  tone: Uint8Array;
  random: () => number;
  group: THREE.Group;
  /** About `perCell` random spots on every wall cell, at least `inside` away from the edge of the wall. */
  scatter(perCell: number, inside: number): { x: number; z: number; island: number }[];
}

export interface Dressing {
  wallTop: number;
  wallInset: number;
  /** How far the tiles go beyond the outer wall, and the radius of their corners. */
  floorMargin: number;
  floorRadius: number;
}

export function scatterer(maze: Maze, isl: Islands, random: () => number): ArenaKit['scatter'] {
  const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < maze.w && y < maze.h && maze.tiles[y * maze.w + x] === Tile.Wall;
  return (perCell, inside) => {
    const out: { x: number; z: number; island: number }[] = [];
    const pad = 0.15 + inside;
    for (let y = 0; y < maze.h; y++) for (let x = 0; x < maze.w; x++) {
      if (!wall(x, y)) continue;
      const w = wall(x - 1, y), e = wall(x + 1, y), n = wall(x, y - 1), s = wall(x, y + 1);
      const count = Math.floor(perCell + random());
      for (let k = 0; k < count; k++) {
        const u = random() - 0.5, v = random() - 0.5;
        if ((!w && u < pad - 0.5) || (!e && u > 0.5 - pad) || (!n && v < pad - 0.5) || (!s && v > 0.5 - pad)) continue;
        // inner corners: the diagonal cell is open, so keep off its rounded edge
        const cx = u < 0 ? x - 1 : x + 1, cy = v < 0 ? y - 1 : y + 1;
        if (!wall(cx, cy) && 0.5 - Math.abs(u) < pad && 0.5 - Math.abs(v) < pad) continue;
        out.push({ x: x + u, z: y + v, island: isl.label[y * maze.w + x] });
      }
    }
    return out;
  };
}

// ------------------------------------------------------------------------------------------- parts

/** A coloured piece of a merged model. Colours may go above 1 for things that glow. */
export function part(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, glow = 1): THREE.BufferGeometry {
  const c = new THREE.Color(color).multiplyScalar(glow), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
export const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(parts)!;

/** White shells with a cream filling, to be tinted per instance. */
export const macaron = (): THREE.BufferGeometry => merge([
  part(new THREE.SphereGeometry(0.17, 20, 10).scale(1, 0.42, 1).translate(0, 0.15, 0), '#ffffff'),
  part(new THREE.CylinderGeometry(0.155, 0.155, 0.05, 20).translate(0, 0.105, 0), '#fff2dc'),
  part(new THREE.SphereGeometry(0.17, 20, 10).scale(1, 0.42, 1).translate(0, 0.06, 0), '#ffffff'),
]);

/** A round paper lantern of radius 1. */
export function lanternPaper(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 20, 14);
  const p = g.getAttribute('position'), a = new Float32Array(p.count * 3);
  const hot = new THREE.Color('#fff2c4').multiplyScalar(1.35), warm = new THREE.Color('#ff9a4a').multiplyScalar(1.05), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const rib = Math.abs(Math.sin(y * 9.5)) < 0.25 ? 0.82 : 1;
    c.copy(hot).lerp(warm, Math.pow(Math.abs(y + 0.1), 1.4)).multiplyScalar(rib);
    a.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Candy stripes for bars and arches, turning slowly with the music. */
export function candyMaterial(a: string, b: string, repeat: number): THREE.Material {
  return patch(toon({ gloss: 0.6 }), 'candy', (sh) => {
    sh.uniforms.uCandyA = { value: new THREE.Color(a) };
    sh.uniforms.uCandyB = { value: new THREE.Color(b) };
    sh.uniforms.uRepeat = { value: repeat };
    sh.uniforms.uTime = clock.time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vCandy;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCandy = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vCandy; uniform vec3 uCandyA, uCandyB; uniform float uRepeat, uTime;')
      .replace('#include <map_fragment>', `
        float st = abs(fract(vCandy.x * uRepeat + vCandy.y + uTime * .05) - .5) * 2.; float sw = fwidth(st);
        diffuseColor.rgb = mix(uCandyA, uCandyB, smoothstep(.5 - sw, .5 + sw, st));`);
  });
}

/** Takes a built world out of the scene and frees its GPU memory, instance buffers included. */
export function release(root: THREE.Object3D): void {
  root.removeFromParent();
  root.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
  disposeTree(root);
}
