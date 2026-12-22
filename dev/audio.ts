// SPDX-License-Identifier: AGPL-3.0-or-later
import { AudioEngine } from '../src/audio/index';
import { connectMaster } from '../src/audio/master';
import { Music, THINK_RATE, type Mood } from '../src/audio/music';
import { SFX_NAMES, SfxPlayer } from '../src/audio/sfx';
import { CHAR_IDS, type SfxName, type SfxOptions, type TrackId } from '../src/core/types';

const page = window as unknown as { __ready: boolean };
page.__ready = false;
const SR = 48000;
const q = new URLSearchParams(location.search);
const view = q.get('view') ?? 'sfx';
const track = (q.get('track') ?? 'title') as TrackId;
const grid = document.querySelector<HTMLElement>('#grid')!;

// ---------------------------------------------------------------------------------------- measuring

/** ITU-R BS.1770 weighting at 48 kHz, summed over the channels: power per sample. */
function weighted(b: AudioBuffer): Float32Array {
  const out = new Float32Array(b.length);
  for (let c = 0; c < b.numberOfChannels; c++) {
    let x = b.getChannelData(c);
    for (const [b0, b1, b2, a1, a2] of [
      [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
      [1, -2, 1, -1.99004745483398, 0.99007225036621],
    ] as const) {
      const y = new Float32Array(x.length);
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < x.length; i++) {
        const v = x[i]!;
        const w = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = v; y2 = y1; y1 = w; y[i] = w;
      }
      x = y;
    }
    for (let i = 0; i < x.length; i++) out[i]! += x[i]! ** 2;
  }
  return out;
}

/** Loudness of the loudest `seconds`, in LUFS. */
function loudest(b: AudioBuffer, seconds: number): number {
  const p = weighted(b);
  const n = Math.min(p.length, Math.round(seconds * SR));
  let sum = 0, best = 0;
  for (let i = 0; i < p.length; i++) {
    sum += p[i]! - (i >= n ? p[i - n]! : 0);
    if (sum > best) best = sum;
  }
  return -0.691 + 10 * Math.log10(best / n + 1e-12);
}

function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(a * k), wi = Math.sin(a * k), p = i + k, r = p + len / 2;
        const xr = re[r]! * wr - im[r]! * wi, xi = re[r]! * wi + im[r]! * wr;
        re[r] = re[p]! - xr; im[r] = im[p]! - xi; re[p]! += xr; im[p]! += xi;
      }
    }
  }
}

function spectra(x: Float32Array, size: number, hop: number): Float32Array[] {
  const out: Float32Array[] = [];
  const win = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  for (let at = 0; at < x.length; at += hop) {
    const re = new Float32Array(size), im = new Float32Array(size);
    for (let i = 0; i < size; i++) re[i] = (x[Math.round(at) + i - size / 2] ?? 0) * win[i]!;
    fft(re, im);
    out.push(Float32Array.from({ length: size / 2 }, (_, k) => (re[k]! ** 2 + im[k]! ** 2) / size));
  }
  return out;
}

const mono = (b: AudioBuffer): Float32Array => {
  const l = b.getChannelData(0), r = b.numberOfChannels > 1 ? b.getChannelData(1) : l;
  return Float32Array.from(l, (v, i) => (v + r[i]!) / 2);
};
const db = (v: number): number => 20 * Math.log10(v + 1e-9);

interface Report { peak: number; loud: number; seconds: number; centroid: number; high: number; end: number; nan: boolean }
function measure(b: AudioBuffer): Report {
  let peak = 0, nan = false, last = 0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const x = b.getChannelData(c);
    for (let i = 0; i < x.length; i++) {
      const a = Math.abs(x[i]!);
      if (Number.isNaN(a)) nan = true;
      if (a > peak) peak = a;
      if (a > 0.001 && i > last) last = i;
    }
  }
  const x = mono(b);
  let num = 0, den = 0, high = 0;
  for (const s of spectra(x, 2048, 1024)) for (let k = 1; k < s.length; k++) {
    const f = (k * SR) / 2048;
    num += f * s[k]!; den += s[k]!;
    if (f > 5000) high += s[k]!;
  }
  const tail = x.subarray(x.length - 480);
  return { peak: db(peak), loud: loudest(b, 0.1), seconds: last / SR, centroid: num / (den || 1), high: 10 * Math.log10(high / (den || 1) + 1e-9),
    end: db(Math.max(...tail.map(Math.abs))), nan };
}

