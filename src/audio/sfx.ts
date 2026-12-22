// SPDX-License-Identifier: AGPL-3.0-or-later
import type { CharId, SfxName, SfxOptions } from '../core/types';
import { Palette, Voice, type Vowel } from './voice';

/** Everything sounds in the major pentatonic scale: no two of its notes clash, over any chord of the key. */
const PENTATONIC = [0, 2, 4, 7, 9] as const;
/** Major chord with its octaves, for fanfares. */
const CHORD = [0, 4, 7, 12, 16, 19, 24] as const;
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const vary = (amount: number): number => 1 + (Math.random() * 2 - 1) * amount;

/** Notes of the playing track's key. */
export class Tuning {
  private pitchClass = 0;

  /** `root` is the tonic (0 = C); a minor key is played as its relative major, which has the same notes. */
  set(root: number, minor: boolean): void {
    this.pitchClass = (root + (minor ? 3 : 0)) % 12;
  }

  /** The tonic nearest to MIDI note `near`, moved by `transpose` semitones along with the music. */
  tonic(near: number, transpose = 0): number {
    const pc = (((this.pitchClass + transpose) % 12) + 12) % 12;
    return near - 6 + ((((pc - (near - 6)) % 12) + 12) % 12);
  }
}

/** What a recipe plays with: a voice and the notes around a chosen register. */
class Notes {
  constructor(private readonly tuning: Tuning, private readonly transpose: number) {}

  /** Step `degree` of the scale, counted from the tonic near MIDI note `near`. */
  scale(near: number, degree: number): number {
    const octave = Math.floor(degree / 5);
    return hz(this.tuning.tonic(near, this.transpose) + PENTATONIC[degree - octave * 5]! + 12 * octave);
  }

  /** Tone `i` of the tonic chord. */
  chord(near: number, i: number): number {
    return hz(this.tuning.tonic(near, this.transpose) + CHORD[i]!);
  }
}

type Recipe = (v: Voice, n: Notes, o: SfxOptions, count: number) => void;

interface Effect {
  play: Recipe;
  /** Brings the effect to its place in the mix; measured with dev/audio.html. */
  level: number;
  /** Share sent to the little room. */
  room: number;
  /** Seconds before the same effect may start again. */
  gap: number;
  /** When all voices are taken, a less important one makes room. */
  rank: 0 | 1 | 2;
}

/** Steps up, and starts again at the bottom after `span` steps. */
const wrap = (step: number, span: number): number => ((Math.floor(step) % span) + span) % span;

const sparkle = (v: Voice, n: Notes, at: number, count: number, gain: number): void => {
  for (let i = 0; i < count; i++) {
    v.bell(at + i * 0.045 * vary(0.2), 0.35, n.scale(91, wrap(i * 3 + 1, 7)), gain * (1 - i / (count * 1.6)), (i % 2 ? 1 : -1) * 0.4);
  }
};

const crunch = (v: Voice, at: number, gain: number): void => {
  for (let i = 0; i < 4; i++) {
    v.noise(at + i * 0.022 * vary(0.3), 0.03, 2600 * vary(0.35), { q: 1.6, gain: gain * (1 - i * 0.18), attack: 0.001 });
  }
};

const giggle = (v: Voice, at: number, base: number, count: number, gain: number): void => {
  for (let i = 0; i < count; i++) {
    const f = base * 2 ** (([0, 3, 1, 4, 2][i % 5]! - i * 0.4) / 12);
    v.mouth(at + i * 0.085, 0.07, f * 1.12, f * 0.94, 'e', 'i', gain * (1 - i * 0.12));
  }
};

