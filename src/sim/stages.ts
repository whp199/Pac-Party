// SPDX-License-Identifier: AGPL-3.0-or-later
/** What is played: the twelve stages of the tour, the endless party and the cozy one. */
import { Pellet, THEME_IDS, type Maze, type StageTuning, type ThemeId } from '../core/types';
import { generateMaze, parseMaze } from './maze';
import { TOUR_MAZES } from './mazes';
import { mixSeed } from './rng';

export interface StageDef {
  /** Key for saved stars and scores. */
  id: string;
  /** 0, 1 or 2. */
  world: number;
  /** Tour: place within the world, 0 to 3. Endless: number of the maze, from 0. */
  index: number;
  name: string;
  theme: ThemeId;
  maze: Maze;
  tuning: StageTuning;
}

/** Cells per second. The later worlds are a little brisker for everybody. */
const PLAYER_SPEED: readonly number[] = [4.8, 5.1, 5.4];

/** Gloomy speed as a share of the player's, gloomies, cake seconds, friends, scatter and chase seconds. */
type Recipe = [pace: number, gloomies: number, cakeTime: number, friends: number, waves: number[]];

/**
 * Friends are a shield as well as a multiplier, so what makes the late stages hard is above all that
 * fewer of them are about: one more or less is worth 25 to 40 points of clear rate in the last stage. That
 * one has two again because its maze is much harder than the one before. Clear rates of the casual bot
 * (tests/balance.mjs): all of the first nine stages, then about 90, 80 and 65 of a hundred.
 */
const TOUR_RECIPES: readonly Recipe[] = [
  [0.70, 2, 8.0, 3, [8, 14, 8, 14, 8, 18, 6]],
  [0.73, 2, 7.6, 4, [8, 15, 8, 15, 8, 18, 6]],
  [0.76, 3, 7.2, 4, [8, 16, 8, 16, 7, 20, 6]],
  [0.78, 3, 6.9, 4, [8, 17, 7, 17, 7, 20, 5]],
  [0.80, 3, 6.6, 3, [7, 18, 7, 18, 6, 22, 5]],
  [0.83, 4, 6.2, 3, [7, 18, 7, 20, 6, 22, 5]],
  [0.85, 4, 5.8, 3, [7, 19, 6, 20, 6, 24, 5]],
  [0.87, 4, 5.5, 3, [6, 20, 6, 20, 5, 24, 4]],
  [0.89, 4, 5.2, 2, [6, 22, 5, 22, 5, 26, 4]],
  [0.91, 4, 5.1, 1, [6, 22, 5, 22, 5, 26, 4]],
  [0.92, 4, 5.0, 1, [6, 22, 5, 22, 5, 26, 4]],
  [0.95, 4, 4.2, 2, [4, 40, 3]],
];

const tuning = (world: number, [pace, gloomies, cakeTime, friends, waves]: Recipe): StageTuning => ({
  playerSpeed: PLAYER_SPEED[world]!, gloomySpeed: PLAYER_SPEED[world]! * pace, gloomies, cakeTime, friends, waves,
});

export const TOUR: StageDef[] = TOUR_MAZES.map((def, i) => {
  const world = Math.floor(i / 4);
  return { id: `${world + 1}-${(i % 4) + 1}`, world, index: i % 4, name: def.name, theme: THEME_IDS[world]!, maze: parseMaze(def), tuning: tuning(world, TOUR_RECIPES[i]!) };
});

const sweets = (m: Maze): number => m.pellets.reduce((n, p) => n + (p === Pellet.None ? 0 : 1), 0);

/** Maze n = 0, 1, 2 ... of an endless party. The world changes every second maze. */
export function endlessStage(n: number, seed: number): StageDef {
  // the further the party goes, the more sweets: the fullest of several mazes
  let maze = generateMaze(mixSeed(seed, n));
  for (let k = 1; k <= Math.min(5, Math.floor(n / 2)); k++) {
    const other = generateMaze(mixSeed(seed, n + 1000 * k));
    if (sweets(other) > sweets(maze)) maze = other;
  }
  const world = Math.floor(n / 2) % THEME_IDS.length;
  // from 0 towards 1; from the seventeenth maze on gloomies are a touch faster than chibis
  const heat = 1 - Math.exp(-n / 8);
  return {
    id: 'endless', world, index: n, name: maze.name, theme: THEME_IDS[world]!, maze,
    tuning: tuning(1, [
      0.76 + 0.28 * heat,
      n < 1 ? 3 : 4,
      7 - 4.5 * heat,
      // from the thirteenth maze on nobody comes along, so that even a careful party ends one day
      Math.max(0, 4 - Math.floor(n / 3)),
      [8 - 3 * heat, 16 + 6 * heat, 7 - 2 * heat, 18 + 6 * heat, 6 - 2 * heat, 22 + 6 * heat, 5 - 2 * heat],
    ]),
  };
}

/** No gloomies and all the time in the world. */
export function cozyStage(theme: ThemeId, seed: number): StageDef {
  const maze = generateMaze(mixSeed(seed, 0xc02));
  return {
    id: `cozy-${theme}`, world: THEME_IDS.indexOf(theme), index: 0, name: maze.name, theme, maze,
    tuning: { playerSpeed: 4.6, gloomySpeed: 0, gloomies: 0, cakeTime: 6, friends: 7, waves: [] },
  };
}
