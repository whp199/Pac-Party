// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Shared contracts between the simulation, the renderer, the audio engine and the UI.
 *
 * Coordinates: the maze is a grid of `w` by `h` cells. `x` grows to the right (east), `y` grows down
 * (south). An entity standing in the centre of cell (3, 5) has x = 3, y = 5. One cell is one world
 * unit; the renderer maps grid (x, y) to three.js (x, 0, y). Up in the world is +Y in three.js.
 */

export type CharId = 'gemma' | 'neon' | 'mini' | 'dipsy' | 'kimi' | 'chonk' | 'inky' | 'claude';
export const CHAR_IDS: readonly CharId[] = ['gemma', 'neon', 'mini', 'dipsy', 'kimi', 'chonk', 'inky', 'claude'];

export type ThemeId = 'pastel_bakery' | 'neon_arcade' | 'tea_garden';
export const THEME_IDS: readonly ThemeId[] = ['pastel_bakery', 'neon_arcade', 'tea_garden'];

/** The four grumpy gremlins that roam the maze. They are never fought, only hugged. */
export type GloomyKind = 'oomi' | 'loopy' | 'laggy' | 'slop';
export const GLOOMY_KINDS: readonly GloomyKind[] = ['oomi', 'loopy', 'laggy', 'slop'];

export type TreatKind =
  | 'shortcake' | 'donut_pink' | 'donut_choco' | 'cupcake' | 'matcha_roll'
  | 'macaron_tower' | 'berry_tart' | 'cinnamon_roll' | 'giant_cake';

export type Mode = 'tour' | 'endless' | 'cozy';

/** 0 up (north, -y), 1 right (+x), 2 down (+y), 3 left (-x). */
export type Dir = 0 | 1 | 2 | 3;
export const DX: readonly number[] = [0, 1, 0, -1];
export const DY: readonly number[] = [-1, 0, 1, 0];
export const opposite = (d: Dir): Dir => ((d + 2) & 3) as Dir;

// ---------------------------------------------------------------------------------------------- maze

export const enum Tile { Floor = 0, Wall = 1, Nook = 2, Door = 3 }
/** What lies on a floor cell. */
export const enum Pellet { None = 0, Sugar = 1, Macaron = 2, Cake = 3 }

export interface Cell { x: number; y: number }

/** A parsed, validated maze. Index a cell as `y * w + x`. */
export interface Maze {
  id: string;
  name: string;
  w: number;
  h: number;
  tiles: Uint8Array;
  /** Initial pellets (values of `Pellet`). */
  pellets: Uint8Array;
  /** Where players start. Player 2 uses the second one (always present). */
  starts: [Cell, Cell];
  /** Cells where friends may first appear. At least 6. */
  friendSpots: Cell[];
  /** Cell where bonus treats appear. */
  treatSpot: Cell;
  /** Inner cells of the gloomies' nook, and the floor cell just outside its door. */
  nook: Cell[];
  nookExit: Cell;
  /** Rows (y) that wrap around left and right. */
  tunnels: number[];
}

// ---------------------------------------------------------------------------------------- simulation

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

export interface StageTuning {
  /** Cells per second. */
  playerSpeed: number;
  gloomySpeed: number;
  /** How many gloomies, 0..4, in the order of GLOOMY_KINDS. */
  gloomies: number;
  /** Seconds gloomies stay shy after a party cake. */
  cakeTime: number;
  /** Friends wandering in the maze at the start, 0..7. */
  friends: number;
  /** Alternating scatter / chase durations in seconds; the last chase never ends. */
  waves: number[];
}

export interface PlayerSetup { char: CharId }

export interface SimConfig {
  mode: Mode;
  theme: ThemeId;
  maze: Maze;
  tuning: StageTuning;
  players: PlayerSetup[];         // 1 or 2
  seed: number;
  hearts: number;                 // shared by all players
  score: number;                  // carried over from the previous stage
}

export interface PlayerInput {
  /** Direction held or last pressed, or null for "keep going". */
  dir: Dir | null;
  /** True only on the step the ability button went down. */
  ability: boolean;
  /** `dir` was not pressed just now, its key is only still down: it must not cancel a turn asked for later. */
  held?: boolean;
}

export type PlayerStatus = 'ready' | 'run' | 'dizzy' | 'out';

