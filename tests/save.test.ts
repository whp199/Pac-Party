// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAR_IDS } from '../src/core/types';
import { SAVE_KEY, freshSave, loadSave, readSave, stageOpen, storeSave } from '../src/ui/save';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  });
});

describe('saved games', () => {
  it('starts fresh and survives a round trip', () => {
    expect(loadSave()).toEqual(freshSave());
    const s = freshSave();
    s.settings.camera = 'classic';
    s.settings.music = 0.35;
    s.stars['bakery-1'] = [true, false, true];
    s.best['bakery-1'] = 12340;
    s.endlessBest = { score: 99000, mazes: 7, char: 'claude' };
    s.lastChars = ['claude', 'chonk'];
    s.hugs.kimi = 12;
    s.seenHelp = true;
    storeSave(s);
    expect(loadSave()).toEqual(s);
    expect(JSON.parse(store.get(SAVE_KEY)!).version).toBe(1);
  });

  it.each(['', '{', 'null', '42', '"x"', '[]', '{"settings":null}', '{"stars":7,"best":[],"hugs":"no","lastChars":{}}'])('survives %s', (text) => {
    store.set(SAVE_KEY, text);
    expect(loadSave()).toEqual(freshSave());
  });

  it('keeps what is good and repairs the rest', () => {
    const s = readSave({
      version: 99,
      settings: { master: 7, music: Number.NaN, sfx: -1, quality: 'ultra', camera: 'classic', shake: 'yes', flashes: false },
      stars: { a: [true, 1, null], b: 'x', c: [] },
      best: { a: 100.7, b: -5, c: '9' },
      endlessBest: { score: 500, mazes: 'many', char: 'nobody' },
      lastChars: ['inky', 'inky', 'nobody', 'mini', 'gemma'],
      hugs: { inky: 3, mini: null },
      seenHelp: 1,
    });
    expect(s.settings).toEqual({ master: 1, music: 0.8, sfx: 0, quality: 'high', camera: 'classic', shake: true, flashes: false, fullscreen: false });
    expect(s.stars).toEqual({ a: [true, false, false], c: [false, false, false] });
    expect(s.best).toEqual({ a: 100 });
    expect(s.endlessBest).toEqual({ score: 500, mazes: 0, char: 'gemma' });
    expect(s.lastChars).toEqual(['inky', 'mini']);
    expect(Object.keys(s.hugs)).toEqual([...CHAR_IDS]);
    expect(s.hugs.inky).toBe(3);
    expect(s.seenHelp).toBe(false);
  });

  it('does not mind a storage that refuses', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('no'); }, setItem() { throw new Error('full'); } });
    expect(loadSave()).toEqual(freshSave());
    expect(() => storeSave(freshSave())).not.toThrow();
  });

  it('opens a stage when the one before it has its first star', () => {
    const s = freshSave();
    const ids = ['one', 'two', 'three'];
    expect([0, 1, 2].map((n) => stageOpen(s, ids, n))).toEqual([true, false, false]);
    s.stars.one = [false, true, true];
    expect(stageOpen(s, ids, 1)).toBe(false);
    s.stars.one = [true, false, false];
    expect([0, 1, 2].map((n) => stageOpen(s, ids, n))).toEqual([true, true, false]);
  });
});