/** Two warm notes that press together, swell and let go. */
const squeeze = (v: Voice, n: Notes, near: number, degree: number, seconds: number): void => {
  for (const [k, pan] of [[degree, -0.25], [degree + 2, 0.25]] as const) {
    const f = n.scale(near, k);
    v.tone(0, seconds, f * 0.89, { to: f, glide: 0.13, wave: 'round', gain: 0.4, attack: 0.05, release: seconds * 0.6, pan,
      cut: 500, cutTo: 2200, vibrato: { hz: 6.5, cents: 14, delay: 0.16 } });
    v.tone(0.05, seconds, f * 2, { gain: 0.1, attack: 0.09, pan });
  }
  v.tone(0, seconds * 0.8, n.scale(near - 12, degree), { wave: 'soft', gain: 0.35, attack: 0.03 });
  v.noise(0, 0.2, 700, { to: 1500, q: 0.8, gain: 0.1, attack: 0.08 });
};

const bubble = (v: Voice, at: number, low: number, high: number, seconds: number, gain: number, pan = 0): void => {
  v.tone(at, seconds, low, { to: high, glide: seconds * 0.7, gain, attack: 0.004, pan });
  v.tone(at, seconds * 0.6, low * 2, { to: high * 2, glide: seconds * 0.5, gain: gain * 0.2, attack: 0.004, pan });
};

const ABILITY: Record<CharId, { level: number; play: Recipe }> = {
  // The needle lands, then the floor drops
  gemma: { level: 0.22, play: (v, n) => {
    v.noise(0, 0.07, 900, { to: 2600, q: 3, gain: 0.35 });
    v.noise(0.08, 0.07, 2600, { to: 700, q: 3, gain: 0.3 });
    const f = n.chord(33, 0);
    v.tone(0.17, 1.15, f * 4, { to: f, glide: 0.45, gain: 1, attack: 0.006, release: 0.7 });
    v.tone(0.17, 0.9, f * 8, { to: f * 2, glide: 0.45, wave: 'round', gain: 0.35, attack: 0.006, release: 0.6, cut: 900, cutTo: 260 });
    v.noise(0.17, 0.3, 300, { to: 90, type: 'lowpass', gain: 0.5 });
  } },
  neon: { level: 0.4, play: (v, n) => {
    v.noise(0, 0.5, 350, { to: 3200, q: 0.9, gain: 0.45, attack: 0.3, pan: -0.5 });
    v.noise(0.34, 0.6, 3200, { to: 500, q: 0.9, gain: 0.4, attack: 0.03, pan: 0.5 });
    for (const detune of [-9, 9]) {
      v.tone(0, 0.95, n.chord(57, 0), { to: n.chord(57, 5), glide: 0.42, wave: 'round', detune, gain: 0.32, attack: 0.08, release: 0.45,
        cut: 600, cutTo: 3000, vibrato: { hz: 5.5, cents: 12, delay: 0.45 }, pan: detune / 20 });
    }
  } },
  mini: { level: 0.64, play: (v, n) => {
    for (const [i, pan] of [[0, -0.6], [1, 0.6]] as const) {
      const f = n.chord(72, i * 2);
      bubble(v, i * 0.13, f * 0.42, f * 1.25, 0.085, 0.9, pan);
      v.noise(i * 0.13 + 0.05, 0.03, 1900, { q: 1.2, gain: 0.35, pan });
      v.bell(i * 0.13 + 0.07, 0.4, f * 2, 0.18, pan);
    }
  } },
  // A clock that thinks harder and harder
  dipsy: { level: 0.46, play: (v, n) => {
    let at = 0;
    for (let i = 0; i < 7; i++) {
      const f = i % 2 ? 1150 : 1530;
      v.tone(at, 0.05, f, { to: f * 0.93, gain: 0.65, attack: 0.001 });
      v.noise(at, 0.018, 3000, { q: 2, gain: 0.3, attack: 0.001 });
      at += 0.075 * 1.36 ** i;
    }
    v.tone(0.1, 1.35, n.chord(60, 2), { to: n.chord(48, 2), glide: 1.15, wave: 'soft', gain: 0.22, attack: 0.2, release: 0.6,
      vibrato: { hz: 3, cents: 25 } });
  } },
  kimi: { level: 0.41, play: (v, n) => {
    for (let i = 0; i < 14; i++) {
      const pan = (i / 13) * 1.2 - 0.6;
      const f = n.scale(60, i);
      v.tone(i * 0.042, 0.85, f, { wave: 'soft', gain: 0.4 * (1 - i * 0.025), attack: 0.002, pan });
      v.tone(i * 0.042, 0.12, f * 3, { gain: 0.07, attack: 0.001, pan });
    }
  } },
  chonk: { level: 0.22, play: (v, n) => {
    const f = n.chord(41, 0);
    v.tone(0, 0.95, f * 0.8, { to: f * 2, glide: 0.16, wave: 'round', gain: 0.9, attack: 0.006, release: 0.75, cut: 1500, cutTo: 420,
      vibrato: { hz: 9.5, cents: 260, delay: 0.02 } });
    v.tone(0, 0.5, f * 1.5, { to: f, gain: 0.7, attack: 0.004 });
    v.noise(0, 0.12, 260, { type: 'lowpass', gain: 0.6 });
  } },
  inky: { level: 0.56, play: (v, n) => {
    const f = n.chord(74, 0);
    bubble(v, 0, f * 0.95, f * 0.6, 0.06, 0.5, -0.2);
    bubble(v, 0.05, f * 0.55, f * 1.6, 0.11, 0.9, -0.2);
    bubble(v, 0.3, f * 0.75, f * 2, 0.08, 0.45, 0.35);
    bubble(v, 0.46, f * 0.9, f * 2.4, 0.06, 0.25, 0.1);
    v.noise(0.04, 0.14, 900, { type: 'lowpass', gain: 0.18, attack: 0.02 });
  } },
  claude: { level: 0.35, play: (v, n) => {
    [[0, 0], [2, -0.35], [3, 0.35], [6, 0.12]].forEach(([d, pan], i) => {
      const f = n.scale(57, d!);
      for (const detune of [-6, 6]) {
        v.tone(i * 0.035, 1.7, f, { wave: 'round', detune, gain: 0.2, attack: 0.22, release: 1.1, pan: pan! + detune / 60, cut: 420, cutTo: 1900 });
      }
    });
    v.tone(0, 1.6, n.scale(45, 0), { wave: 'soft', gain: 0.35, attack: 0.12, release: 1.1 });
    v.bell(0.24, 1.1, n.scale(81, 2), 0.13, 0.2);
    v.bell(0.42, 1.1, n.scale(81, 3), 0.1, -0.2);
  } },
};

