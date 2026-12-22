// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the display leaves free for the words that pop up in the maze: they stay below `top`, measured from
 * 1 at the upper edge of the picture to -1 at the lower one. The display sets it, the effects read it.
 */
export const wordRoom = {
  /** The lower edge of the cake bar. */
  base: 0.69,
  /** The same, or lower while a banner is up. */
  top: 0.69,
};
