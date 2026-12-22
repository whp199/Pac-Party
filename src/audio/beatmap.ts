// SPDX-License-Identifier: AGPL-3.0-or-later
import type { BeatInfo } from '../core/types';

/** `public/music/<track>.json`, written by tools/make_music.py. The fields are described in docs/MUSIC.md. */
export interface BeatMapFile {
  title: string;
  key: string;
  bpm: number;
  bars: number;
  /** Seconds in the decoded file. */
  loopStart: number;
  loopEnd: number;
  /** Tonic (0 = C) and the pentatonic scale of the mode, for effects that sing along. */
  scale: { root: number; mode: string; notes: number[] };
  stepsPerBeat: number;
  /** One hex digit per step: how hard the drum is hit there, 0 = not at all. */
  kick: string;
  snare: string;
  hat: string;
  /** Per beat, 0..100. */
  energy: number[];
  /** [first bar, end bar) of every drop and breakdown. */
  drops: [number, number][];
  breakdowns: [number, number][];
}

const BEATS_PER_BAR = 4;
const enum Flag { Drop = 1, Breakdown = 2, DropEntry = 4 }
/** A track starts so many bars before its first drop: a stage lasts less than a minute, and the drop brings a cake. */
const LEAD_BARS = 16;

/** How a hit fades: it holds for a moment, then falls exponentially (seconds). As JungleKit's own meters do. */
const KICK = { hold: 0.043, fall: 0.095 };
const SNARE = { hold: 0.043, fall: 0.095 };
const HAT = { hold: 0.021, fall: 0.045 };
/** A hit older than this has faded to nothing. */
const MEMORY = 0.5;

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Answers "what is the music doing on beat x" for one looping track. Nothing here allocates after construction. */
export class BeatMap {
  readonly title: string;
  readonly key: string;
  readonly bpm: number;
  /** Beats in one round of the loop. */
  readonly beats: number;
  readonly loopStart: number;
  readonly loopEnd: number;
  readonly scale: BeatMapFile['scale'];
  /** Where in the loop playback begins, in seconds from its start. */
  readonly entry: number;
  private readonly steps: number;
  private readonly stepSeconds: number;
  private readonly perBeat: number;
  private readonly lookBack: number;
  private readonly kick: Float32Array;
  private readonly snare: Float32Array;
  private readonly hat: Float32Array;
  private readonly energy: Float32Array;
  private readonly flags: Uint8Array;

  constructor(f: BeatMapFile) {
    this.title = f.title;
    this.key = f.key;
    this.bpm = f.bpm;
    this.beats = f.bars * BEATS_PER_BAR;
    this.loopStart = f.loopStart;
    this.loopEnd = f.loopEnd;
    this.scale = f.scale;
    this.perBeat = f.stepsPerBeat;
    this.steps = this.beats * f.stepsPerBeat;
    this.stepSeconds = 60 / f.bpm / f.stepsPerBeat;
    this.lookBack = Math.min(this.steps - 1, Math.ceil(MEMORY / this.stepSeconds));
    this.kick = this.levels(f.kick);
    this.snare = this.levels(f.snare);
    this.hat = this.levels(f.hat);
    this.energy = Float32Array.from({ length: this.beats }, (_, i) => (f.energy[i] ?? 0) / 100);
    this.flags = new Uint8Array(f.bars);
    for (const [from, to] of f.breakdowns) this.flags.fill(this.flags[from]! | Flag.Breakdown, from, to);
    for (const [from, to] of f.drops) for (let b = from; b < to; b++) this.flags[b]! |= Flag.Drop;
    // The loop is a circle: a drop that runs over its end into its start is entered only once
    for (let b = 0; b < f.bars; b++) {
      if (this.flags[b]! & Flag.Drop && !(this.flags[mod(b - 1, f.bars)]! & Flag.Drop)) this.flags[b]! |= Flag.DropEntry;
    }
    const drop = this.flags.findIndex((v) => (v & Flag.DropEntry) !== 0);
    this.entry = Math.max(0, drop - LEAD_BARS) * BEATS_PER_BAR * 60 / f.bpm;
  }

  private levels(digits: string): Float32Array {
    return Float32Array.from({ length: this.steps }, (_, i) => (parseInt(digits[i] ?? '0', 16) || 0) / 15);
  }

  /** Fill `out` for a position in beats since the track began; it may be any number of rounds in. */
  read(beat: number, out: BeatInfo): void {
    const at = mod(beat, this.beats);
    const whole = Math.floor(at);
    const flags = this.flags[Math.floor(at / BEATS_PER_BAR)]!;
    out.beat = beat;
    out.phase = at - whole;
    out.bar = Math.floor(beat / BEATS_PER_BAR);
    out.kick = this.envelope(this.kick, at, KICK);
    out.snare = this.envelope(this.snare, at, SNARE);
    out.hat = this.envelope(this.hat, at, HAT);
    const e = this.energy[whole]!;
    out.energy = e + (this.energy[(whole + 1) % this.beats]! - e) * out.phase;
    out.isDrop = (flags & Flag.Drop) !== 0;
    out.isBreakdown = (flags & Flag.Breakdown) !== 0;
  }

  /** Did playback enter a drop after `from` and up to `to` (beats, not wrapped), and is it still in one? */
  enteredDrop(from: number, to: number): boolean {
    const bars = this.flags.length;
    const last = Math.floor(to / BEATS_PER_BAR);
    if (!(this.flags[mod(last, bars)]! & Flag.Drop)) return false;
    for (let b = last; b * BEATS_PER_BAR > from && b > last - bars; b--) {
      if (this.flags[mod(b, bars)]! & Flag.DropEntry) return true;
    }
    return false;
  }

  /** Beats from `beat` to the next time a drop begins; Infinity if the track has none. */
  untilDrop(beat: number): number {
    const bar = Math.floor(beat / BEATS_PER_BAR);
    for (let b = bar + 1; b <= bar + this.flags.length; b++) {
      if (this.flags[mod(b, this.flags.length)]! & Flag.DropEntry) return b * BEATS_PER_BAR - beat;
    }
    return Infinity;
  }

  private envelope(hits: Float32Array, at: number, shape: { hold: number; fall: number }): number {
    const now = at * this.perBeat;
    const first = Math.floor(now);
    let best = 0;
    for (let k = 0; k <= this.lookBack; k++) {
      const level = hits[mod(first - k, this.steps)]!;
      if (level <= best) continue;
      const age = (now - first + k) * this.stepSeconds - shape.hold;
      const v = age <= 0 ? level : level * Math.exp(-age / shape.fall);
      if (v > best) best = v;
    }
    return best;
  }
}