/** Where each chibi's voice sits (MIDI note), and the vowels she favours. */
const BABBLE: Record<CharId, { near: number; vowels: Vowel[] }> = {
  gemma: { near: 76, vowels: ['o', 'a', 'i'] },
  neon: { near: 67, vowels: ['u', 'o', 'a'] },
  mini: { near: 82, vowels: ['i', 'a', 'i'] },
  dipsy: { near: 72, vowels: ['e', 'u', 'a'] },
  kimi: { near: 74, vowels: ['u', 'a', 'o'] },
  chonk: { near: 62, vowels: ['a', 'o', 'a'] },
  inky: { near: 70, vowels: ['u', 'u', 'o'] },
  claude: { near: 69, vowels: ['a', 'e', 'o'] },
};

const EFFECTS: Record<SfxName, Effect> = {
  // Heard a few times a second for minutes: two tiny syllables, no edge, no tail
  chomp: {
    level: 0.2, room: 0, gap: 0.045, rank: 0,
    play: (v, n, o, count) => {
      const f = n.scale(64, wrap((o.step ?? count % 3) / 2, 8)) * vary(0.007);
      const g = vary(0.12);
      if (count % 2 === 0) {
        v.mouth(0, 0.085, f * 0.84, f, 'u', 'a', 0.75 * g);
        v.tone(0.004, 0.08, f * 0.84, { to: f, glide: 0.045, wave: 'soft', gain: 0.6 * g, attack: 0.012, release: 0.045 });
      } else {
        v.noise(0, 0.014, 1700, { q: 1.2, gain: 0.3 * g, attack: 0.002 });
        v.mouth(0.006, 0.07, f * 1.02, f * 0.8, 'a', 'o', 0.7 * g);
        v.tone(0.006, 0.065, f, { to: f * 0.8, wave: 'soft', gain: 0.55 * g, attack: 0.006, release: 0.045 });
      }
    },
  },
  macaron: {
    level: 0.34, room: 0.15, gap: 0.05, rank: 1,
    play: (v, n) => {
      crunch(v, 0, 0.8);
      v.tone(0, 0.09, n.scale(64, 0), { to: n.scale(64, 2), wave: 'soft', gain: 0.5 });
      sparkle(v, n, 0.05, 3, 0.4);
    },
  },
  cake: {
    level: 0.37, room: 0.25, gap: 0.2, rank: 2,
    play: (v, n) => {
      v.tone(0, 0.22, n.chord(45, 3), { to: n.chord(45, 0), glide: 0.08, gain: 0.7 });
      for (let i = 0; i < 7; i++) {
        const pan = (i % 2 ? 0.3 : -0.3) * (i / 6);
        v.tone(i * 0.062, 0.42, n.chord(65, i), { wave: 'soft', gain: 0.5, pan });
        v.bell(i * 0.062, 0.3, n.chord(77, i), 0.13, -pan);
      }
      for (const i of [3, 4, 5]) v.tone(0.44, 0.8, n.chord(65, i), { wave: 'round', gain: 0.2, attack: 0.02, cut: 2600 });
      sparkle(v, n, 0.46, 5, 0.22);
    },
  },
  cakeEnding: {
    level: 0.34, room: 0.15, gap: 0.3, rank: 1,
    play: (v, n) => {
      for (let i = 0; i < 4; i++) v.tone(i * 0.13, 0.16, n.scale(76, i % 2 ? 2 : 3), { wave: 'soft', gain: 0.5 - i * 0.07 });
    },
  },
  cakeOver: {
    level: 0.28, room: 0.2, gap: 0.3, rank: 1,
    play: (v, n) => {
      [3, 2, 0].forEach((d, i) => v.tone(i * 0.095, 0.32, n.scale(69, d), { wave: 'soft', gain: 0.5, cut: 2400 - i * 600 }));
    },
  },
  treat: {
    level: 0.32, room: 0.2, gap: 0.1, rank: 2,
    play: (v, n) => {
      crunch(v, 0, 0.6);
      [0, 2, 5].forEach((d, i) => {
        v.tone(0.03 + i * 0.075, 0.34, n.scale(69, d), { wave: 'soft', gain: 0.55 });
        v.bell(0.03 + i * 0.075, 0.4, n.scale(81, d), 0.16);
      });
    },
  },
  favourite: {
    level: 0.35, room: 0.25, gap: 0.1, rank: 2,
    play: (v, n) => {
      crunch(v, 0, 0.6);
      [0, 2, 3, 5, 7].forEach((d, i) => {
        v.tone(0.03 + i * 0.07, 0.42, n.scale(69, d), { wave: 'soft', gain: 0.5 });
        v.bell(0.03 + i * 0.07, 0.45, n.scale(81, d), 0.16, (i % 2 ? 1 : -1) * 0.3);
      });
      for (const i of [3, 4, 5]) v.tone(0.4, 0.7, n.chord(69, i), { wave: 'round', gain: 0.17, attack: 0.02, cut: 2600, vibrato: { hz: 6, cents: 12 } });
      sparkle(v, n, 0.42, 6, 0.22);
    },
  },
  treatSpawn: {
    level: 0.25, room: 0.35, gap: 0.2, rank: 1,
    play: (v, n) => {
      v.bell(0, 0.5, n.scale(81, 2), 0.6, -0.2);
      v.bell(0.11, 0.7, n.scale(81, 5), 0.6, 0.2);
    },
  },
  hugFriend: {
    level: 0.36, room: 0.25, gap: 0.15, rank: 2,
    play: (v, n, o) => {
      squeeze(v, n, 65, wrap(o.step ?? 0, 5), 0.8);
      v.bell(0.3, 0.6, n.scale(89, 0), 0.12, 0.2);
      v.bell(0.38, 0.6, n.scale(89, 2), 0.1, -0.2);
    },
  },
  hugGloomy: {
    level: 0.37, room: 0.2, gap: 0.12, rank: 2,
    play: (v, n, o) => {
      const step = wrap(o.step ?? 0, 8);
      squeeze(v, n, 62, step, 0.6);
      giggle(v, 0.24, n.scale(74, Math.min(step, 5)), 4, 0.42);
    },
  },
  groupHug: {
    level: 0.39, room: 0.3, gap: 0.5, rank: 2,
    play: (v, n) => {
      const horn = (at: number, seconds: number, tones: number[], gain: number): void => {
        for (const i of tones) {
          v.tone(at, seconds, n.chord(62, i), { wave: 'round', gain, attack: 0.018, release: seconds * 0.5, cut: 1100, cutTo: 2600, pan: (i % 3) * 0.3 - 0.3 });
        }
      };
      horn(0, 0.13, [0, 1, 2], 0.24);
      horn(0.15, 0.13, [0, 1, 2], 0.24);
      horn(0.3, 0.2, [1, 2, 3], 0.26);
      horn(0.52, 1.15, [2, 3, 4, 5], 0.26);
      for (const at of [0, 0.3, 0.52]) v.tone(at, at > 0.5 ? 0.7 : 0.2, n.chord(45, 0), { wave: 'soft', gain: 0.4 });
      sparkle(v, n, 0.55, 8, 0.2);
      giggle(v, 0.75, n.scale(74, 2), 5, 0.22);
    },
  },
  gloomyHome: {
    level: 0.36, room: 0.25, gap: 0.08, rank: 1,
    play: (v, n) => {
      bubble(v, 0, n.scale(69, 3), n.scale(69, 5), 0.08, 0.6);
      v.tone(0.09, 0.25, n.scale(69, 2), { wave: 'soft', gain: 0.45 });
    },
  },
  friendLost: {
    level: 0.54, room: 0.25, gap: 0.2, rank: 1,
    play: (v, n) => {
      v.noise(0, 0.32, 1500, { to: 280, type: 'lowpass', gain: 0.55, attack: 0.02 });
      v.mouth(0.03, 0.2, n.scale(74, 3), n.scale(74, 1), 'a', 'o', 0.45);
      v.tone(0.2, 0.35, n.scale(69, 1), { to: n.scale(69, 0), glide: 0.12, wave: 'soft', gain: 0.35 });
    },
  },
  // A dropped cushion, not a dropped piano
  heartLost: {
    level: 0.17, room: 0.3, gap: 0.5, rank: 2,
    play: (v, n) => {
      v.tone(0, 0.62, n.scale(64, 3), { to: n.scale(52, 3), glide: 0.4, wave: 'soft', gain: 0.8, attack: 0.02, release: 0.35, cut: 1500, cutTo: 420,
        vibrato: { hz: 7, cents: 45, delay: 0.12 } });
      v.mouth(0.02, 0.4, n.scale(69, 3), n.scale(57, 3), 'o', 'u', 0.3);
      v.tone(0.52, 0.6, n.scale(57, 2), { to: n.scale(57, 1), glide: 0.18, wave: 'soft', gain: 0.4, attack: 0.03, release: 0.4, cut: 900 });
    },
  },
  heartGained: {
    level: 0.34, room: 0.25, gap: 0.3, rank: 2,
    play: (v, n) => {
      for (const at of [0, 0.15]) v.tone(at, 0.16, n.chord(45, 2), { to: n.chord(45, 0), glide: 0.07, gain: 0.7 });
      [2, 3, 5].forEach((d, i) => {
        v.tone(0.26 + i * 0.09, 0.5, n.scale(69, d), { wave: 'soft', gain: 0.5 });
        v.bell(0.26 + i * 0.09, 0.6, n.scale(81, d), 0.16);
      });
    },
  },
  abilityReady: {
    level: 0.3, room: 0.35, gap: 0.3, rank: 1,
    play: (v, n) => {
      v.bell(0, 0.4, n.scale(76, 0), 0.5, -0.15);
      v.bell(0.08, 0.8, n.scale(76, 3), 0.55, 0.15);
      v.tone(0.08, 0.6, n.scale(64, 3), { wave: 'round', gain: 0.18, attack: 0.05, cut: 1400 });
    },
  },
  // The level comes on top of the character's own
  ability: {
    level: 1, room: 0.25, gap: 0.2, rank: 2,
    play: (v, n, o, count) => ABILITY[o.char ?? 'claude'].play(v, n, o, count),
  },
  combo: {
    level: 0.35, room: 0.25, gap: 0.15, rank: 1,
    play: (v, n, o) => {
      const lift = wrap(o.step ?? 0, 6);
      for (let i = 0; i < 4; i++) v.tone(i * 0.05, 0.22, n.scale(69, lift + i), { wave: 'soft', gain: 0.45 });
      v.bell(0.2, 0.7, n.scale(81, lift + 2), 0.45);
    },
  },
  warp: {
    level: 0.33, room: 0.3, gap: 0.12, rank: 1,
    play: (v, n) => {
      v.noise(0, 0.38, 500, { to: 2400, q: 1, gain: 0.35, attack: 0.16 });
      v.tone(0, 0.2, n.scale(64, 0), { to: n.scale(76, 3), wave: 'soft', gain: 0.4, attack: 0.03, release: 0.06, pan: -0.4 });
      v.tone(0.17, 0.24, n.scale(76, 3), { to: n.scale(76, 0), wave: 'soft', gain: 0.4, attack: 0.03, pan: 0.4 });
    },
  },
  refill: {
    level: 0.38, room: 0.35, gap: 0.5, rank: 1,
    play: (v, n) => {
      for (let i = 0; i < 10; i++) v.bell(i * 0.06, 0.55, n.scale(72, i), 0.36, Math.sin(i * 1.9) * 0.5);
    },
  },
  ready: {
    level: 0.33, room: 0.2, gap: 0.5, rank: 2,
    play: (v, n) => {
      [0, 2].forEach((d, i) => {
        v.tone(i * 0.2, 0.36, n.scale(65, d), { wave: 'soft', gain: 0.6 });
        v.bell(i * 0.2, 0.36, n.scale(77, d), 0.16);
      });
    },
  },
  go: {
    level: 0.35, room: 0.25, gap: 0.5, rank: 2,
    play: (v, n) => {
      for (const i of [0, 1, 2, 3]) {
        const f = n.chord(65, i);
        v.tone(0, 0.6, f * 0.94, { to: f, glide: 0.05, wave: 'round', gain: 0.28, attack: 0.008, cut: 3000, cutTo: 900, pan: i * 0.2 - 0.3 });
      }
      v.bell(0.02, 0.7, n.chord(77, 3), 0.25);
      v.tone(0, 0.2, n.chord(45, 3), { to: n.chord(45, 0), glide: 0.06, gain: 0.6 });
    },
  },
  clear: {
    level: 0.29, room: 0.3, gap: 1, rank: 2,
    play: (v, n) => {
      const tune: [number, number, number][] = [[0, 0.14, 0], [0.16, 0.14, 2], [0.32, 0.14, 3], [0.48, 0.3, 5], [0.8, 0.14, 4], [0.96, 1.2, 5]];
      for (const [at, seconds, d] of tune) {
        v.tone(at, seconds + 0.12, n.scale(69, d), { wave: 'round', gain: 0.4, attack: 0.01, release: seconds * 0.7, cut: 2800 });
        v.bell(at, seconds + 0.3, n.scale(81, d), 0.13);
      }
      for (const i of [0, 1, 2]) {
        v.tone(0.48, 0.32, n.chord(57, i), { wave: 'round', gain: 0.18, attack: 0.02, release: 0.12, cut: 1500, pan: i * 0.4 - 0.4 });
        v.tone(0.96, 1.4, n.chord(57, i), { wave: 'round', gain: 0.2, attack: 0.02, release: 0.9, cut: 1800, pan: i * 0.4 - 0.4 });
      }
      v.tone(0.96, 1.0, n.chord(45, 0), { wave: 'soft', gain: 0.45 });
      sparkle(v, n, 1.0, 8, 0.18);
    },
  },
  // A lullaby cadence: the party is over, come again
  over: {
    level: 0.37, room: 0.35, gap: 1, rank: 2,
    play: (v, n) => {
      [5, 4, 3, 2].forEach((d, i) => v.tone(i * 0.24, 0.55, n.scale(65, d), { wave: 'soft', gain: 0.5, attack: 0.012, cut: 2200 - i * 350 }));
      for (const i of [0, 1, 2]) v.tone(0.98, 1.5, n.chord(53, i), { wave: 'round', gain: 0.24, attack: 0.09, release: 1.1, cut: 900, pan: i * 0.4 - 0.4 });
      v.bell(1.2, 1.1, n.scale(77, 5), 0.14);
    },
  },
  star: {
    level: 0.26, room: 0.35, gap: 0.08, rank: 1,
    play: (v, n, o) => {
      const d = wrap(o.step ?? 0, 6) * 2;
      v.bell(0, 0.9, n.scale(76, d), 0.6);
      v.tone(0, 0.4, n.scale(64, d), { wave: 'soft', gain: 0.35 });
      sparkle(v, n, 0.06, 4, 0.16);
    },
  },
  uiMove: {
    level: 0.27, room: 0, gap: 0.03, rank: 0,
    play: (v, n) => { v.tone(0, 0.055, n.scale(81, 0), { wave: 'soft', gain: 0.6, attack: 0.002 }); },
  },
  uiSelect: {
    level: 0.22, room: 0.12, gap: 0.05, rank: 1,
    play: (v, n) => {
      v.tone(0, 0.1, n.scale(74, 0), { wave: 'soft', gain: 0.6 });
      v.tone(0.055, 0.22, n.scale(74, 3), { wave: 'soft', gain: 0.6 });
    },
  },
  uiBack: {
    level: 0.22, room: 0.1, gap: 0.05, rank: 1,
    play: (v, n) => {
      v.tone(0, 0.09, n.scale(74, 2), { wave: 'soft', gain: 0.55 });
      v.tone(0.055, 0.18, n.scale(74, 0), { wave: 'soft', gain: 0.55, cut: 1800 });
    },
  },
  uiToggle: {
    level: 0.3, room: 0.05, gap: 0.05, rank: 1,
    play: (v, n) => {
      v.noise(0, 0.015, 2200, { q: 1.5, gain: 0.35, attack: 0.001 });
      v.tone(0.004, 0.11, n.scale(79, 1), { wave: 'soft', gain: 0.55 });
    },
  },
  uiType: {
    level: 0.22, room: 0, gap: 0.035, rank: 0,
    play: (v, n, o, count) => {
      const who = BABBLE[o.char ?? 'claude'];
      const f = n.scale(who.near, Math.floor(Math.random() * 3)) * vary(0.01);
      const a = who.vowels[count % who.vowels.length]!;
      v.mouth(0, 0.062, f * 0.95, f * 1.04, a, who.vowels[(count + 1) % who.vowels.length]!, 0.8);
      v.tone(0, 0.055, f, { wave: 'soft', gain: 0.35, attack: 0.008, release: 0.03 });
    },
  },
};

