// SPDX-License-Identifier: AGPL-3.0-or-later
import { SILENT_BEAT, type BeatInfo, type SfxName, type SfxOptions, type TrackId } from '../core/types';
import { connectMaster, MASTER_DELAY } from './master';
import { Music, type Mood } from './music';
import { SfxPlayer } from './sfx';

const MINOR_MODES = ['minor', 'dorian', 'phrygian'];
/** Faders are square-law, so that half way sounds about half as loud. */
const fader = (v: number): number => Math.max(0, Math.min(1, v)) ** 2;

/**
 * Music with its beat map, and effects in its key.
 *
 * Without a sound device or without the music files every call still works: the game goes on in silence and
 * `beat()` reports `SILENT_BEAT`.
 */
export class AudioEngine {
  /**
   * Called once each time playback enters a drop, after looping as well (not for a drop a track starts in).
   * It is called from inside `beat()`, so in the middle of a frame at a place the game chooses.
   */
  onDrop: (() => void) | null = null;

  private readonly ctx: AudioContext | null;
  private readonly music: Music | null = null;
  private readonly effects: SfxPlayer | null = null;
  private readonly masterFader: GainNode | null = null;
  private readonly musicFader: GainNode | null = null;
  private readonly sfxFader: GainNode | null = null;
  private readonly info: BeatInfo = { ...SILENT_BEAT };
  /** context time minus system time, smoothed: the context clock itself moves in steps of a whole audio buffer. */
  private offset = NaN;
  private lastTrack: object | null = null;
  private lastBeat = 0;

  constructor() {
    this.ctx = createContext();
    if (!this.ctx) return;
    const ctx = this.ctx;
    this.masterFader = new GainNode(ctx, { gain: 1 });
    this.musicFader = new GainNode(ctx, { gain: 1 });
    this.sfxFader = new GainNode(ctx, { gain: 1 });
    this.musicFader.connect(this.masterFader);
    this.sfxFader.connect(this.masterFader);
    connectMaster(ctx, this.masterFader);
    this.music = new Music(ctx, this.musicFader);
    this.effects = new SfxPlayer(ctx, this.sfxFader);
  }

  /** Call after a key or a click; cheap when the sound is already on. Never waits for long. */
  async unlock(): Promise<void> {
    if (!this.ctx || this.ctx.state === 'running') return;
    // Without a sound device the promise stays open forever
    await Promise.race([this.ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 1000))]);
  }

  setVolumes(v: { master: number; music: number; sfx: number }): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.masterFader!.gain.setTargetAtTime(fader(v.master), t, 0.02);
    this.musicFader!.gain.setTargetAtTime(fader(v.music), t, 0.02);
    this.sfxFader!.gain.setTargetAtTime(fader(v.sfx), t, 0.02);
  }

  /**
   * Cross-fades to a track; resolves when it plays. Asked for the track that is playing, it does nothing, or
   * with `drop` begins it anew if the next drop does not come within so many seconds (from, to).
   */
  async play(track: TrackId, fadeSeconds = 1.5, drop: readonly [number, number] | null = null): Promise<void> {
    await this.music?.play(track, fadeSeconds, drop);
  }

  /** Fetch and decode a track ahead of time, so that `play` starts it at once. Two are kept. */
  async preload(track: TrackId): Promise<void> {
    await this.music?.load(track).catch(() => undefined);
  }

  stop(fadeSeconds = 1): void {
    this.music?.stop(fadeSeconds);
  }

  setMood(m: Mood): void {
    this.music?.setMood(m);
  }

  /**
   * What is being heard right now. Call once per frame.
   *
   * The same object is filled and returned every time: copy what has to outlive the frame. `beat` and `bar`
   * count on through the loops; `bpm` follows Deep Think's slower tape.
   */
  beat(): BeatInfo {
    const out = this.info;
    const deck = this.music?.deck;
    if (!deck || this.ctx?.state !== 'running') return Object.assign(out, SILENT_BEAT);
    const t = this.heardAt();
    out.playing = true;
    out.bpm = deck.map.bpm * deck.playhead.rate(t);
    deck.map.read((deck.playhead.at(t) * deck.map.bpm) / 60, out);
    if (deck !== this.lastTrack) {
      this.lastTrack = deck;
      this.lastBeat = out.beat;
    } else if (out.beat > this.lastBeat) {
      const from = this.lastBeat;
      this.lastBeat = out.beat;
      if (out.isDrop && deck.map.enteredDrop(from, out.beat)) this.onDrop?.();
    }
    return out;
  }

  sfx(name: SfxName, o?: SfxOptions): void {
    // Effects of a sleeping context would pile up and all sound at once when it wakes
    if (!this.effects || this.ctx?.state !== 'running') return;
    const map = this.music!.deck?.map;
    if (map) this.effects.tuning.set(map.scale.root, MINOR_MODES.includes(map.scale.mode));
    this.effects.transpose = this.music!.transposed;
    this.effects.play(name, o);
  }

  /** The window lost focus or was hidden. */
  suspend(): void {
    this.offset = NaN;
    this.ctx?.suspend().catch(() => undefined);
  }

  resume(): void {
    this.ctx?.resume().catch(() => undefined);
  }

  nowPlaying(): { title: string; key: string; bpm: number } | null {
    const map = this.music?.deck?.map;
    return map ? { title: map.title, key: map.key, bpm: map.bpm } : null;
  }

  /** Context time of the sound that leaves the speaker now. */
  private heardAt(): number {
    const ctx = this.ctx!;
    const system = performance.now() / 1000;
    const offset = ctx.currentTime - system;
    // A jump is a pause or a stall; anything smaller is the clock's own steps and is evened out
    if (!(Math.abs(offset - this.offset) < 0.12)) this.offset = offset;
    else this.offset += (offset - this.offset) * 0.04;
    return system + this.offset - (ctx.outputLatency || ctx.baseLatency || 0) - MASTER_DELAY;
  }
}

function createContext(): AudioContext | null {
  try {
    // The rate of the files, so that loop points fall on whole samples whatever the device runs at
    return new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
  } catch (e) {
    console.warn(`No sound: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
