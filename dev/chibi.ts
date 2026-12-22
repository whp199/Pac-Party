// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Preview of the chibis.
 *   id=gemma | all | a,b    expr=idle ... | all      mouth, run, hug, squash, lean, hop, flash = numbers
 *   yaw=degrees             view=front|play|back|side  theme=pastel_bakery|neon_arcade|tea_garden
 *   t=seconds (fixed)       anim=1 (moves)           mouths=1 (a strip of openings)
 *   yaws=1 (turntable)      pair=1 (two hugging)     portrait=1 (stickers)   zoom=1.0
 */
import * as THREE from 'three';
import { CHAR_IDS, EXPRS, REST_POSE, type CharId, type ChibiPose, type Expr, type ThemeId } from '../src/core/types';
import { THEMES } from '../src/core/themes';
import { createChibi, renderPortrait } from '../src/render/chibi';
import { triangleCount } from '../src/render/chibi/kit';

declare global { interface Window { __ready: boolean } }
window.__ready = false;
const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const ids = q.get('id') === 'all' || !q.has('id') ? [...CHAR_IDS] : (q.get('id')!.split(',') as CharId[]);
const theme = THEMES[(q.get('theme') as ThemeId) ?? 'pastel_bakery'];
const view = q.get('view') ?? 'front';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(devicePixelRatio);
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);

const base: ChibiPose = {
  ...REST_POSE, t: num('t', 0.4), mouth: num('mouth', 0), expr: (q.get('expr') as Expr) ?? 'idle', run: num('run', 0), hug: num('hug', 0),
  squash: num('squash', 0), lean: num('lean', 0), hop: num('hop', 0), flash: num('flash', 0),
};
interface Item { id: CharId; pose: Partial<ChibiPose>; yaw: number; x?: number }
let items: Item[] = [];
const yaw = num('yaw', view === 'back' ? 180 : view === 'side' ? 90 : 0);
if (q.get('expr') === 'all') items = ids.flatMap((id) => EXPRS.map((expr) => ({ id, pose: { expr }, yaw })));
else if (q.has('mouths')) items = ids.flatMap((id) => [0, 0.1, 0.25, 0.45, 0.7, 1].map((mouth) => ({ id, pose: { mouth }, yaw })));
else if (q.has('yaws')) items = ids.flatMap((id) => [0, 45, 90, 135, 180, 270].map((y) => ({ id, pose: {}, yaw: y })));
else if (q.has('pair')) items = [{ id: ids[0], pose: { hug: 1, expr: 'hug' }, yaw: 72, x: -0.44 }, { id: ids[1] ?? ids[0], pose: { hug: 1, expr: 'hug' }, yaw: -72, x: 0.44 }];
else items = ids.map((id) => ({ id, pose: {}, yaw }));

if (q.has('portrait')) {
  const p = document.getElementById('p')!;
  p.hidden = false;
  const t0 = performance.now();
  for (const i of items) { const img = new Image(); img.src = renderPortrait(renderer, i.id, i.pose.expr ?? base.expr, num('size', 256)); p.append(img); }
  console.log('portraits', items.length, Math.round(performance.now() - t0), 'ms');
  window.__ready = true;
} else {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(theme.id === 'pastel_bakery' ? '#d9c2ec' : theme.sky.mid);
  scene.add(new THREE.HemisphereLight(theme.ambientSky, theme.ambientGround, 1.5));
  const sun = new THREE.DirectionalLight(theme.light, theme.id === 'pastel_bakery' ? 2.2 : 1.5);
  sun.position.set(-3, 7, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 5, bottom: -5 });
  scene.add(sun);
  const tiles = document.createElement('canvas'); tiles.width = tiles.height = 2;
  const tc = tiles.getContext('2d')!;
  tc.fillStyle = theme.floorA; tc.fillRect(0, 0, 2, 2); tc.fillStyle = theme.floorB; tc.fillRect(0, 0, 1, 1); tc.fillRect(1, 1, 1, 1);
  const tt = new THREE.CanvasTexture(tiles); tt.magFilter = THREE.NearestFilter; tt.colorSpace = THREE.SRGBColorSpace; tt.wrapS = tt.wrapT = THREE.RepeatWrapping; tt.repeat.set(20, 20);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshLambertMaterial({ map: tt }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(floor);

  const cols = Math.min(items.length, view === 'play' ? 9 : items.length > 6 ? Math.ceil(items.length / 2) : 6);
  const gap = view === 'play' ? 1.4 : 1.55;
  const t0 = performance.now();
  const chibis = items.map((it, i) => {
    const c = createChibi(it.id);
    const tilt = new THREE.Group();
    const row = Math.floor(i / cols), n = Math.min(cols, items.length - row * cols);
    tilt.position.set(it.x ?? ((i % cols) - (n - 1) / 2) * gap, 0, row * (view === 'play' ? 1.6 : 0));
    if (view !== 'play') tilt.position.y = -row * 1.5;
    if (view === 'play') tilt.rotation.x = -(20 * Math.PI) / 180;
    c.root.rotation.y = (it.yaw * Math.PI) / 180;
    tilt.add(c.root);
    scene.add(tilt);
    return { it, c };
  });
  console.log('built in', Math.round(performance.now() - t0), 'ms');
  const rows = Math.ceil(items.length / cols);
  floor.visible = view === 'play' || rows === 1;

  const camera = new THREE.PerspectiveCamera(view === 'play' ? 32 : 18, innerWidth / innerHeight, 0.1, 80);
  if (view === 'play') {
    // 13 cells across
    const d = 13 / 2 / (Math.tan((16 * Math.PI) / 180) * camera.aspect) / num('zoom', 1), a = (55 * Math.PI) / 180;
    camera.position.set(0, Math.sin(a) * d, Math.cos(a) * d + 0.4);
    camera.lookAt(0, 0.3, 0.4);
  } else {
    const wide = cols * gap, tall = rows * 1.5;
    const d = Math.max(tall / 2 / Math.tan((9 * Math.PI) / 180), wide / 2 / (Math.tan((9 * Math.PI) / 180) * camera.aspect)) / num('zoom', 1);
    const y = 0.55 - ((rows - 1) * 1.5) / 2, el = (num('el', 8) * Math.PI) / 180;
    camera.position.set(0, y + Math.sin(el) * d, Math.cos(el) * d);
    camera.lookAt(0, y, 0);
  }

  const pose: ChibiPose = { ...base };
  const draw = (t: number) => {
    for (const { it, c } of chibis) {
      Object.assign(pose, base, it.pose);
      if (q.has('anim')) {
        pose.t = t;
        pose.mouth = Math.max(0, Math.sin(t * 16)) * 0.9;
        pose.hop = Math.abs(Math.sin(t * 13)) * 0.04;
      }
      c.setPose(pose);
    }
    renderer.render(scene, camera);
  };
  draw(base.t);
  // on some drivers the first draw with new shaders now and then lacks a mesh: a still picture needs a second one
  draw(base.t);
  console.log('draw calls', renderer.info.render.calls, 'for', items.length, 'triangles', ids.map((id) => `${id} ${triangleCount(id)}`).join(', '));
  if (q.has('anim')) renderer.setAnimationLoop((ms) => draw(ms / 1000));
  window.__ready = true;
}
