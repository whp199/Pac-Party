// SPDX-License-Identifier: AGPL-3.0-or-later
/** Small seeded random generator (mulberry32). The whole simulation draws from it, never from Math.random. */
export class Rng {
  private s: number;

  constructor(seed: number) { this.s = Math.floor(seed) >>> 0; }

  /** 0 <= v < 1 */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Whole number, 0 <= v < n */
  int(n: number): number { return Math.floor(this.next() * n); }

  chance(p: number): boolean { return this.next() < p; }

  pick<T>(list: readonly T[]): T { return list[this.int(list.length)]!; }

  shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const v = list[i]!;
      list[i] = list[j]!;
      list[j] = v;
    }
    return list;
  }
}

/** Mixes numbers into one seed, so that neighbouring inputs give unrelated streams. */
export function mixSeed(a: number, b: number): number {
  let h = Math.imul(Math.floor(a) ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13) ^ Math.floor(b), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
