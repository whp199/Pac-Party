// SPDX-License-Identifier: AGPL-3.0-or-later
/** The cake stand on which the chosen chibis dance behind the character select screen. */
import * as THREE from 'three';
import { ChibiActor } from './actors';
import { THEMES } from './core/themes';
import type { BeatInfo, CharId, Quality } from './core/types';
import { disposeTree, addOutline, toon } from './render/toon';
import { createSky } from './render/sky';
import type { Arena } from './render/arena';

const SPACING = 1.2;
const RADIUS = 1.75;

/** Icing that covers the top of the cake and runs down its side in uneven drops. */
function icingShape(): THREE.BufferGeometry {
  const around = 192;
  const drop = (a: number): number => {
    const k = (a / (Math.PI * 2)) * 17;
    const i = Math.floor(k) % 17;
    const long = 0.13 + 0.24 * Math.abs(Math.sin(i * 2.4 + 1));
    return 0.1 + long * Math.sin((k - Math.floor(k)) * Math.PI) ** 0.7;
  };
  const at: number[] = [];
  const index: number[] = [];
  const steps = 14;
  for (let j = 0; j <= around; j++) {
    const a = (j / around) * Math.PI * 2;
    const d = drop(a % (Math.PI * 2));
    for (let i = 0; i <= steps; i++) {
      // flat top, round shoulder, side, round lip
      let r = 0;
      let y = 0;
      if (i < 3) r = ((RADIUS - 0.06) * i) / 3;
      else if (i < 8) { const q = ((i - 3) / 4) * (Math.PI / 2); r = RADIUS - 0.06 + 0.1 * Math.sin(q); y = -0.1 * (1 - Math.cos(q)); }
      else if (i < 11) { r = RADIUS + 0.04; y = -0.1 - d * ((i - 7) / 3) + 0.03 * ((i - 7) / 3); }
      else { const q = ((i - 10) / 4) * (Math.PI / 2); r = RADIUS + 0.04 - 0.06 * (1 - Math.cos(q)); y = -0.07 - d - 0.04 * Math.sin(q); }
      at.push(Math.cos(a) * r, y, Math.sin(a) * r);
      if (j < around && i < steps) { const p = j * (steps + 1) + i; index.push(p, p + steps + 1, p + 1, p + 1, p + steps + 1, p + steps + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export class Showcase {
  readonly root = new THREE.Group();
  readonly focus: THREE.Vector3[] = [new THREE.Vector3()];
  private readonly actors = new Map<CharId, ChibiActor>();
  private readonly stand = new THREE.Group();
  private readonly sky: Arena;
  private shown: CharId[] = [];
  private t = 0;
  private sincePick = 0;

  constructor(quality: Quality) {
    this.sky = createSky(THEMES.pastel_bakery, quality);
    const icing = toon({ color: '#ffb6d3', gloss: 0.55, rimStrength: 0, side: THREE.DoubleSide });   // seen almost from the side, all of it would be rim
    const sponge = toon({ color: '#ffe3bd', gloss: 0.1 });
    const jam = toon({ color: '#ff7fae', gloss: 0.5 });
    const cream = toon({ color: '#fff6ee', gloss: 0.5 });
    const top = new THREE.Mesh(icingShape(), icing);
    top.receiveShadow = true;
    addOutline(top, '#5a2a4c', 0.018);
    const layer = (y: number, h: number, r: number, m: THREE.Material): THREE.Mesh => {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 96), m);
      l.position.y = y;
      return l;
    };
    const pearls = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 18, 12), cream, 36);
    const m = new THREE.Matrix4();
    for (let i = 0; i < pearls.count; i++) {
      const a = (i / pearls.count) * Math.PI * 2;
      pearls.setMatrixAt(i, m.makeTranslation(Math.cos(a) * (RADIUS - 0.13), 0.045, Math.sin(a) * (RADIUS - 0.13)));
    }
    const plate = layer(-1.02, 0.07, RADIUS + 0.55, toon({ color: '#fff0e4', gloss: 0.5, rimStrength: 0 }));
    addOutline(plate, '#5a2a4c', 0.02);
    this.stand.add(top, pearls, layer(-0.24, 0.44, RADIUS - 0.03, sponge), layer(-0.5, 0.1, RADIUS - 0.01, jam), layer(-0.77, 0.44, RADIUS - 0.03, sponge), plate);
    this.root.add(this.stand, this.sky.root);
  }

  show(ids: CharId[]): void {
    this.shown = ids;
    this.sincePick = 0;
    this.focus.length = Math.max(1, ids.length);
    ids.forEach((id, i) => {
      let a = this.actors.get(id);
      if (!a) {
        a = new ChibiActor(id, i + 1, -0.08);
        this.actors.set(id, a);
        this.root.add(a.root);
      }
      const x = (i - (ids.length - 1) / 2) * SPACING;
      a.in.x = x;
      a.in.z = 0;
      a.bump(-5);
      (this.focus[i] ??= new THREE.Vector3()).set(x, 0, 0);
    });
    for (const [id, a] of this.actors) a.in.visible = ids.includes(id);
  }

  update(dt: number, beat: BeatInfo): void {
    this.t += dt;
    this.sincePick += dt;
    this.stand.rotation.y = this.t * 0.12;
    for (const id of this.shown) {
      const { in: n } = this.actors.get(id)!;
      n.yaw = Math.sin(this.t * 0.9) * 0.42 + Math.max(0, 1 - this.sincePick * 1.6) * Math.PI * 2;
      n.dance = 0.8;
      n.expr = this.sincePick < 1.4 ? 'happy' : id === 'gemma' ? 'smug' : 'idle';
      n.mouth = this.sincePick < 0.9 ? 0.75 * Math.abs(Math.sin(this.sincePick * 9)) : 0;
    }
    for (const a of this.actors.values()) a.update(this.t, dt, beat);
    this.sky.update(this.t, dt, beat, this.focus[0]!);
  }

  dispose(): void {
    for (const a of this.actors.values()) a.dispose();
    this.sky.dispose();
    disposeTree(this.stand);
    this.root.removeFromParent();
  }
}
