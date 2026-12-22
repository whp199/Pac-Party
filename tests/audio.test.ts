// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { BeatMap, type BeatMapFile } from '../src/audio/beatmap';
import { AudioEngine } from '../src/audio/index';
import { THINK_RATE } from '../src/audio/music';
import { Playhead } from '../src/audio/playhead';
import { SFX_NAMES, Tuning } from '../src/audio/sfx';
import { SILENT_BEAT, type BeatInfo } from '../src/core/types';

const TRACKS = ['title', 'bakery', 'arcade', 'garden', 'cozy'] as const;
const FILES = import.meta.glob<BeatMapFile>('../public/music/*.json', { eager: true, import: 'default' });

/** Eight bars at 120 BPM: a kick on every bar, a snare on beat three, a breakdown in bars 2-3, a drop from bar 4 round to bar 1. */
const sample = (over: Partial<BeatMapFile> = {}): BeatMapFile => ({
  title: 'Test', key: 'C major', bpm: 120, bars: 8, loopStart: 0.25, loopEnd: 16.25,
  scale: { root: 0, mode: 'major', notes: [0, 2, 4, 7, 9] }, stepsPerBeat: 4,
  kick: 'f000000000000000'.repeat(8), snare: '00000000f0000000'.repeat(8), hat: '8080808080808080'.repeat(8),
  energy: Array.from({ length: 32 }, (_, i) => (i < 16 ? 20 : 80)),
  drops: [[0, 2], [4, 8]], breakdowns: [[2, 4]], ...over,
});
const at = (m: BeatMap, beat: number): BeatInfo => {
  const out = { ...SILENT_BEAT };
  m.read(beat, out);
  return out;
};

describe('beat map', () => {
  const m = new BeatMap(sample());

  it('tells beat, bar and phase', () => {
    const b = at(m, 13.25);
    expect(b.beat).toBe(13.25);
    expect(b.bar).toBe(3);
    expect(b.phase).toBeCloseTo(0.25);
  });

  it('lets hits fade and forgets them', () => {
    expect(at(m, 4).kick).toBe(1);
    expect(at(m, 4.05).kick).toBe(1);
    const later = at(m, 4.5).kick;
    expect(later).toBeGreaterThan(0.05);
    expect(later).toBeLessThan(0.2);
    expect(at(m, 6).kick).toBeLessThan(0.02);
    expect(at(m, 6).snare).toBe(1);
    expect(at(m, 5.99).snare).toBeLessThan(0.02);
  });

  it('repeats after the loop, while beat and bar count on', () => {
    for (const beat of [0.1, 7.3, 18.6, 31.95]) {
      const once = at(m, beat);
      const later = at(m, beat + 32 * 3);
      expect(later.kick).toBeCloseTo(once.kick, 5);
      expect(later.hat).toBeCloseTo(once.hat, 5);
      expect(later.energy).toBeCloseTo(once.energy, 5);
      expect(later.isDrop).toBe(once.isDrop);
      expect(later.bar).toBe(once.bar + 24);
    }
  });

  it('carries a hit at the end of the loop over into its start', () => {
    const late = new BeatMap(sample({ kick: '0'.repeat(127) + 'f' }));
    expect(at(late, 32.1).kick).toBeGreaterThan(0.2);
  });

  it('moves energy smoothly between beats and marks the form', () => {
    expect(at(m, 15.5).energy).toBeCloseTo(0.5);
    expect(at(m, 9).isBreakdown).toBe(true);
    expect(at(m, 9).isDrop).toBe(false);
    expect(at(m, 17).isDrop).toBe(true);
  });

  it('finds the entry into a drop once per round, not where the loop joins two halves of one', () => {
    const entries: number[] = [];
    for (let beat = 0.01, last = 0; beat < 32 * 3; last = beat, beat += 0.037) {
      if (m.enteredDrop(last, beat)) entries.push(Math.round(beat));
    }
    expect(entries).toEqual([16, 48, 80]);
  });

  it('finds an entry that lies in a long gap between two frames, but not a drop that is over', () => {
    expect(m.enteredDrop(10, 20)).toBe(true);
    expect(m.enteredDrop(10, 42)).toBe(false);
    expect(m.enteredDrop(17, 30)).toBe(false);
  });
});