function draw(title: string, b: AudioBuffer, bad = false, marks: [number, string][] = [], w = 300, h = 130): void {
  const fig = document.createElement('figure');
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d')!;
  const x = mono(b);
  g.fillStyle = '#7fd4ff';
  for (let i = 0; i < w; i++) {
    let lo = 0, hi = 0;
    for (let k = Math.floor((i * x.length) / w); k < ((i + 1) * x.length) / w; k++) { lo = Math.min(lo, x[k]!); hi = Math.max(hi, x[k]!); }
    g.fillRect(i, 20 - hi * 40, 1, Math.max(1, (hi - lo) * 40));
  }
  const top = 42, sh = h - top;
  const s = spectra(x, 2048, x.length / w);
  const img = g.createImageData(w, sh);
  for (let i = 0; i < w; i++) for (let y = 0; y < sh; y++) {
    const f = 40 * 400 ** (1 - y / sh);
    const v = Math.max(0, Math.min(1, (10 * Math.log10(s[i]![Math.min(1023, Math.round((f * 2048) / SR))]! + 1e-9) + 55) / 65));
    img.data.set([255 * v ** 0.8, 220 * v ** 1.8, 160 * v ** 0.5 * (1 - v) + 80 * v ** 4, 255], (y * w + i) * 4);
  }
  g.putImageData(img, 0, top);
  g.fillStyle = '#fff'; g.font = '11px sans-serif';
  for (const [t, text] of marks) { const px = (t / b.duration) * w; g.fillRect(px, 0, 1, h); g.fillText(text, px + 3, h - 4); }
  const cap = document.createElement('figcaption');
  cap.textContent = title; cap.className = bad ? 'bad' : '';
  fig.append(cap, cv); grid.append(fig);
}

// ------------------------------------------------------------------------------------------- views

async function renderSfx(seconds: number, run: (p: SfxPlayer) => void): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.round(seconds * SR), SR);
  const p = new SfxPlayer(ctx, ctx.destination);
  p.tuning.set(Number(q.get('root') ?? 7), false);
  run(p);
  return ctx.startRendering();
}

async function showEffects(list: [string, SfxName, SfxOptions][], seconds: number): Promise<void> {
  for (const [title, name, o] of list) {
    const b = await renderSfx(seconds, (p) => p.play(name, o, 0.01));
    const m = measure(b);
    const bad = m.nan || m.peak > -3 || m.end > -60;
    const line = `${title.padEnd(20)} peak ${m.peak.toFixed(1).padStart(6)} loud ${m.loud.toFixed(1).padStart(6)} len ${m.seconds.toFixed(2)} centroid ${m.centroid.toFixed(0).padStart(5)} >5k ${m.high.toFixed(0).padStart(4)} end ${m.end.toFixed(0)}${m.nan ? ' NAN' : ''}${bad ? ' <<<' : ''}`;
    console.log(line);
    draw(`${title}  ${m.loud.toFixed(1)} LUFS  ${m.seconds.toFixed(2)} s`, b, bad);
  }
}

async function showChomps(): Promise<void> {
  const b = await renderSfx(4, (p) => { for (let i = 0; i < 24; i++) p.play('chomp', { step: i }, 0.05 + i * 0.16); });
  const m = measure(b);
  console.log(`24 chomps: peak ${m.peak.toFixed(1)}, integrated over 1 s ${loudest(b, 1).toFixed(1)}, centroid ${m.centroid.toFixed(0)}`);
  grid.style.gridTemplateColumns = '1fr';
  draw('chomp, 6 a second, combo 0..23', b, false, [], 1200, 330);
  draw('two of them', await renderSfx(0.4, (p) => { p.play('chomp', { step: 4 }, 0.02); p.play('chomp', { step: 5 }, 0.2); }), false, [], 1200, 330);
}

async function showMoods(): Promise<void> {
  const each = 4;
  const moods: Mood[] = ['normal', 'party', 'think', 'muffled', 'normal'];
  const ctx = new OfflineAudioContext(2, moods.length * each * SR, SR);
  const bus = new GainNode(ctx);
  connectMaster(ctx, bus);
  const music = new Music(ctx, bus);
  music.start(track, await music.load(track), 0.01);
  moods.forEach((m, i) => { if (i) void ctx.suspend(i * each).then(() => { music.setMood(m); return ctx.resume(); }); });
  const b = await ctx.startRendering();
  grid.style.gridTemplateColumns = '1fr';
  draw(`${track}: ${moods.join(', ')}`, b, false, moods.map((m, i) => [i * each, m]), 1240, 420);
  for (let i = 0; i < moods.length; i++) {
    const part = new AudioBuffer({ length: (each - 1) * SR, numberOfChannels: 2, sampleRate: SR });
    for (const c of [0, 1]) part.copyToChannel(b.getChannelData(c).slice((i * each + 1) * SR, (i + 1) * each * SR), c);
    const m = measure(part);
    console.log(`${track} ${moods[i]!.padEnd(8)} peak ${m.peak.toFixed(1)} loud(3s) ${loudest(part, 3).toFixed(1)} centroid ${m.centroid.toFixed(0)} >5k ${m.high.toFixed(1)}${m.nan ? ' NAN' : ''}`);
  }
  // Does the playhead know where the tape is? Compare what sounds at the end with that place in the file
  const got = music.deck!;
  const end = moods.length * each - 0.4;
  console.log(`playhead after the glides: ${lagAt(b, (await music.load(track)).buffer, end, got.playhead.at(end) + got.map.loopStart).toFixed(2)} ms off`);
}

