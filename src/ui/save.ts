// SPDX-License-Identifier: AGPL-3.0-or-later
/** Settings, stars and high scores in localStorage. Whatever is stored there, loading never fails. */
import { CHAR_IDS, type CharId, type Quality } from '../core/types';

export interface Settings {
  /** Volumes 0..1. */
  master: number;
  music: number;
  sfx: number;
  quality: Quality;
  camera: 'close' | 'classic';
  shake: boolean;
  flashes: boolean;
  fullscreen: boolean;
}

export type Stars = [boolean, boolean, boolean];

export interface SaveData {
  settings: Settings;
  /** By stage id. */
  stars: Record<string, Stars>;
  best: Record<string, number>;
  endlessBest: { score: number; mazes: number; char: CharId } | null;
  /** Who was played last: player 1, then player 2. */
  lastChars: CharId[];
  /** How often each chibi was hugged. */
  hugs: Record<CharId, number>;
  seenHelp: boolean;
}

export const SAVE_KEY = 'pac-party.save';
const VERSION = 1;

export function freshSave(): SaveData {
  return {
    settings: { master: 0.8, music: 0.8, sfx: 0.9, quality: 'high', camera: 'close', shake: true, flashes: true, fullscreen: false },
    stars: {},
    best: {},
    endlessBest: null,
    lastChars: [],
    hugs: Object.fromEntries(CHAR_IDS.map((id) => [id, 0])) as Record<CharId, number>,
    seenHelp: false,
  };
}

type Loose = Record<string, unknown>;

const record = (v: unknown): Loose => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Loose : {});
const bool = (v: unknown, or: boolean): boolean => (typeof v === 'boolean' ? v : or);
const count = (v: unknown, or = 0): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : or);
const unit = (v: unknown, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : or);
const oneOf = <T extends string>(v: unknown, all: readonly T[], or: T): T => (all.includes(v as T) ? v as T : or);
const isChar = (v: unknown): v is CharId => CHAR_IDS.includes(v as CharId);

/** Takes what makes sense from any value and fills the rest with defaults. */
export function readSave(raw: unknown): SaveData {
  const s = freshSave();
  const r = record(raw);
  const set = record(r.settings);
  const d = s.settings;
  s.settings = {
    master: unit(set.master, d.master),
    music: unit(set.music, d.music),
    sfx: unit(set.sfx, d.sfx),
    quality: oneOf(set.quality, ['low', 'medium', 'high'], d.quality),
    camera: oneOf(set.camera, ['close', 'classic'], d.camera),
    shake: bool(set.shake, d.shake),
    flashes: bool(set.flashes, d.flashes),
    fullscreen: bool(set.fullscreen, d.fullscreen),
  };
  for (const [id, v] of Object.entries(record(r.stars))) {
    if (Array.isArray(v)) s.stars[id] = [v[0] === true, v[1] === true, v[2] === true];
  }
  for (const [id, v] of Object.entries(record(r.best))) {
    const n = count(v);
    if (n > 0) s.best[id] = n;
  }
  const e = record(r.endlessBest);
  if (count(e.score) > 0) s.endlessBest = { score: count(e.score), mazes: count(e.mazes), char: isChar(e.char) ? e.char : 'gemma' };
  if (Array.isArray(r.lastChars)) s.lastChars = [...new Set(r.lastChars.filter(isChar))].slice(0, 2);
  const hugs = record(r.hugs);
  for (const id of CHAR_IDS) s.hugs[id] = count(hugs[id]);
  s.seenHelp = bool(r.seenHelp, false);
  return s;
}

export function loadSave(): SaveData {
  try {
    return readSave(JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null'));
  } catch {
    return freshSave();
  }
}

export function storeSave(s: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ version: VERSION, ...s }));
  } catch {
    // storage full or forbidden: the party goes on, only the score is forgotten
  }
}

/** Stage n of the tour is open when the one before it has its first star. */
export function stageOpen(s: SaveData, ids: readonly string[], n: number): boolean {
  return n <= 0 || s.stars[ids[n - 1]!]?.[0] === true;
}
