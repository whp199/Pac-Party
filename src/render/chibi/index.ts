// SPDX-License-Identifier: AGPL-3.0-or-later
import type { CharId } from '../../core/types';
import { buildChibi, type Chibi, type ChibiSpec } from './kit';
import { chonk } from './chonk';
import { claude } from './claude';
import { dipsy } from './dipsy';
import { gemma } from './gemma';
import { inky } from './inky';
import { kimi } from './kimi';
import { mini } from './mini';
import { neon } from './neon';

export type { Chibi, ChibiSpec } from './kit';
export { renderPortrait } from './portrait';

/** One entry per character; each lives in its own file. */
const SPECS: Record<CharId, ChibiSpec> = { gemma, neon, mini, dipsy, kimi, chonk, inky, claude };

/** A chibi stands on y = 0, has a body radius of 0.42 and looks along +Z at yaw 0. */
export function createChibi(id: CharId): Chibi {
  return buildChibi(id, SPECS[id]);
}