describe('playhead', () => {
  it('stands still before the start and then follows the clock', () => {
    const p = new Playhead(10, 1);
    expect(p.at(9)).toBe(0);
    expect(p.at(12.5)).toBeCloseTo(2.5);
  });

  it('may begin in the middle', () => {
    const p = new Playhead(10, 0.5, 20);
    expect(p.at(9)).toBe(20);
    expect(p.at(12)).toBe(21);
  });

  it('integrates a glide exactly, there and back', () => {
    const p = new Playhead(0, 1);
    p.glide(4, THINK_RATE, 0.5);
    p.glide(9, 1, 0.4);
    // The same thing summed up in small steps
    const rate = (t: number): number =>
      t < 4 ? 1 : t < 4.5 ? 1 + (THINK_RATE - 1) * ((t - 4) / 0.5) : t < 9 ? THINK_RATE : t < 9.4 ? THINK_RATE + (1 - THINK_RATE) * ((t - 9) / 0.4) : 1;
    let pos = 0;
    const dt = 1e-4;
    for (let i = 0; i < 120000; i++) pos += rate((i + 0.5) * dt) * dt;
    expect(p.at(12)).toBeCloseTo(pos, 4);
    expect(p.rate(6)).toBeCloseTo(THINK_RATE);
    expect(p.rate(12)).toBe(1);
  });

  it('answers for moments before the latest glide', () => {
    const p = new Playhead(0, 1);
    p.glide(5, 0.5, 1);
    p.glide(5.5, 1, 1);
    expect(p.at(4.9)).toBeCloseTo(4.9);
    expect(p.rate(5.25)).toBeCloseTo(0.875);
    expect(p.at(5.5)).toBeCloseTo(5.4375);
  });

  it('never runs backwards when the mood flickers', () => {
    const p = new Playhead(0, 1);
    for (let i = 1; i < 40; i++) p.glide(i * 0.1, i % 2 ? THINK_RATE : 1, 0.5);
    for (let t = 3.4, last = 0; t < 6; t += 0.01) {
      expect(p.at(t)).toBeGreaterThan(last);
      last = p.at(t);
    }
  });
});

describe('tuning', () => {
  it('puts the tonic near the wanted register', () => {
    const t = new Tuning();
    t.set(7, false);
    expect(t.tonic(64) % 12).toBe(7);
    expect(Math.abs(t.tonic(64) - 64)).toBeLessThanOrEqual(6);
    expect(t.tonic(64, -9) % 12).toBe(10);
  });

  it('plays a minor key as its relative major', () => {
    const t = new Tuning();
    t.set(9, true);
    expect(t.tonic(60) % 12).toBe(0);
  });

  it('knows an effect for every name', () => {
    expect(SFX_NAMES).toHaveLength(30);
  });
});

describe('shipped tracks', () => {
  it.each(TRACKS)('%s has a sound beat map', (track) => {
    const f = FILES[`../public/music/${track}.json`]!;
    const steps = f.bars * 4 * f.stepsPerBeat;
    for (const row of [f.kick, f.snare, f.hat]) expect(row).toMatch(new RegExp(`^[0-9a-f]{${steps}}$`));
    expect(f.energy).toHaveLength(f.bars * 4);
    // One round of the loop is a whole number of beats, to well within a millisecond
    expect(Math.abs(f.loopEnd - f.loopStart - (f.bars * 240) / f.bpm)).toBeLessThan(1e-4);
    expect(f.loopEnd - f.loopStart).toBeGreaterThan(60);
    expect(f.loopEnd - f.loopStart).toBeLessThan(121);
    const map = new BeatMap(f);
    const drops: number[] = [];
    for (let beat = 0.01, last = 0; beat <= map.beats * 2; last = beat, beat += 0.05) if (map.enteredDrop(last, beat)) drops.push(beat);
    expect(drops.length).toBeGreaterThanOrEqual(2);
    // a stage lasts less than a minute: played from `entry`, the drop and its cake come in time
    const wait = drops.find((beat) => beat > (map.entry * f.bpm) / 60)! * (60 / f.bpm) - map.entry;
    expect(wait).toBeGreaterThan(15);
    expect(wait).toBeLessThan(26);
    expect((map.untilDrop((map.entry * f.bpm) / 60) * 60) / f.bpm).toBeCloseTo(wait, 0);
    expect(map.untilDrop(map.beats * 3 + 1)).toBeCloseTo(map.untilDrop(1));
  });
});

describe('engine without sound', () => {
  it('stays silent and usable where there is no AudioContext', async () => {
    const e = new AudioEngine();
    await e.unlock();
    await e.play('title');
    e.setVolumes({ master: 1, music: 1, sfx: 1 });
    e.setMood('party');
    e.sfx('chomp', { step: 3 });
    e.suspend();
    e.resume();
    e.stop();
    expect(e.beat()).toEqual(SILENT_BEAT);
    expect(e.nowPlaying()).toBeNull();
  });
});
