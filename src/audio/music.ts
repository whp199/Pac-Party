// SPDX-License-Identifier: AGPL-3.0-or-later
import type { TrackId } from '../core/types';
import { BeatMap, type BeatMapFile } from './beatmap';
import { Playhead } from './playhead';

export type Mood = 'normal' | 'party' | 'think' | 'muffled';

/** Deep Think plays the tape slowly: nine semitones down, which is close to 0.6 and lands on a clean interval. */
export const THINK_SEMITONES = -9;
export const THINK_RATE = 2 ** (THINK_SEMITONES / 12);
/** Automation is written a little ahead of the clock, so that no part of it is already in the past when it arrives. */
const AHEAD = 0.03;
/** Decoded tracks kept in memory (about 35 MB each). */
const KEEP_TRACKS = 2;

interface MoodSetting {
  /** Low-pass in Hz; at 20 kHz it is out of the way. */
  cut: number;
  /** High and low shelf in dB. */
  air: number;
  bass: number;
  /** Share of the gently saturated copy. */
  drive: number;
  gain: number;
}
const MOODS: Record<Mood, MoodSetting> = {
  normal: { cut: 20000, air: 0, bass: 0, drive: 0, gain: 1 },
  party: { cut: 20000, air: 3, bass: 1.2, drive: 0.6, gain: 1.15 },
  think: { cut: 1500, air: 0, bass: 1, drive: 0, gain: 1 },
  muffled: { cut: 500, air: 0, bass: 0, drive: 0, gain: 0.55 },
};
const GLIDE = { slowDown: 0.55, speedUp: 0.4, tone: 0.09 };

export interface LoadedTrack { map: BeatMap; buffer: AudioBuffer }

export interface Deck {
  track: TrackId;
  map: BeatMap;
  playhead: Playhead;
  source: AudioBufferSourceNode;
  fader: GainNode;
}

/** fetch() refuses file: addresses, XMLHttpRequest reads them where the shell allows it (Electron does). */
async function readFile(path: string): Promise<ArrayBuffer> {
  const url = new URL(path, document.baseURI).href;
  if (!url.startsWith('file:')) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', url);
    x.responseType = 'arraybuffer';
    x.onload = () => (x.response ? resolve(x.response as ArrayBuffer) : reject(new Error(`${path}: empty`)));
    x.onerror = () => reject(new Error(`${path}: cannot be read`));
    x.send();
  });
}

/** Rounds the peaks off and leaves quiet passages as loud as they were. */
function softCurve(drive: number): Float32Array<ArrayBuffer> {
  const n = 2049;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * drive) / drive;
  return c;
}

