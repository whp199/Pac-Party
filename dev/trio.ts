// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Contact sheet of one or more chibis: every angle that matters in one picture.
 *   id=neon,mini,kimi   sheet=turn (all round, standing and running) | face (expressions) | play (game camera) | hug | run (eight moments)
 *   behind=gemma   adds a friend who trots 0.85 cells behind, as in the party line
 *   theme=pastel_bakery|neon_arcade|tea_garden   t=seconds   cols=n
 */
import * as THREE from 'three';
import { THEMES } from '../src/core/themes';
import { EXPRS, REST_POSE, type CharId, type ChibiPose, type ThemeId } from '../src/core/types';
import { createChibi } from '../src/render/chibi';
import { triangleCount } from '../src/render/chibi/kit';

declare global { interface Window { __ready: boolean } }
window.__ready = false;
const q = new URLSearchParams(location.search);
const ids = (q.get('id') ?? 'neon,mini,kimi').split(',') as CharId[];
const theme = THEMES[(q.get('theme') as ThemeId) ?? 'pastel_bakery'];
const pastel = theme.id === 'pastel_bakery';
const time = Number(q.get('t') ?? 0.4);

interface Shot { yaw: number; pose?: Partial<ChibiPose>; cam: 'eye' | 'play'; zoom: number; aim?: number }
const eye = (yaw: number, pose: Partial<ChibiPose> = {}, zoom = 1, aim = 0.5): Shot => ({ yaw, pose, cam: 'eye', zoom, aim });
const play = (yaw: number, pose: Partial<ChibiPose> = {}, zoom = 1): Shot => ({ yaw, pose, cam: 'play', zoom });
const trot = { run: 1, hop: 0.03 };
const SHEETS: Record<string, Shot[]> = {
  turn: [
    eye(0), eye(45), eye(90), eye(180),
    eye(-45, { mouth: 0.7 }), eye(0, { mouth: 1, expr: 'happy' }), eye(90, trot, 0.8), eye(150, trot, 0.8),
  ],
  face: EXPRS.map((expr) => eye(0, { expr }, 1.5, 0.52)),
  play: [
    play(0), play(90, trot), play(180, trot), play(-90, { ...trot, mouth: 0.7 }), play(0, { ...trot, mouth: 0.7 }),
    play(0, {}, 0.36), play(90, trot, 0.36), play(180, trot, 0.36), play(-90, { ...trot, mouth: 0.7 }, 0.36), play(180, {}, 0.36),
  ],
  run: Array.from({ length: 8 }, (_, i) => ({ ...eye([90, 140, 0, -40][i % 4], { ...trot, t: 0.7 + i * 0.37, mouth: i % 2 ? 0.6 : 0 }, 0.75), cam: i < 4 ? 'eye' : 'play' })),
  hug: [eye(0, { hug: 1, expr: 'hug' }), eye(60, { hug: 1, expr: 'hug' }), eye(-90, { hug: 1, expr: 'hug' }), eye(0, { squash: 0.8 }), eye(0, { squash: -0.8, mouth: 0.4 }), eye(0, { lean: 0.3, run: 1 })],
};
const shots = SHEETS[q.get('sheet') ?? 'turn'];

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.setScissorTest(true);
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(pastel ? '#d9c2ec' : theme.sky.mid);
scene.add(new THREE.HemisphereLight(theme.ambientSky, theme.ambientGround, 1.5));
const sun = new THREE.DirectionalLight(theme.light, pastel ? 2.2 : 1.5);
sun.position.set(-3, 7, 4.5);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
scene.add(sun);
const tiles = document.createElement('canvas');
tiles.width = tiles.height = 2;
const tc = tiles.getContext('2d')!;
tc.fillStyle = theme.floorA; tc.fillRect(0, 0, 2, 2); tc.fillStyle = theme.floorB; tc.fillRect(0, 0, 1, 1); tc.fillRect(1, 1, 1, 1);
const tt = new THREE.CanvasTexture(tiles);
tt.magFilter = THREE.NearestFilter; tt.colorSpace = THREE.SRGBColorSpace; tt.wrapS = tt.wrapT = THREE.RepeatWrapping; tt.repeat.set(20, 20);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshLambertMaterial({ map: tt }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const camera = new THREE.PerspectiveCamera();
const all = ids.length * shots.length;
const cols = Number(q.get('cols') ?? (ids.length > 1 ? shots.length : Math.ceil(shots.length / 2)));
const rows = Math.ceil(all / cols), w = innerWidth / cols, h = innerHeight / rows;
const tilt = new THREE.Group();
scene.add(tilt);
{
  const friend = q.has('behind') ? createChibi(q.get('behind') as CharId) : null;
  if (friend) tilt.add(friend.root);
  ids.forEach((id, k) => {
    const c = createChibi(id);
    tilt.add(c.root);
    shots.forEach((s, j) => {
      const i = k * shots.length + j;
      c.setPose({ ...REST_POSE, t: time, ...s.pose });
      c.root.rotation.y = (s.yaw * Math.PI) / 180;
      if (friend) {
        friend.setPose({ ...REST_POSE, t: time, ...s.pose, mouth: 0 });
        friend.root.rotation.y = c.root.rotation.y;
        friend.root.position.set(-0.85 * Math.sin(c.root.rotation.y), 0, -0.85 * Math.cos(c.root.rotation.y));
      }
      const top = s.cam === 'play';
      tilt.rotation.x = top ? -(20 * Math.PI) / 180 : 0;
      const el = ((top ? 55 : 8) * Math.PI) / 180, d = (top ? 5 : 4.2) / s.zoom, y = top ? 0.4 : (s.aim ?? 0.5);
      camera.fov = 18; camera.aspect = w / h; camera.near = 0.1; camera.far = 80;
      camera.updateProjectionMatrix();
      camera.position.set(0, y + Math.sin(el) * d, Math.cos(el) * d);
      camera.lookAt(0, y, 0);
      const x = (i % cols) * w, yy = innerHeight - (Math.floor(i / cols) + 1) * h;
      renderer.setViewport(x, yy, w, h);
      renderer.setScissor(x, yy, w, h);
      // the first draw with new materials now and then lacks a mesh, see chibi.ts
      for (let n = 0; n < 2; n++) renderer.render(scene, camera);
    });
    c.dispose();
  });
}
console.log('triangles', ids.map((id) => `${id} ${triangleCount(id)}`).join(', '));
window.__ready = true;
