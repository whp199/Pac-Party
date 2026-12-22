// SPDX-License-Identifier: AGPL-3.0-or-later
/** The maze as a place: floor, walls, finials, the gloomies' nook, tunnel mouths and the edge of the world. */
import * as THREE from 'three';
import type { Theme } from '../core/themes';
import { Tile, type BeatInfo, type Maze, type Quality, type ThemeId } from '../core/types';
import { dressBakery } from './arenaBakery';
import { addFinials, addNook, addTunnels } from './arenaDetails';
import { createFloor } from './arenaFloor';
import { dressGarden } from './arenaGarden';
import { release, scatterer, type ArenaKit, type Dressing } from './arenaKit';
import { dressNeon } from './arenaNeon';
import { clock, mirror } from './arenaShared';
import { traceIslands, twoTone } from './arenaShape';
import { rng } from './toon';

export interface Arena {
  root: THREE.Object3D;
  update(t: number, dt: number, beat: BeatInfo, focus: THREE.Vector3): void;
  dispose(): void;
}

const DRESS: Record<ThemeId, (kit: ArenaKit) => Dressing> = {
  pastel_bakery: dressBakery,
  neon_arcade: dressNeon,
  tea_garden: dressGarden,
};

export function createArena(maze: Maze, theme: Theme, quality: Quality): Arena {
  const group = new THREE.Group();
  group.name = 'arena';
  const isl = traceIslands(maze.w, maze.h, (x, y) => maze.tiles[y * maze.w + x] === Tile.Wall);
  const tone = twoTone(isl, maze.w, maze.h);
  const random = rng(maze.w * 7919 + maze.h * 131 + isl.count);
  const kit: ArenaKit = { maze, theme, quality, isl, tone, random, group, scatter: scatterer(maze, isl, random) };
  const look = DRESS[theme.id](kit);
  const lights = addFinials(kit, look);
  addNook(kit, look);
  addTunnels(kit);
  group.add(createFloor(kit, look, lights));
  mirror.users++;
  let alive = true;
  return {
    root: group,
    update(_t, _dt, beat) { clock.kick.value = beat.kick; },
    dispose() {
      if (!alive) return;
      alive = false;
      mirror.users--;
      release(group);
    },
  };
}