export interface PlayerState {
  index: number;
  char: CharId;
  x: number; y: number;           // now
  px: number; py: number;         // one step ago, for interpolation
  dir: Dir;
  moving: boolean;
  speed: number;                  // current speed in cells per second
  status: PlayerStatus;
  /** Seconds of protection left after a bump. */
  safe: number;
  /** Friends following in a line, nearest first. */
  party: CharId[];
  /** Sugar meter 0..1. The ability is ready at 1. */
  sugar: number;
  /** Seconds left / total of the running ability; 0 when idle. */
  abilityLeft: number;
  abilityTotal: number;
  /** Seconds since the last bite, for the chomp animation. */
  sinceBite: number;
}

export type FriendStatus = 'wander' | 'follow' | 'poof';

export interface FriendState {
  char: CharId;
  x: number; y: number; px: number; py: number;
  dir: Dir;
  moving: boolean;
  status: FriendStatus;
  /** Player index while following, else -1. */
  owner: number;
  /** Place in the line, 0 = right behind the player. */
  slot: number;
  /** Seconds left of 'poof' (fading out at the old place, then in at the new one). */
  timer: number;
}

/**
 * nook: waiting at home. leave: on the way out. scatter / chase: the usual rounds.
 * shy: a party cake is active, the gloomy runs away and can be hugged. happy: was hugged, floats home.
 * stunned: frozen by an ability. calm: soothed by an ability, wanders about and is harmless.
 */
export type GloomyStatus = 'nook' | 'leave' | 'scatter' | 'chase' | 'shy' | 'happy' | 'stunned' | 'calm';

export interface GloomyState {
  kind: GloomyKind;
  x: number; y: number; px: number; py: number;
  dir: Dir;
  status: GloomyStatus;
  /** Seconds left in a timed status (stunned, calm). */
  timer: number;
}

export interface TreatState {
  id: number;
  kind: TreatKind;
  x: number; y: number;
  /** Seconds until it vanishes. */
  left: number;
}

/** Things abilities leave behind. */
export interface PropState {
  id: number;
  kind: 'ink' | 'decoy' | 'trail';
  x: number; y: number;
  dir: Dir;
  char: CharId;
  left: number;
  total: number;
}

export type SimPhase = 'ready' | 'play' | 'hug' | 'bump' | 'clear' | 'over';

export interface SimState {
  cfg: SimConfig;
  phase: SimPhase;
  /** Seconds left in a timed phase (ready, hug, bump, clear). */
  phaseLeft: number;
  /** Seconds of play so far. */
  time: number;
  tick: number;
  score: number;
  hearts: number;
  heartsLost: number;
  combo: number;
  comboLeft: number;
  bestCombo: number;
  hugs: number;
  gloomyHugs: number;
  pellets: Uint8Array;            // live, same layout as maze.pellets
  /** Increases whenever `pellets` changes other than by one bite (refills in cozy mode). */
  pelletsVersion: number;
  pelletsLeft: number;
  pelletsTotal: number;
  /** Seconds of party cake left, and how long it lasted at first. 0 = off. */
  cakeLeft: number;
  cakeTotal: number;
  /** Gloomies hugged on the current cake. */
  cakeHugs: number;
  /** 1 = normal; below 1 while Dipsy thinks (everything but the players slows down). */
  worldSpeed: number;
  players: PlayerState[];
  friends: FriendState[];
  gloomies: GloomyState[];
  treats: TreatState[];
  props: PropState[];
  /** Who hugs whom during the 'hug' phase. */
  hug: HugInfo | null;
}

export interface HugInfo {
  player: number;
  with: { type: 'friend'; char: CharId } | { type: 'gloomy'; kind: GloomyKind } | { type: 'player'; player: number };
  x: number; y: number;
}

