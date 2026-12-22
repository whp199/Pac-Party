// SPDX-License-Identifier: AGPL-3.0-or-later
// Preview of stage, arena, sky and camera.
//   ?theme=pastel_bakery|neon_arcade|tea_garden &quality=low|medium|high &mode=close|classic|cinema|showcase
//   &maze=0..11 (tour stage) or gen (generated) &x= &y= focus cell &p2=x,y second focus &hug=0..1 &t= seconds to run first
//   &cover=0..0.5 share of the picture that a panel covers on the left
//   &walk=1 moves the first ball about &beat=0 switches the beat off &sky=0 &arena=0
import * as THREE from 'three';
import { THEMES } from '../src/core/themes';
import { SILENT_BEAT, THEME_IDS, Tile, type BeatInfo, type Maze, type Quality, type ThemeId } from '../src/core/types';
import { createArena } from '../src/render/arena';
import { CameraRig, type CameraMode } from '../src/render/cameraRig';
import { createSky } from '../src/render/sky';
import { addBlob, Stage } from '../src/render/stage';
import { addOutline, toon } from '../src/render/toon';
import { parseMaze } from '../src/sim/maze';

declare global { interface Window { __ready: boolean; lab: Record<string, unknown> } }
window.__ready = false;
const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => Number(q.get(k) ?? d);

const ROWS = [
  '###################',
  '#o.......#.......o#',
  '#.##.###.#.###.##.#',
  '#.................#',
  '#.##.#.#####.#.##.#',
  '#....#...#...#....#',
  '####.###.#.###.####',
  '####.#.......#.####',
  '####.#.##-##.#.####',
  '    ...#GGG#...    ',
  '####.#.#####.#.####',
  '####.#...T...#.####',
  '####.#.#####.#.####',
  '#........#........#',
  '#.##.###.#.###.##.#',
  '#..#.....P.....#..#',
  '##.#.#.#####.#.#.##',
  '#....#...#...#....#',
  '#.######.#.######.#',
  '#o...............o#',
  '###################',
];

async function pickMaze(): Promise<Maze> {
  const want = q.get('maze');
  // looked up at run time: this page also works while the simulation is still being written
  const sim = import.meta.glob<Record<string, unknown>>(['../src/sim/maze.ts', '../src/sim/stages.ts']);
  if (want === 'gen') return ((await sim['../src/sim/maze.ts']()).generateMaze as (seed: number) => Maze)(num('seed', 5));
  if (want !== null) return ((await sim['../src/sim/stages.ts']()).TOUR as { maze: Maze }[])[Number(want)].maze;
  return parseMaze({ id: 'dev', name: 'dev', rows: ROWS });
}

const theme = THEMES[(q.get('theme') as ThemeId | null) ?? THEME_IDS[0]];
const quality = (q.get('quality') as Quality | null) ?? 'high';
const mode = (q.get('mode') as CameraMode | null) ?? 'close';
const maze = await pickMaze();

const stage = new Stage(document.getElementById('c') as HTMLCanvasElement, quality);
stage.setTheme(theme);
stage.resize(innerWidth, innerHeight, devicePixelRatio);
addEventListener('resize', () => stage.resize(innerWidth, innerHeight, devicePixelRatio));
const rig = new CameraRig(stage.camera);
rig.setMaze(maze.w, maze.h);
rig.mode = mode;
rig.coverLeft = num('cover', 0);

const t0 = performance.now();
const arena = q.get('arena') === '0' ? null : createArena(maze, theme, quality);
const sky = q.get('sky') === '0' ? null : createSky(theme, quality);
const built = performance.now() - t0;
if (arena) stage.scene.add(arena.root);
if (sky) stage.scene.add(sky.root);

const showcase = mode === 'showcase';
const fx = num('x', maze.starts[0].x), fy = num('y', maze.starts[0].y);
const ballGeometry = new THREE.SphereGeometry(0.42, 40, 28);
const ball = (color: string, x: number, z: number) => {
  const m = new THREE.Mesh(ballGeometry, toon({ color }));
  m.position.set(x, 0.42, z);
  m.castShadow = m.receiveShadow = true;
  addOutline(m);
  addBlob(m);
  stage.scene.add(m);
  return m;
};
const colors = ['#5ecbff', '#ff7a26', '#fff3ec', '#26324d', '#3976f5', '#a56bff', '#e08a64', '#ff5d6c', '#4fd8e8'];
const spots = showcase ? [{ x: -0.65, y: 0 }, { x: 0.65, y: 0 }]
  : [{ x: fx, y: fy }, { x: fx - 1, y: fy }, { x: fx + 2, y: fy }, ...maze.friendSpots, ...maze.nook];
const balls = spots.map((c, i) => ball(colors[i % colors.length], c.x, c.y));

const focus = showcase ? balls.map((b) => new THREE.Vector3(b.position.x, 0, 0)) : [new THREE.Vector3(fx, 0, fy)];
const p2 = q.get('p2')?.split(',').map(Number);
if (p2) focus.push(new THREE.Vector3(p2[0], 0, p2[1]));
const hugAt = new THREE.Vector3(fx - 0.5, 0.42, fy);

const beat: BeatInfo = { ...SILENT_BEAT, playing: q.get('beat') !== '0' };
let t = 0;
const dir = { x: 1, y: 0 };
const open = (x: number, y: number) => x >= 0 && x < maze.w && y >= 0 && y < maze.h && maze.tiles[y * maze.w + x] === Tile.Floor;
const cell = { x: fx, y: fy };
let along = 0;
function walk(dt: number): void {
  along += dt * 5;
  while (along >= 1) {
    along -= 1;
    cell.x += dir.x; cell.y += dir.y;
    const left = { x: dir.y, y: -dir.x }, right = { x: -dir.y, y: dir.x };
    const options = [left, right, dir].filter((d) => open(cell.x + d.x, cell.y + d.y));
    const n = options[Math.floor(Math.abs(Math.sin(cell.x * 12.9 + cell.y * 78.2 + t)) * options.length)] ?? { x: -dir.x, y: -dir.y };
    dir.x = n.x; dir.y = n.y;
  }
  balls[0].position.set(cell.x + dir.x * along, 0.42, cell.y + dir.y * along);
  focus[0].set(balls[0].position.x, 0, balls[0].position.z);
}

function step(dt: number): void {
  t += dt;
  if (q.get('walk') === '1' && open(cell.x + dir.x, cell.y + dir.y)) walk(dt);
  beat.beat = t * 2; beat.phase = beat.beat % 1;
  beat.kick = beat.playing ? Math.exp(-beat.phase * 5) : 0;
  arena?.update(t, dt, beat, focus[0]);
  sky?.update(t, dt, beat, focus[0]);
  rig.update(dt, stage.camera.aspect, focus, num('hug', 0), hugAt);
}
step(0);
rig.snap();
for (let i = 0; i < num('t', 0) * 60; i++) step(1 / 60);
stage.render(1 / 60);

/** Average milliseconds per frame with the GPU drained, for comparing settings on one machine. */
function measure(frames: number): { ms: number; calls: number; triangles: number; geometries: number; textures: number; built: number } {
  const gl = stage.renderer.getContext();
  const px = new Uint8Array(4);
  const start = performance.now();
  for (let i = 0; i < frames; i++) { step(1 / 60); stage.render(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  const { info } = stage.renderer;
  return { ms: +((performance.now() - start) / frames).toFixed(2), calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures, built: +built.toFixed(0) };
}
window.lab = { stage, rig, measure, step, THREE, arena, sky, focus };

let last = performance.now();
stage.renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  step(dt);
  stage.render(dt);
  window.__ready = true;
});
