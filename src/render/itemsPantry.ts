// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Things that show up in the middle of a game (treats, bubbles, light trails) need shaders the graphics
 * driver has not seen yet, and compiling them then costs a visible hitch. So one of each stands in every
 * stage, far too small to see, for the first frame. It stays around afterwards, hidden: while it lives
 * the renderer keeps the compiled shaders, even when the last treat has left.
 */
import * as THREE from 'three';
import { REST_POSE } from '../core/types';
import { createChibi } from './chibi/index';
import { createGloomy } from './gloomy';
import { createTreat } from './items';
import { treatShape, TREAT_KINDS } from './itemsModels';
import { createProp } from './props';
import { removeBlob } from './stage';

export interface Pantry {
  root: THREE.Group;
  /** Closes the door after the first picture. */
  update(): void;
  dispose(): void;
}

export function createPantry(more: readonly THREE.Object3D[]): Pantry {
  const root = new THREE.Group();
  root.name = 'pantry';
  TREAT_KINDS.forEach(treatShape);
  // Laggy and Oomi carry the only extras the others lack; the shortcake has a candle
  const models: { root: THREE.Object3D; dispose(): void }[] = [
    createTreat('shortcake'), createGloomy('laggy'), createGloomy('oomi'),
    createProp({ id: 0, kind: 'ink', x: 0, y: 0, dir: 0, char: 'inky', left: 1, total: 1 }),
    createProp({ id: 0, kind: 'trail', x: 0, y: 0, dir: 0, char: 'neon', left: 1, total: 1 }),
  ];
  // the inside of a mouth is only drawn once it opens; all characters share its shader
  const mouth = createChibi('claude');
  mouth.setPose({ ...REST_POSE, mouth: 1 });
  models.push(mouth);
  for (const m of models) {
    removeBlob(m.root);                                     // nobody is standing here
    root.add(m.root);
  }
  root.add(...more);
  root.scale.setScalar(1e-5);
  root.position.y = -1;
  root.traverse((o) => { o.visible = true; o.frustumCulled = false; });
  const last = root.children[root.children.length - 1]!;
  let seen = false;
  last.onAfterRender = () => { seen = true; };
  return {
    root,
    update() { if (seen) root.visible = false; },
    dispose() { for (const m of models) m.dispose(); },
  };
}
