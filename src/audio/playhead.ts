// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Where a source with a gliding playback rate is, in seconds of its own audio.
 *
 * Web Audio does not tell the position of a buffer source, so this repeats the arithmetic: the rate is a
 * chain of straight lines and the position their integral. What is heard lags what is scheduled (output
 * latency), so questions about the recent past are normal and the last few lines are kept.
 */
export class Playhead {
  private static readonly KEEP = 8;
  private readonly t0 = new Float64Array(Playhead.KEEP);     // start of the line
  private readonly pos = new Float64Array(Playhead.KEEP);    // position there
  private readonly from = new Float64Array(Playhead.KEEP);   // rate there
  private readonly to = new Float64Array(Playhead.KEEP);     // rate at its end, kept from then on
  private readonly len = new Float64Array(Playhead.KEEP);    // seconds it takes
  private count = 0;

  /** Playback begins at time `t`, `from` seconds into the audio. */
  constructor(t: number, rate: number, from = 0) {
    this.push(t, from, rate, rate, 0);
  }

  /** From time `t` on, glide to `rate` in `seconds`. `t` must not lie before the last glide's start. */
  glide(t: number, rate: number, seconds: number): void {
    this.push(t, this.at(t), this.rate(t), rate, seconds);
  }

  /** The position in the audio at time `t`, in seconds; before the start the place where it begins. */
  at(t: number): number {
    const i = this.line(t);
    const dt = t - this.t0[i]!;
    if (dt <= 0) return this.pos[i]!;
    const len = this.len[i]!;
    const a = this.from[i]!;
    const b = this.to[i]!;
    if (dt >= len) return this.pos[i]! + (a + b) * 0.5 * len + b * (dt - len);
    return this.pos[i]! + (a + (b - a) * 0.5 * (dt / len)) * dt;
  }

  rate(t: number): number {
    const i = this.line(t);
    const dt = t - this.t0[i]!;
    const len = this.len[i]!;
    if (dt >= len) return this.to[i]!;
    return this.from[i]! + (this.to[i]! - this.from[i]!) * Math.max(0, dt / len);
  }

  private push(t: number, pos: number, from: number, to: number, len: number): void {
    const i = this.count++ % Playhead.KEEP;
    this.t0[i] = t;
    this.pos[i] = pos;
    this.from[i] = from;
    this.to[i] = to;
    this.len[i] = len;
  }

  /** The line in force at time `t`: the latest that has begun, or the oldest kept. */
  private line(t: number): number {
    const oldest = Math.max(0, this.count - Playhead.KEEP);
    for (let n = this.count - 1; n > oldest; n--) {
      const i = n % Playhead.KEEP;
      if (this.t0[i]! <= t) return i;
    }
    return oldest % Playhead.KEEP;
  }
}