/** Milliseconds by which `heard` at time `t` is behind place `pos` of `file` (30 ms either way are searched). */
function lagAt(heard: AudioBuffer, file: AudioBuffer, t: number, pos: number): number {
  const a = mono(heard), f = mono(file), n = 12000, i0 = Math.round(t * SR), p0 = Math.round(pos * SR);
  let best = -Infinity, at = 0;
  for (let lag = -1440; lag <= 1440; lag++) {
    let s = 0;
    for (let i = 0; i < n; i += 3) s += a[i0 + i]! * f[p0 + i - lag]!;
    if (s > best) { best = s; at = lag; }
  }
  return (at / SR) * 1000;
}

/** Render past the end of the loop and compare with the file joined to itself. */
async function showLoop(): Promise<void> {
  const probe = new OfflineAudioContext(2, SR, SR);
  const { map, buffer } = await new Music(probe, probe.destination).load(track);
  const len = Math.round((map.loopEnd - map.loopStart) * SR), a = Math.round(map.loopStart * SR);
  const x = mono(buffer);
  console.log(`${track}: decoded ${buffer.length} samples at ${buffer.sampleRate}, loop ${a} + ${len} = ${((map.loopEnd - map.loopStart) / (map.beats * 60 / map.bpm) * 100).toFixed(4)} % of ${map.beats} beats`);
  // The audio around both loop points is the same signal: find any shift between them
  let best = Infinity, shift = 0;
  for (let lag = -480; lag <= 480; lag++) {
    let e = 0;
    for (let i = -4800; i < 4800; i += 2) e += (x[a + i]! - x[a + len + i + lag]!) ** 2;
    if (e < best) { best = e; shift = lag; }
  }
  let power = 0;
  for (let i = -4800; i < 4800; i += 2) power += x[a + i]! ** 2;
  console.log(`${track}: loop points differ by ${shift} samples, residue ${(10 * Math.log10(best / power)).toFixed(1)} dB`);
  const ctx = new OfflineAudioContext(2, len + 4 * SR, SR);
  const music = new Music(ctx, ctx.destination);
  music.start(track, { map, buffer }, 0.01);
  const b = await ctx.startRendering();
  const y = mono(b);
  const from = len - 2 * SR;
  const cut = new AudioBuffer({ length: 4 * SR, numberOfChannels: 1, sampleRate: SR });
  cut.copyToChannel(y.slice(from, from + 4 * SR), 0);
  let click = 0, usual = 0;
  const seam = len + Math.round(0.03 * SR);
  for (let i = seam - 96; i < seam + 96; i++) click = Math.max(click, Math.abs(y[i + 1]! - 2 * y[i]! + y[i - 1]!));
  for (let i = SR; i < y.length - SR; i++) usual = Math.max(usual, Math.abs(y[i + 1]! - 2 * y[i]! + y[i - 1]!));
  console.log(`${track}: sharpest corner at the seam ${click.toFixed(4)}, anywhere ${usual.toFixed(4)}`);
  grid.style.gridTemplateColumns = '1fr';
  draw(`${track}: two seconds before and after the seam`, cut, false, [[(seam - from) / SR, 'seam']], 1240, 420);
}

