// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { pickNext, type Box, type Step } from '../src/ui/focus';
import { GAME_VERSION, REPO } from '../src/ui/pages';
import { Picks } from '../src/ui/select';
import about from '../package.json';

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });

describe('focus movement', () => {
  // the title page: three wide buttons, then two rows of two, then the wide link to the project
  const title = [box(50, 0, 340, 60), box(50, 80, 340, 60), box(50, 160, 340, 60), box(50, 240, 160, 40), box(230, 240, 160, 40), box(50, 300, 160, 40), box(230, 300, 160, 40), box(50, 370, 340, 40)];
  const walk = (from: number, ...steps: Step[]): number => steps.reduce((at, s) => pickNext(title, at, s), from);

  it('goes down through a menu into the first of two columns', () => {
    expect(walk(0, 'down')).toBe(1);
    expect(walk(0, 'down', 'down', 'down')).toBe(3);
    expect(walk(3, 'right')).toBe(4);
    expect(walk(4, 'down')).toBe(6);
    expect(walk(6, 'left', 'up', 'up')).toBe(2);
    expect(walk(5, 'down')).toBe(7);
    expect(walk(6, 'down')).toBe(7);
  });

  it('is not thrown off by the focused button standing out a little', () => {
    const shifted = title.map((b, i) => (i === 2 ? box(48, 157, 360, 66) : b));
    expect(pickNext(shifted, 2, 'down')).toBe(3);
  });

  it('comes in again on the other side', () => {
    expect(walk(0, 'up')).toBe(7);
    expect(walk(7, 'down')).toBe(0);
    expect(walk(3, 'left')).toBe(4);
    expect(walk(1, 'left')).toBe(-1);
  });

  it('follows a zigzag trail across cards', () => {
    const nodes = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => box(i * 90 + (i > 3 ? 40 : 0), i % 2 ? 0 : 60, 56, 56));
    for (let i = 0; i < 7; i++) expect(pickNext(nodes, i, 'right')).toBe(i + 1);
    for (let i = 7; i > 0; i--) expect(pickNext(nodes, i, 'left')).toBe(i - 1);
  });

  it('starts somewhere and survives an empty page', () => {
    expect(pickNext(title, -1, 'down')).toBe(0);
    expect(pickNext([], -1, 'down')).toBe(-1);
    expect(pickNext([box(0, 0, 10, 10)], 0, 'left')).toBe(-1);
  });
});

describe('the title page', () => {
  it('shows the version and the address the package has', () => {
    expect(GAME_VERSION).toBe(about.version);
    expect(REPO).toBe(about.homepage);
  });
});

describe('choosing chibis', () => {
  it('walks round the row alone', () => {
    const p = new Picks(8, 0, 1);
    expect(p.move(0, 1)).toBe(true);
    expect(p.at[0]).toBe(1);
    p.move(0, -2);
    expect(p.at[0]).toBe(7);
    expect(p.move(1, 1)).toBe(false);
    p.ready[0] = true;
    expect(p.done).toBe(true);
    expect(p.move(0, 1)).toBe(false);
  });

  it('never puts two players on the same chibi', () => {
    const p = new Picks(8, 3, 3);
    p.at[0] = 4;
    p.join();
    expect(p.at).toEqual([4, 5]);
    p.move(0, 1);
    expect(p.at).toEqual([6, 5]);
    p.move(1, 1);
    expect(p.at).toEqual([6, 7]);
    expect(p.point(0, 7)).toBe(false);
    p.ready[0] = true;
    expect(p.done).toBe(false);
    p.ready[1] = true;
    expect(p.done).toBe(true);
  });

  it('takes back one step at a time', () => {
    const p = new Picks(8, 0, 1);
    p.join();
    p.ready[0] = p.ready[1] = true;
    expect(p.undo(1)).toBe(true);
    expect(p.ready).toEqual([true, false]);
    expect(p.undo(0)).toBe(true);
    expect(p.undo(1)).toBe(true);
    expect(p.joined).toBe(false);
    expect(p.undo(0)).toBe(false);
  });

  it('takes back what the other one chose before it sends her away', () => {
    const p = new Picks(8, 0, 1);
    p.join();
    p.ready[1] = true;
    expect(p.undo(0)).toBe(true);
    expect([p.joined, p.ready[1]]).toEqual([true, false]);
    p.undo(0);
    expect(p.joined).toBe(false);
  });
});
