// SPDX-License-Identifier: AGPL-3.0-or-later
/** A plain coloured body with a friendly face: stands in for a character that has no model of its own. */
import { ROSTER } from '../../core/roster';
import type { CharId } from '../../core/types';
import type { ChibiSpec } from './kit';
import { BodyPainter } from './cloth';

export function plainSpec(id: CharId): ChibiSpec {
  const { accent, accent2 } = ROSTER[id];
  return {
    skin: '#fff3ec', skinShade: '#f0c8bc', ink: '#2a1c3a', rim: accent2,
    face: {
      eye: { top: '#2a1c3a', mid: accent, low: '#ffffff', pupil: '#1c1428' },
      lash: '#2a1c3a', lashTip: '#7a4058', brow: '#4a3a5a', blush: '#ffa9b8', mouth: '#7c4452', tongue: '#ff8a9c',
    },
    cloth(p) { p.between(BodyPainter.around([[0, -30], [60, -6], [180, 4]]), null, accent); },
    parts(b) {
      b.scalp((az) => (Math.abs(az) < 60 ? 32 : -8), { color: accent });
      b.arms({ sleeve: { color: accent }, hand: { color: '#fff3ec' } });
      b.feet({ leg: { color: '#fff3ec' }, shoe: { color: accent2 } });
    },
  };
}