export const SFX_NAMES = Object.keys(EFFECTS) as SfxName[];
const MAX_VOICES = 24;

interface Playing { voice: Voice; rank: number; links: AudioNode[] }

/** Plays the effects of `EFFECTS` into `destination`, a limited number at a time. */
export class SfxPlayer {
  readonly tuning = new Tuning();
  /** Semitones the music is transposed by at the moment, so that effects stay in tune with it. */
  transpose = 0;
  private readonly ctx: BaseAudioContext;
  private readonly out: AudioNode;
  private readonly room: ConvolverNode;
  private readonly kit: Palette;
  private readonly playing: Playing[] = [];
  private readonly last = new Map<string, number>();
  private readonly counts = new Map<SfxName, number>();

  constructor(ctx: BaseAudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.out = destination;
    this.kit = new Palette(ctx);
    this.room = new ConvolverNode(ctx, { buffer: smallRoom(ctx) });
    this.room.connect(destination);
  }

  get voices(): number {
    return this.playing.length;
  }

  /** Start an effect; false when it was left out (repeated too soon, or no voice free). `at`: context time, default now. */
  play(name: SfxName, o: SfxOptions = {}, at = this.ctx.currentTime): boolean {
    const fx = EFFECTS[name];
    // Speech of two chibis may overlap, the same effect twice in one frame may not
    const id = o.char ? `${name}:${o.char}` : name;
    if (at - (this.last.get(id) ?? -Infinity) < fx.gap) return false;
    if (!this.makeRoom(fx.rank, at)) return false;
    this.last.set(id, at);
    const count = this.counts.get(name) ?? 0;
    this.counts.set(name, count + 1);

    const voice = new Voice(this.ctx, this.kit, at);
    fx.play(voice, new Notes(this.tuning, this.transpose), o, count);
    const level = fx.level * (name === 'ability' ? ABILITY[o.char ?? 'claude'].level : 1);
    voice.out.gain.setValueAtTime(level * Math.max(0, o.gain ?? 1), at);
    const links: AudioNode[] = [voice.out];
    let tail: AudioNode = voice.out;
    if (o.pan) {
      const pan = new StereoPannerNode(this.ctx, { pan: Math.max(-1, Math.min(1, o.pan)) * 0.8 });
      links.push(pan);
      tail = tail.connect(pan);
    }
    tail.connect(this.out);
    if (fx.room > 0) {
      const send = new GainNode(this.ctx, { gain: fx.room });
      links.push(send);
      tail.connect(send).connect(this.room);
    }
    const entry: Playing = { voice, rank: fx.rank, links };
    this.playing.push(entry);
    voice.whenOver(() => {
      for (const l of links) l.disconnect();
      const i = this.playing.indexOf(entry);
      if (i >= 0) this.playing.splice(i, 1);
    });
    return true;
  }

  /** With every voice taken, end the least important one that is nearest its end anyway. */
  private makeRoom(rank: number, now: number): boolean {
    if (this.playing.length < MAX_VOICES) return true;
    let pick: Playing | null = null;
    for (const p of this.playing) {
      if (p.rank > rank) continue;
      if (!pick || p.rank < pick.rank || (p.rank === pick.rank && p.voice.end < pick.voice.end)) pick = p;
    }
    if (!pick) return false;
    pick.voice.cut(now);
    this.playing.splice(this.playing.indexOf(pick), 1);
    return true;
  }
}

/** A small, soft room: 0.9 s of noise that darkens as it fades. */
function smallRoom(ctx: BaseAudioContext): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * 0.9);
  const room = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = room.getChannelData(c);
    let low = 0;
    for (let i = Math.floor(ctx.sampleRate * 0.008); i < n; i++) {
      const x = i / n;
      low += (Math.random() * 2 - 1 - low) * (0.5 - 0.42 * x);
      d[i] = low * (1 - x) * Math.exp(-5 * x);
    }
  }
  return room;
}
