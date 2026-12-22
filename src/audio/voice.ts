// SPDX-License-Identifier: AGPL-3.0-or-later
/** Small building blocks for the synthesised effects: tones, bells, breaths and little singing mouths. */

export interface ToneOptions {
  /** Glide to this frequency ... */
  to?: number;
  /** ... within this many seconds (default: the whole note). */
  glide?: number;
  gain?: number;
  attack?: number;
  /** Held notes stay level and fall during `release`; without it the note rings out like a plucked one. */
  release?: number;
  wave?: Wave;
  /** Cents. */
  detune?: number;
  pan?: number;
  /** Low-pass in Hz, optionally gliding from `cut` to `cutTo`. */
  cut?: number;
  cutTo?: number;
  vibrato?: { hz: number; cents: number; delay?: number };
}

export interface NoiseOptions {
  type?: BiquadFilterType;
  to?: number;
  q?: number;
  gain?: number;
  attack?: number;
  pan?: number;
}

export type Wave = 'sine' | 'soft' | 'round' | 'buzz';
export type Vowel = 'a' | 'e' | 'i' | 'o' | 'u';

/** First two formants of a very small head: about a third higher than a grown singer's. */
const FORMANTS: Record<Vowel, readonly [number, number]> = {
  a: [980, 1650], e: [640, 2500], i: [400, 3000], o: [620, 1150], u: [430, 900],
};

const partials = (count: number, amp: (n: number) => number): Float32Array<ArrayBuffer> => {
  const a = new Float32Array(count + 1);
  for (let n = 1; n <= count; n++) a[n] = amp(n);
  return a;
};

/** Things every effect shares: the waves, a second of noise. */
export class Palette {
  readonly waves: Record<Wave, PeriodicWave | null>;
  readonly noise: AudioBuffer;

  constructor(ctx: BaseAudioContext) {
    const wave = (a: Float32Array<ArrayBuffer>): PeriodicWave => ctx.createPeriodicWave(new Float32Array(a.length), a);
    this.waves = {
      sine: null,
      soft: wave(partials(5, (n) => 1 / n ** 2.2)),
      round: wave(partials(14, (n) => (1 / n) * Math.exp(-n / 7))),
      buzz: wave(partials(28, (n) => 1 / n ** 0.8)),
    };
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
}

/** One sounding effect: everything it starts goes through `out` and ends at `end`. */
export class Voice {
  readonly ctx: BaseAudioContext;
  readonly out: GainNode;
  /** Time the effect begins. */
  readonly t: number;
  end: number;
  private readonly kit: Palette;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private last: AudioScheduledSourceNode | null = null;

  constructor(ctx: BaseAudioContext, kit: Palette, t: number) {
    this.ctx = ctx;
    this.kit = kit;
    this.t = t;
    this.end = t;
    this.out = ctx.createGain();
  }