export type SimEvent =
  | { type: 'ready' }
  | { type: 'go' }
  | { type: 'bite'; player: number; pellet: Pellet; x: number; y: number; points: number; combo: number }
  | { type: 'cake'; player: number; x: number; y: number; seconds: number }
  | { type: 'cakeEnding' }                                        // two seconds left
  | { type: 'cakeOver' }
  | { type: 'treatSpawn'; treat: TreatKind; x: number; y: number }
  | { type: 'treat'; player: number; treat: TreatKind; x: number; y: number; points: number; favourite: boolean }
  | { type: 'treatGone'; x: number; y: number }
  | { type: 'hugFriend'; player: number; friend: CharId; x: number; y: number; points: number; partySize: number }
  | { type: 'hugGloomy'; player: number; gloomy: GloomyKind; x: number; y: number; points: number; chain: number }
  | { type: 'groupHug'; player: number; points: number }          // all gloomies on one cake
  | { type: 'gloomyHome'; gloomy: GloomyKind }
  | { type: 'friendLost'; player: number; friend: CharId; x: number; y: number }
  | { type: 'heartLost'; player: number; x: number; y: number; heartsLeft: number }
  | { type: 'heartGained'; hearts: number }
  | { type: 'abilityReady'; player: number }
  | { type: 'ability'; player: number; char: CharId; x: number; y: number }
  | { type: 'abilityOver'; player: number; char: CharId }
  | { type: 'comboMilestone'; player: number; combo: number; points: number }
  | { type: 'warp'; x: number; y: number; toX: number; toY: number }
  | { type: 'refill' }                                            // cozy mode: new sweets everywhere
  | { type: 'clear'; result: StageResult }
  | { type: 'over'; result: StageResult };

export interface StageResult {
  score: number;
  time: number;
  hugs: number;
  gloomyHugs: number;
  bestCombo: number;
  partySize: number;
  heartsLost: number;
  hearts: number;
  /** Tour stars: cleared, everyone in the party line, no heart lost. */
  stars: [boolean, boolean, boolean];
}

// --------------------------------------------------------------------------------------------- audio

/** What the music is doing right now, from the beat map that JungleKit wrote with the track. */
export interface BeatInfo {
  playing: boolean;
  bpm: number;
  /** Beats since the start of the track, with fraction. */
  beat: number;
  /** 0..1 inside the current beat. */
  phase: number;
  bar: number;
  kick: number;                   // 0..1 envelopes
  snare: number;
  hat: number;
  energy: number;
  isDrop: boolean;
  isBreakdown: boolean;
}
export const SILENT_BEAT: BeatInfo = {
  playing: false, bpm: 120, beat: 0, phase: 0, bar: 0, kick: 0, snare: 0, hat: 0, energy: 0.4, isDrop: false, isBreakdown: false,
};

export type TrackId = 'title' | 'bakery' | 'arcade' | 'garden' | 'cozy';

export type SfxName =
  | 'chomp' | 'macaron' | 'cake' | 'cakeEnding' | 'cakeOver' | 'treat' | 'favourite' | 'treatSpawn'
  | 'hugFriend' | 'hugGloomy' | 'groupHug' | 'gloomyHome' | 'friendLost' | 'heartLost' | 'heartGained'
  | 'abilityReady' | 'ability' | 'combo' | 'warp' | 'refill' | 'ready' | 'go' | 'clear' | 'over' | 'star'
  | 'uiMove' | 'uiSelect' | 'uiBack' | 'uiToggle' | 'uiType';

export interface SfxOptions {
  /** Combo or chain step: raises the pitch along the track's scale. */
  step?: number;
  /** -1 left .. 1 right. */
  pan?: number;
  gain?: number;
  /** Flavours 'ability' and speech blips. */
  char?: CharId;
}

// -------------------------------------------------------------------------------------------- render

export type Quality = 'low' | 'medium' | 'high';

export type Expr = 'idle' | 'happy' | 'sparkle' | 'smug' | 'hug' | 'blink' | 'surprised' | 'dizzy' | 'determined';
export const EXPRS: readonly Expr[] = ['idle', 'happy', 'sparkle', 'smug', 'hug', 'blink', 'surprised', 'dizzy', 'determined'];

/** Pose of a chibi for one frame. Every field is in its natural resting range at 0 unless noted. */
export interface ChibiPose {
  /** Seconds, for idle sway and trailing hair. */
  t: number;
  /** 0 closed .. 1 wide open. */
  mouth: number;
  expr: Expr;
  /** -1 stretched tall .. 1 squashed flat. */
  squash: number;
  /** Height of the hop in units. */
  hop: number;
  /** 0 arms at rest .. 1 arms around someone. */
  hug: number;
  /** 0 standing .. 1 full trot; drives feet and trailing hair. */
  run: number;
  /** Lean into turns in radians. */
  lean: number;
  /** 0..1 white flash (protection after a bump, cake glow). */
  flash: number;
}
export const REST_POSE: ChibiPose = { t: 0, mouth: 0, expr: 'idle', squash: 0, hop: 0, hug: 0, run: 0, lean: 0, flash: 0 };