/** Music: tracks loaded on demand, one deck playing and at most a few fading out, and the mood filters behind them. */
export class Music {
  private readonly ctx: BaseAudioContext;
  private readonly input: GainNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly shelf: BiquadFilterNode;
  private readonly bass: BiquadFilterNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly out: GainNode;
  private readonly cache = new Map<TrackId, Promise<LoadedTrack>>();
  private wanted: TrackId | null = null;
  private mood: Mood = 'normal';
  private rate = 1;
  deck: Deck | null = null;

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.lowpass = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: MOODS.normal.cut, Q: 0.3 });
    this.bass = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 110, gain: 0 });
    this.shelf = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 5000, gain: 0 });
    this.dry = new GainNode(ctx, { gain: 1 });
    this.wet = new GainNode(ctx, { gain: 0 });
    // Not oversampled: that would delay the copy against the dry signal and hollow the sound out
    const drive = new WaveShaperNode(ctx, { curve: softCurve(1.7) });
    this.out = ctx.createGain();
    this.input.connect(this.lowpass).connect(this.bass).connect(this.shelf);
    this.shelf.connect(this.dry).connect(this.out);
    this.shelf.connect(drive).connect(this.wet).connect(this.out);
    this.out.connect(destination);
  }

  /** Decode a track (once). The least recently used one is let go when there are more than two. */
  load(track: TrackId): Promise<LoadedTrack> {
    let job = this.cache.get(track);
    if (job) this.cache.delete(track);                     // put back at the end: most recently used
    job ??= this.fetchTrack(track);
    this.cache.set(track, job);
    job.catch(() => { if (this.cache.get(track) === job) this.cache.delete(track); });
    for (const old of this.cache.keys()) {
      if (this.cache.size <= KEEP_TRACKS) break;
      if (old !== track && old !== this.deck?.track) this.cache.delete(old);
    }
    return job;
  }

  private async fetchTrack(track: TrackId): Promise<LoadedTrack> {
    const [json, ogg] = await Promise.all([readFile(`music/${track}.json`), readFile(`music/${track}.ogg`)]);
    const map = new BeatMap(JSON.parse(new TextDecoder().decode(json)) as BeatMapFile);
    const buffer = await this.ctx.decodeAudioData(ogg);
    if (buffer.duration < map.loopEnd) throw new Error(`music/${track}.ogg is shorter than its loop`);
    return { map, buffer };
  }

  /**
   * Fade over to `track`. Resolves when it plays, or when something newer was asked for meanwhile. A track that
   * is playing goes on, unless its next drop is not within `drop` seconds (from, to): then it begins anew.
   */
  async play(track: TrackId, fade: number, drop: readonly [number, number] | null = null): Promise<void> {
    this.wanted = track;
    if (this.deck?.track === track) {
      const next = this.nextDrop(this.deck);
      if (!drop || (next >= drop[0] && next <= drop[1])) return;
    }
    let got: LoadedTrack;
    try {
      got = await this.load(track);
    } catch (e) {
      console.warn(`No music: ${e instanceof Error ? e.message : String(e)}`);
      if (this.wanted === track) this.fadeOut(fade);
      return;
    }
    if (this.wanted === track) this.start(track, got, fade);
  }

  /** Seconds until the next drop begins. */
  private nextDrop({ map, playhead }: Deck): number {
    return map.untilDrop((playhead.at(this.ctx.currentTime) * map.bpm) / 60) * (60 / map.bpm);
  }

  start(track: TrackId, { map, buffer }: LoadedTrack, fade: number): void {
    this.fadeOut(fade);
    const t = this.ctx.currentTime + AHEAD;
    const source = new AudioBufferSourceNode(this.ctx, {
      buffer, loop: true, loopStart: map.loopStart, loopEnd: map.loopEnd, playbackRate: this.rate,
    });
    const fader = new GainNode(this.ctx, { gain: 0 });
    fader.gain.setValueAtTime(0, t);
    fader.gain.linearRampToValueAtTime(1, t + Math.max(0.01, fade));
    source.connect(fader).connect(this.input);
    // no cake waits for the title's drop, so that one opens with its hook
    const entry = track === 'title' ? 0 : map.entry;
    source.start(t, map.loopStart + entry);
    this.deck = { track, map, playhead: new Playhead(t, this.rate, entry), source, fader };
  }

  stop(fade: number): void {
    this.wanted = null;
    this.fadeOut(fade);
  }

  private fadeOut(fade: number): void {
    const d = this.deck;
    if (!d) return;
    this.deck = null;
    const t = this.ctx.currentTime + AHEAD;
    d.fader.gain.cancelAndHoldAtTime(t);
    // Falls to a thousandth: next to a linear fade-in the sum of the two stays level
    d.fader.gain.setTargetAtTime(0, t, Math.max(0.005, fade / 5));
    d.source.stop(t + Math.max(0.05, fade * 1.4));
    d.source.onended = () => d.fader.disconnect();
  }

  setMood(mood: Mood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    const t = this.ctx.currentTime + AHEAD;
    const m = MOODS[mood];
    this.lowpass.frequency.setTargetAtTime(m.cut, t, GLIDE.tone * (mood === 'think' ? 2 : 1));
    this.shelf.gain.setTargetAtTime(m.air, t, GLIDE.tone);
    this.bass.gain.setTargetAtTime(m.bass, t, GLIDE.tone);
    this.wet.gain.setTargetAtTime(m.drive, t, GLIDE.tone);
    this.dry.gain.setTargetAtTime(1 - m.drive, t, GLIDE.tone);
    this.out.gain.setTargetAtTime(m.gain, t, GLIDE.tone);
    // The pause menu only covers the music up: opened during Deep Think it stays slow underneath
    if (mood !== 'muffled') this.setRate(mood === 'think' ? THINK_RATE : 1, t);
  }

  /** Semitones by which the music sounds lower or higher than it was written. */
  get transposed(): number {
    return this.rate === 1 ? 0 : THINK_SEMITONES;
  }

  private setRate(rate: number, t: number): void {
    if (rate === this.rate) return;
    const seconds = rate < this.rate ? GLIDE.slowDown : GLIDE.speedUp;
    this.rate = rate;
    const d = this.deck;
    if (!d) return;
    const p = d.source.playbackRate;
    d.playhead.glide(t, rate, seconds);
    p.cancelAndHoldAtTime(t);
    p.setValueAtTime(d.playhead.rate(t), t);
    p.linearRampToValueAtTime(rate, t + seconds);
  }
}