  /** A tone `at` seconds into the effect. */
  tone(at: number, seconds: number, hz: number, o: ToneOptions = {}): void {
    const t = this.t + at;
    const osc = this.osc(hz, o.wave ?? 'sine', t, seconds);
    if (o.detune) osc.detune.value = o.detune;
    if (o.to !== undefined) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide ?? seconds));
    if (o.vibrato) this.vibrato(osc, t, seconds, o.vibrato);
    let node: AudioNode = osc;
    if (o.cut !== undefined) {
      const f = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: o.cut, Q: 0.6 });
      if (o.cutTo !== undefined) {
        f.frequency.setValueAtTime(o.cut, t);
        f.frequency.exponentialRampToValueAtTime(o.cutTo, t + seconds * 0.8);
      }
      node = node.connect(f);
    }
    node.connect(this.envelope(t, seconds, o.gain ?? 1, o.attack ?? 0.004, o.release, o.pan));
  }

  /** A celesta-like bell: the note, its octave and a short high ting. */
  bell(at: number, seconds: number, hz: number, gain = 1, pan?: number): void {
    const p = pan === undefined ? {} : { pan };
    this.tone(at, seconds, hz, { gain, attack: 0.002, ...p });
    this.tone(at, seconds * 0.6, hz * 2, { gain: gain * 0.22, attack: 0.002, ...p });
    this.tone(at, seconds * 0.22, hz * 4.07, { gain: gain * 0.12, attack: 0.001, ...p });
  }

  /** Filtered noise: puffs, crumbs, wind. */
  noise(at: number, seconds: number, hz: number, o: NoiseOptions = {}): void {
    const t = this.t + at;
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.kit.noise, loop: true });
    const f = new BiquadFilterNode(this.ctx, { type: o.type ?? 'bandpass', frequency: hz, Q: o.q ?? 1 });
    if (o.to !== undefined) {
      f.frequency.setValueAtTime(hz, t);
      f.frequency.exponentialRampToValueAtTime(o.to, t + seconds);
    }
    src.connect(f).connect(this.envelope(t, seconds, o.gain ?? 1, o.attack ?? 0.003, undefined, o.pan));
    src.start(t, Math.random() * 0.9);
    this.keep(src, t + seconds);
  }

  /** A tiny mouth: pitch from `hz` to `to` while the vowel changes from `a` to `b`. */
  mouth(at: number, seconds: number, hz: number, to: number, a: Vowel, b: Vowel, gain = 1, pan?: number): void {
    const t = this.t + at;
    const osc = this.osc(hz, 'buzz', t, seconds);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const env = this.envelope(t, seconds, gain, 0.006, seconds * 0.45, pan);
    for (const k of [0, 1] as const) {
      const f = new BiquadFilterNode(this.ctx, { type: 'bandpass', frequency: FORMANTS[a][k], Q: k ? 7 : 4 });
      f.frequency.setValueAtTime(FORMANTS[a][k], t);
      f.frequency.exponentialRampToValueAtTime(FORMANTS[b][k], t + seconds * 0.7);
      osc.connect(f).connect(new GainNode(this.ctx, { gain: k ? 0.5 : 1 })).connect(env);
    }
  }

  /** Fade out at once and stop: another effect needs the place. */
  cut(now: number): void {
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(0, now, 0.006);
    this.end = now + 0.04;
    for (const s of this.sources) s.stop(this.end);
  }

  /** Call `done` when the last source has ended. */
  whenOver(done: () => void): void {
    if (this.last) this.last.onended = done;
    else done();
  }

  private osc(hz: number, wave: Wave, t: number, seconds: number): OscillatorNode {
    const osc = new OscillatorNode(this.ctx, { frequency: hz });
    const w = this.kit.waves[wave];
    if (w) osc.setPeriodicWave(w);
    osc.frequency.setValueAtTime(hz, t);
    osc.start(t);
    this.keep(osc, t + seconds);
    return osc;
  }

  private vibrato(osc: OscillatorNode, t: number, seconds: number, v: { hz: number; cents: number; delay?: number }): void {
    const lfo = new OscillatorNode(this.ctx, { frequency: v.hz });
    const depth = new GainNode(this.ctx, { gain: 0 });
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(v.cents, t + (v.delay ?? 0.08) + 0.05);
    lfo.connect(depth).connect(osc.detune);
    lfo.start(t);
    this.keep(lfo, t + seconds);
  }

  private envelope(t: number, seconds: number, gain: number, attack: number, release?: number, pan?: number): GainNode {
    const g = new GainNode(this.ctx, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    if (release === undefined) {
      // Rings out; the last few milliseconds go to true zero so that the end never clicks
      const tail = Math.min(0.02, seconds * 0.2);
      const tau = (seconds - attack) / 5;
      g.gain.setTargetAtTime(0, t + attack, tau);
      g.gain.setValueAtTime(gain * Math.exp(-(seconds - attack - tail) / tau), t + seconds - tail);
      g.gain.linearRampToValueAtTime(0, t + seconds);
    } else {
      g.gain.setValueAtTime(gain, Math.max(t + attack, t + seconds - release));
      g.gain.linearRampToValueAtTime(0, t + seconds);
    }
    if (pan) g.connect(new StereoPannerNode(this.ctx, { pan })).connect(this.out);
    else g.connect(this.out);
    return g;
  }

  private keep(s: AudioScheduledSourceNode, end: number): void {
    s.stop(end + 0.005);
    this.sources.push(s);
    if (this.last && end <= this.end) return;
    this.last = s;
    this.end = end;
  }
}