/** More of everything than a game ever asks for, over the music at full volume: does the master bus hold? */
async function showBusy(): Promise<void> {
  const ctx = new OfflineAudioContext(2, 6 * SR, SR);
  const bus = new GainNode(ctx);
  connectMaster(ctx, bus);
  const music = new Music(ctx, bus);
  music.start(track, await music.load(track), 0.01);
  music.setMood('party');
  const p = new SfxPlayer(ctx, bus);
  let most = 0, played = 0, refused = 0;
  for (let i = 1; i < 50; i++) {
    void ctx.suspend(i * 0.1).then(() => {
      for (const n of SFX_NAMES) if (p.play(n, { step: i, char: CHAR_IDS[i % 8]! })) played++; else refused++;
      // The same effect twice in one moment has to be turned away
      if (p.play('chomp')) console.log('chomp was not rate-limited');
      most = Math.max(most, p.voices);
      return ctx.resume();
    });
  }
  const b = await ctx.startRendering();
  const m = measure(b);
  console.log(`busy: ${played} effects played, ${refused} refused, at most ${most} at once, peak ${m.peak.toFixed(2)} dBFS, loud(3s) ${loudest(b, 3).toFixed(1)}${m.nan ? ' NAN' : ''}`);
  grid.style.gridTemplateColumns = '1fr';
  draw(`${track} and every effect ten times a second`, b, false, [], 1240, 420);
}

/** The engine as the game uses it, in real time. */
async function runLive(): Promise<void> {
  const e = new AudioEngine();
  let drops = 0;
  e.onDrop = () => { drops++; };
  await e.unlock();
  e.setVolumes({ master: 0.8, music: 0.8, sfx: 0.9 });
  const t0 = performance.now();
  await e.play(track, 0.2);
  console.log(`playing ${JSON.stringify(e.nowPlaying())} after ${(performance.now() - t0).toFixed(0)} ms`);
  let back = 0, worst = 0, n = 0, before = -1, wall = performance.now(), kicks = 0, up = false;
  const mood = Number(q.get('mood') ?? 0);
  await new Promise<void>((done) => {
    const start = performance.now();
    const frame = (): void => {
      const b = e.beat();
      const now = performance.now();
      if (before > 0) {
        const want = ((now - wall) / 60000) * b.bpm;
        if (b.beat < before) back++;
        if (now - start > 700) worst = Math.max(worst, Math.abs(b.beat - before - want));
      }
      if (b.kick > 0.9 && !up) kicks++;
      up = b.kick > 0.9;
      before = b.beat; wall = now; n++;
      if (n % 9 === 0) e.sfx('chomp', { step: n / 9 });
      if (n === 60) e.sfx('hugFriend');
      if (mood && n === 80) e.setMood('think');
      if (mood && n === 160) e.setMood('party');
      if (now - start > 5000) done(); else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const b = e.beat();
  console.log(`${n} frames, went back ${back} times, worst step error ${(worst * 60000 / b.bpm).toFixed(1)} ms, ${kicks} kicks, ${drops} drops, beat ${b.beat.toFixed(2)} bpm ${b.bpm.toFixed(1)} (slow: ${(THINK_RATE * 100).toFixed(0)} %)`);
  await e.play('nothing' as TrackId, 0.1);
  console.log(`missing track: ${JSON.stringify(e.beat())} ${JSON.stringify(e.nowPlaying())}`);
}

function buttons(): void {
  const e = new AudioEngine();
  grid.style.display = 'block';
  const add = (text: string, run: () => void): void => {
    const b = document.createElement('button');
    b.textContent = text; b.onclick = () => { void e.unlock().then(run); };
    grid.append(b);
  };
  for (const t of ['title', 'bakery', 'arcade', 'garden', 'cozy'] as const) add(`play ${t}`, () => void e.play(t));
  for (const m of ['normal', 'party', 'think', 'muffled'] as const) add(m, () => e.setMood(m));
  add('stop', () => e.stop());
  grid.append(document.createElement('hr'));
  let step = 0;
  for (const s of SFX_NAMES) add(s, () => e.sfx(s, { step: step++ }));
  for (const c of CHAR_IDS) { add(`ability ${c}`, () => e.sfx('ability', { char: c })); add(`talk ${c}`, () => { for (let i = 0; i < 12; i++) setTimeout(() => e.sfx('uiType', { char: c }), i * 60); }); }
}

const views: Record<string, () => Promise<void> | void> = {
  sfx: () => showEffects(SFX_NAMES.filter((n) => n !== 'ability').map((n) => [n, n, {}]), Number(q.get('sec') ?? 2.8)),
  ability: () => showEffects([...CHAR_IDS.map((c) => [`ability ${c}`, 'ability', { char: c }] as [string, SfxName, SfxOptions]),
    ...CHAR_IDS.map((c) => [`talk ${c}`, 'uiType', { char: c }] as [string, SfxName, SfxOptions])], 2.2),
  chomp: showChomps, mood: showMoods, loop: showLoop, busy: showBusy, live: runLive, play: buttons,
};
await views[view]!();
page.__ready = true;
