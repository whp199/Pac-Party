// SPDX-License-Identifier: AGPL-3.0-or-later
/** Seconds by which the limiter's look-ahead delays everything (Chrome's compressor: 6 ms). */
export const MASTER_DELAY = 0.006;

const THRESHOLD = -4;
const RATIO = 20;
const CEILING = 0.94;
const KNEE = 0.8;

/**
 * Master bus: a fast compressor as limiter, then a curve that is straight up to `KNEE` and bends to `CEILING`,
 * which no peak can pass. Quiet programme goes through both untouched.
 */
export function connectMaster(ctx: BaseAudioContext, input: AudioNode): void {
  const limiter = new DynamicsCompressorNode(ctx, { threshold: THRESHOLD, knee: 0, ratio: RATIO, attack: 0.002, release: 0.12 });
  // The node raises its output by a make-up gain of its own that cannot be switched off: (1 / gain at 0 dB) ^ 0.6
  const makeUp = -(THRESHOLD - THRESHOLD / RATIO) * 0.6;
  const trim = new GainNode(ctx, { gain: 10 ** (-makeUp / 20) });
  const n = 4097;
  const curve = new Float32Array(n);
  const bend = CEILING - KNEE;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    curve[i] = Math.sign(x) * (a <= KNEE ? a : KNEE + bend * Math.tanh((a - KNEE) / bend));
  }
  input.connect(limiter).connect(trim).connect(new WaveShaperNode(ctx, { curve })).connect(ctx.destination);
}
