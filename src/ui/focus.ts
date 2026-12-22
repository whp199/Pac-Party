// SPDX-License-Identifier: AGPL-3.0-or-later
/** Moving a focus around a page with four directions. */

export interface Box { left: number; top: number; right: number; bottom: number }
export type Step = 'up' | 'down' | 'left' | 'right';

/** Distance between two spans on a line, 0 when they overlap. */
const gap = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, b0 - a1, a0 - b1);

/**
 * The box to go to from box `from`, or -1. Prefers what lies straight ahead. At the edge it comes in
 * again on the other side, but only in the same row or column.
 */
export function pickNext(boxes: readonly Box[], from: number, step: Step): number {
  const f = boxes[from];
  if (!f) return boxes.length ? 0 : -1;
  const flat = step === 'left' || step === 'right';
  const sign = step === 'right' || step === 'down' ? 1 : -1;
  const mid = (b: Box, x: boolean): number => (x ? b.left + b.right : b.top + b.bottom) / 2;
  let best = -1;
  let bestCost = Infinity;
  let around = -1;
  let far = 0;
  boxes.forEach((b, i) => {
    if (i === from) return;
    const ahead = (mid(b, flat) - mid(f, flat)) * sign;
    const beside = flat ? gap(f.top, f.bottom, b.top, b.bottom) : gap(f.left, f.right, b.left, b.right);
    // under a wide button the first of two small ones is meant: compare the near edges too
    const off = Math.min(Math.abs(mid(b, !flat) - mid(f, !flat)), Math.abs(flat ? b.top - f.top : b.left - f.left));
    // the focused one stands out a little and may overlap its neighbour; anything more is beside, not ahead
    const slack = 0.35 * Math.min(flat ? f.right - f.left : f.bottom - f.top, flat ? b.right - b.left : b.bottom - b.top);
    const room = sign > 0 ? (flat ? b.left - f.right : b.top - f.bottom) : (flat ? f.left - b.right : f.top - b.bottom);
    if (ahead > 1 && room > -slack) {
      const cost = Math.max(0, room) + beside * 3 + off * 0.3;
      if (cost < bestCost) { bestCost = cost; best = i; }
    } else if (beside === 0 && -ahead > far) {
      far = -ahead;
      around = i;
    }
  });
  return best >= 0 ? best : around;
}
