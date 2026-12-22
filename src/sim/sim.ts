// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The whole game without pictures or sounds. One `step` is 1/60 s; the same seed and the same inputs
 * always give the same party.
 *
 * Order inside a step of play: buttons, clocks, players and their bites, everybody else, then touches.
 * Of all that can happen at once the kind things come first: a hug is given before the stage can end,
 * and the stage can end before anybody is bumped.
 */
import { ROSTER } from '../core/roster';
import { THEMES } from '../core/themes';
import {
  CHAR_IDS, DX, DY, GLOOMY_KINDS, Pellet, SIM_DT, opposite, type CharId, type Dir, type FriendState, type GloomyState, type HugInfo,
  type Maze, type PlayerInput, type PlayerState, type PropState, type SimConfig, type SimEvent, type SimState, type StageResult,
  type TreatKind,
} from '../core/types';
import { distances, isOpen, wrapX } from './maze';
import { Rng, mixSeed } from './rng';
import { Trail, Walker, apart, cellOf, fade, gapX, mendSeam, place } from './walk';

const READY_TIME = 2.2;
/** After a lost heart nobody needs the long introduction again. */
const READY_AGAIN_TIME = 1.4;
const CLEAR_TIME = 2.4;
const BUMP_TIME = 1.4;
const HUG_FRIEND_TIME = 0.7;
const HUG_GLOOMY_TIME = 0.45;

const CORNER = 0.35;
const BITE_REACH = 0.4;
const TOUCH_BUMP = 0.6;
const TOUCH_HUG = 0.7;
const TOUCH_BIG = 0.95;

const LINE_GAP = 0.85;
const MAX_HEARTS = 5;
const HEART_EVERY = 20000;
const COMBO_TIME = 1.6;
const METER = 55;

const SAFE_TIME = 2;
/** After a hug or a Night Drive nobody is bumped at once. Too short to be shown. */
const GRACE_TIME = 0.4;
const BUMP_STUN = 1.5;
/** She fades out at once, then stays away for a while; otherwise the line would grow back faster than it shrinks. */
export const POOF_TIME = 12;
const POOF_FADE = 0.5;

const SHY_SPEED = 0.55;
const CALM_SPEED = 0.6;
const LEAVE_SPEED = 2.6;
const FLOAT_SPEED = 8;
const FRIEND_SPEED = 2.1;
const RELEASE_AT: readonly number[] = [0, 3, 7, 12];
const HOME_TIME = 3;
const LAG_TIME = 0.6;
const DASH_TIME = 1.6;
const DASH_SPEED = 1.35;

const TREAT_TIME = 10;
const TREAT_AT: readonly number[] = [0.35, 0.7];
const DROP_TIME = 12;
const DROP_PAUSE = 20;
const DROP_NEAR = 5;
const DROP_FAR = 12;

const BASS_RADIUS = 6;
const BASS_STUN = 4;
const DRIVE_SPEED = 1.7;
const TRAIL_TIME = 1.4;
const THINK_SPEED = 0.4;
const PULL_REACH = 5;
const PULL_EVERY = 0.12;
const INK_TIME = 7;
const INK_STUN = 2.5;
/** Whoever catches the wrong Mini stands there puzzled; the decoy stays. */
const DECOY_STUN = 2;
const GLOW_RADIUS = 7;

const PLAYER_HUG_PAUSE = 20;
/** Cozy: how long a friend who has just left the line enjoys her own way. */
const STROLL_TIME = 6;

/** What a player needs besides the public state. */
interface PlayerMind {
  want: Dir | null;
  /** The cell of the last turn, where a key that is still down from before must not turn her back. */
  turned: number;
  button: boolean;
  /** False until the first direction is pressed: nobody runs off on her own. */
  going: boolean;
  grace: number;
  trail: Trail;
  pullLeft: number;
  pullRing: number;
}

interface FriendMind {
  walker: Walker;
  /** Distance behind the player along her path, and the leftover from where they hugged. */
  lag: number;
  ox: number;
  oy: number;
  /** Seconds left standing around, or strolling without wanting a hug. */
  rest: number;
  stroll: number;
  jumped: boolean;
}

type GloomyPlace = 'home' | 'leaving' | 'out' | 'floating';

interface GloomyMind {
  where: GloomyPlace;
  walker: Walker;
  bedX: number;
  bedY: number;
  wait: number;
  shy: boolean;
  stun: number;
  calm: number;
  /** Laggy only: until the next lag, left of this one, left of the dash after it. */
  lagIn: number;
  lag: number;
  dash: number;
}

export class Sim {
  readonly state: SimState;
  private readonly maze: Maze;
  private readonly rng: Rng;
  private events: SimEvent[] = [];
  private readonly pm: PlayerMind[];
  private readonly fm: FriendMind[];
  private readonly gm: GloomyMind[];
  private nextId = 1;
  private nextHeart: number;
  private treatsServed = 0;
  private lastDrop = -Infinity;
  private lastPlayerHug = -Infinity;
  private playerHugLeft = 0;
  private wave = 0;
  private waveLeft = 0;
  private scatter = false;

  constructor(cfg: SimConfig) {
    const { maze, tuning } = cfg;
    this.maze = maze;
    this.rng = new Rng(mixSeed(cfg.seed, 1));
    this.nextHeart = (Math.floor(cfg.score / HEART_EVERY) + 1) * HEART_EVERY;
    const total = maze.pellets.reduce((n, p) => n + (p === Pellet.None ? 0 : 1), 0);

    const players = cfg.players.map(({ char }, index): PlayerState => ({
      index, char, x: 0, y: 0, px: 0, py: 0, dir: 3, moving: false, speed: 0, status: 'ready', safe: 0, party: [], sugar: 0,
      abilityLeft: 0, abilityTotal: 0, sinceBite: 99,
    }));
    this.pm = players.map(() => ({ want: null, turned: -1, button: false, going: false, grace: 0, trail: new Trail(maze), pullLeft: 0, pullRing: 0 }));

    const spots = this.rng.shuffle([...maze.friendSpots]);
    const chars = this.rng.shuffle(CHAR_IDS.filter((c) => !cfg.players.some((p) => p.char === c))).slice(0, tuning.friends);
    const friends = chars.map((char, i): FriendState => {
      const { x, y } = spots[i % spots.length]!;
      return { char, x, y, px: x, py: y, dir: this.rng.int(4) as Dir, moving: false, status: 'wander', owner: -1, slot: 0, timer: 0 };
    });
    this.fm = friends.map((f) => ({ walker: new Walker(maze, f), lag: 0, ox: 0, oy: 0, rest: this.rng.next(), stroll: 0, jumped: false }));

    const kinds = GLOOMY_KINDS.slice(0, tuning.gloomies);
    const xs = maze.nook.map((c) => c.x);
    const middle = maze.nookExit.x;
    const gap = Math.min(1.25, (Math.max(...xs) - Math.min(...xs)) / Math.max(1, kinds.length - 1));
    const gloomies = kinds.map((kind, i): GloomyState => {
      const x = middle + (i - (kinds.length - 1) / 2) * gap;
      const y = maze.nookExit.y + 2;
      return { kind, x, y, px: x, py: y, dir: 2, status: 'nook', timer: 0 };
    });
    this.gm = gloomies.map((g) => ({
      where: 'home', walker: new Walker(maze, g), bedX: g.x, bedY: g.y, wait: 0, shy: false, stun: 0, calm: 0, lagIn: 0, lag: 0, dash: 0,
    }));

    this.state = {
      cfg, phase: 'ready', phaseLeft: 0, time: 0, tick: 0, score: cfg.score, hearts: cfg.hearts, heartsLost: 0, combo: 0, comboLeft: 0,
      bestCombo: 0, hugs: 0, gloomyHugs: 0, pellets: maze.pellets.slice(), pelletsVersion: 0, pelletsLeft: total, pelletsTotal: total,
      cakeLeft: 0, cakeTotal: 0, cakeHugs: 0, worldSpeed: 1, players, friends, gloomies, treats: [], props: [], hug: null,
    };
    this.lineUp(READY_TIME);
  }

  /** Everything that happened since the last call. */
  drainEvents(): SimEvent[] {
    const { events } = this;
    if (events.length > 0) this.events = [];
    return events;
  }

  /** The music dropped: a celebration cake appears somewhere near, if it is time for one. */
  musicDrop(): void {
    const s = this.state;
    if (s.phase !== 'play' && s.phase !== 'hug') return;
    if (s.time - this.lastDrop < DROP_PAUSE || s.treats.some((t) => t.kind === 'giant_cake')) return;
    const { maze } = this;
    const near = this.rng.pick(s.players);
    const steps = distances(maze, [this.cell(near)]);
    const cells: number[] = [];
    for (let i = 0; i < steps.length; i++) {
      if (steps[i]! < DROP_NEAR || steps[i]! > DROP_FAR) continue;
      const x = i % maze.w;
      const y = (i - x) / maze.w;
      if (!s.treats.some((t) => t.x === x && t.y === y)) cells.push(i);
    }
    if (cells.length === 0) return;
    const i = this.rng.pick(cells);
    this.lastDrop = s.time;
    this.serve('giant_cake', i % maze.w, Math.floor(i / maze.w), DROP_TIME);
  }

  step(inputs: PlayerInput[]): void {
    const s = this.state;
    s.tick++;
    for (const b of s.players) { b.px = b.x; b.py = b.y; }
    for (const b of s.friends) { b.px = b.x; b.py = b.y; }
    for (const b of s.gloomies) { b.px = b.x; b.py = b.y; }
    for (let i = 0; i < s.players.length; i++) {
      const input = inputs[i];
      if (!input) continue;
      const mind = this.pm[i]!;
      if (input.dir !== null) {
        // standing at the start, an old key still means "go", and the turn tapped after it stays remembered
        if (input.held && this.outdated(s.players[i]!, mind, input.dir)) mind.going = true;
        else mind.want = input.dir;
      }
      // a press during a hug counts as soon as the world moves again; during "Ready?" it would be wasted
      if (input.ability && (s.phase === 'play' || s.phase === 'hug')) mind.button = true;
    }
    switch (s.phase) {
      case 'play': this.play(); break;
      case 'ready': if (this.phaseOver()) this.go(); break;
      case 'hug': if (this.phaseOver()) { s.phase = 'play'; s.hug = null; } break;
      case 'bump': if (this.phaseOver()) { if (s.hearts > 0) this.lineUp(READY_AGAIN_TIME); else this.gameOver(); } break;
      case 'clear': this.phaseOver(); break;
      case 'over': break;
    }
  }

  // ------------------------------------------------------------------------------------------ phases

  private emit(e: SimEvent): void { this.events.push(e); }

  private phaseOver(): boolean {
    const s = this.state;
    s.phaseLeft = Math.max(0, s.phaseLeft - SIM_DT);
    // sixtieths do not add up exactly
    if (s.phaseLeft < 1e-6) s.phaseLeft = 0;
    return s.phaseLeft === 0;
  }

  /** Everybody to the start, gloomies to the nook. Wandering friends stay where they are. */
  private lineUp(seconds: number): void {
    const s = this.state;
    s.phase = 'ready';
    s.phaseLeft = seconds;
    s.players.forEach((p, i) => {
      const mind = this.pm[i]!;
      const start = this.maze.starts[i]!;
      place(p, start.x, start.y);
      p.dir = i === 0 ? 3 : 1;
      p.moving = false;
      p.speed = 0;
      p.status = 'ready';
      p.safe = 0;
      mind.want = null;
      mind.turned = -1;
      mind.button = mind.going = false;
      mind.grace = 0;
      mind.trail.reset(p.x, p.y, p.dir, Math.ceil(CHAR_IDS.length * LINE_GAP) + 1);
    });
    s.friends.forEach((f, i) => {
      if (f.status !== 'follow') return;
      const mind = this.fm[i]!;
      const { trail } = this.pm[f.owner]!;
      mind.lag = (f.slot + 1) * LINE_GAP;
      mind.ox = mind.oy = 0;
      trail.sample(mind.lag);
      place(f, trail.x, trail.y);
      f.dir = s.players[f.owner]!.dir;
      f.moving = false;
    });
    s.gloomies.forEach((g, i) => {
      const mind = this.gm[i]!;
      place(g, mind.bedX, mind.bedY);
      g.dir = 2;
      mind.where = 'home';
      mind.wait = RELEASE_AT[i]!;
      mind.shy = false;
      mind.stun = mind.calm = mind.lag = mind.dash = 0;
      mind.lagIn = this.lagPause();
      this.showGloomy(g, mind);
    });
    this.wave = 0;
    const { waves } = s.cfg.tuning;
    this.scatter = waves.length > 0;
    this.waveLeft = waves[0] ?? Infinity;
    this.emit({ type: 'ready' });
  }

  private go(): void {
    const s = this.state;
    s.phase = 'play';
    for (const p of s.players) p.status = 'run';
    this.emit({ type: 'go' });
  }

  /** Ends whatever is running, so that neither music nor colours stay behind when a stage or a heart ends. */
  private calmDown(): void {
    const s = this.state;
    for (const p of s.players) this.endAbility(p);
    if (s.cakeLeft > 0) this.endCake();
    s.props.length = 0;
    s.worldSpeed = 1;
    s.combo = s.comboLeft = 0;
    s.hug = null;
    this.playerHugLeft = 0;
    for (const p of s.players) { p.moving = false; p.speed = 0; }
    for (const f of s.friends) f.moving = false;
  }

  private result(cleared: boolean): StageResult {
    const s = this.state;
    const inLine = s.friends.filter((f) => f.status === 'follow').length;
    return {
      score: s.score, time: s.time, hugs: s.hugs, gloomyHugs: s.gloomyHugs, bestCombo: s.bestCombo, partySize: inLine,
      heartsLost: s.heartsLost, hearts: s.hearts,
      stars: [cleared, cleared && inLine === s.friends.length, cleared && s.heartsLost === 0],
    };
  }

  private stageClear(): void {
    const s = this.state;
    this.calmDown();
    const inLine = s.players.reduce((n, p) => n + p.party.length, 0);
    // counted out one by one on the results screen, hence without the multiplier
    this.addPoints(500 * inLine + 1000 * s.hearts);
    s.phase = 'clear';
    s.phaseLeft = CLEAR_TIME;
    this.emit({ type: 'clear', result: this.result(true) });
  }

  private gameOver(): void {
    const s = this.state;
    s.phase = 'over';
    s.phaseLeft = 0;
    this.emit({ type: 'over', result: this.result(false) });
  }

  // -------------------------------------------------------------------------------------------- play

  private play(): void {
    const s = this.state;
    s.time += SIM_DT;
    s.players.forEach((p, i) => this.playerClocks(p, this.pm[i]!));
    const slow = s.players.some((p) => p.char === 'dipsy' && p.abilityLeft > 0);
    s.worldSpeed = slow ? THINK_SPEED : 1;
    const dt = SIM_DT * s.worldSpeed;
    this.worldClocks(dt);

    s.players.forEach((p, i) => this.movePlayer(p, this.pm[i]!));
    s.players.forEach((p, i) => this.pullSweets(p, this.pm[i]!));
    this.treats(dt);
    s.friends.forEach((f, i) => { if (f.status !== 'follow') this.moveFriend(f, this.fm[i]!, dt); });
    s.gloomies.forEach((g, i) => this.moveGloomy(g, this.gm[i]!, i, dt));
    this.props();

    if (this.hugs()) return;
    if (s.pelletsLeft === 0) {
      if (s.cfg.mode === 'cozy') this.refill();
      else { this.stageClear(); return; }
    }
    this.bumps();
  }

  private playerClocks(p: PlayerState, mind: PlayerMind): void {
    const s = this.state;
    if (mind.button) {
      mind.button = false;
      if (p.status === 'run' && p.sugar >= 1 && p.abilityLeft === 0) this.useAbility(p, mind);
    } else if (p.abilityLeft > 0) {
      p.abilityLeft = Math.max(0, p.abilityLeft - SIM_DT);
      if (p.abilityLeft < 1e-6) this.endAbility(p);
    }
    p.safe = Math.max(0, p.safe - SIM_DT);
    p.sinceBite += SIM_DT;
    mind.grace = Math.max(0, mind.grace - SIM_DT);
    if (p.index > 0) return;
    if (s.comboLeft > 0) {
      s.comboLeft = Math.max(0, s.comboLeft - SIM_DT);
      if (s.comboLeft === 0) s.combo = 0;
    }
    if (this.playerHugLeft > 0) {
      this.playerHugLeft -= SIM_DT;
      if (this.playerHugLeft <= 0) s.hug = null;
    }
  }

  private worldClocks(dt: number): void {
    const s = this.state;
    if (s.cakeLeft > 0) {
      const before = s.cakeLeft;
      s.cakeLeft = Math.max(0, before - dt);
      if (before > 2 && s.cakeLeft <= 2) this.emit({ type: 'cakeEnding' });
      if (s.cakeLeft === 0) this.endCake();
      return;                      // the rounds of the gloomies wait until the party is over
    }
    this.waveLeft -= dt;
    if (this.waveLeft > 0) return;
    const { waves } = s.cfg.tuning;
    this.wave++;
    this.waveLeft += waves[this.wave] ?? Infinity;
    const scatter = this.wave < waves.length && this.wave % 2 === 0;
    if (scatter === this.scatter) return;
    this.scatter = scatter;
    s.gloomies.forEach((g, i) => { if (g.status === 'scatter' || g.status === 'chase') this.gm[i]!.walker.turnRound(); });
  }

  // ----------------------------------------------------------------------------------------- players

  private cell(b: { x: number; y: number }): { x: number; y: number } {
    return { x: wrapX(this.maze, cellOf(b.x)), y: cellOf(b.y) };
  }

  private movePlayer(p: PlayerState, mind: PlayerMind): void {
    if (p.status !== 'run') { p.moving = false; p.speed = 0; return; }
    const { maze } = this;
    const cx = cellOf(p.x);
    const cy = cellOf(p.y);
    this.steer(p, mind, cx, cy);
    const drive = p.char === 'neon' && p.abilityLeft > 0;
    const speed = this.state.cfg.tuning.playerSpeed * (drive ? DRIVE_SPEED : 1);
    const reach = speed * SIM_DT;
    const dx = DX[p.dir]!;
    const dy = DY[p.dir]!;
    const past = (p.x - cx) * dx + (p.y - cy) * dy;
    let ahead = 0;
    if (mind.going) ahead = isOpen(maze, cx + dx, cy + dy) ? reach : Math.min(reach, Math.max(0, -past));
    // slide onto the middle of the lane after a cut corner
    const sx = dx === 0 ? fade(p.x - cx, reach) - (p.x - cx) : 0;
    const sy = dy === 0 ? fade(p.y - cy, reach) - (p.y - cy) : 0;
    const mx = dx * ahead + sx;
    const my = dy * ahead + sy;
    const length = Math.hypot(mx, my);
    p.moving = length > 1e-7;
    p.speed = p.moving ? speed : 0;
    if (p.moving) {
      p.x += mx;
      p.y += my;
      mind.trail.move(mx, my, length);
      const x = wrapX(maze, p.x);
      if (x !== p.x) {
        this.emit({ type: 'warp', x: p.x, y: p.y, toX: x, toY: p.y });
        p.x = x;
        mendSeam(maze, p);
      }
      const nx = cellOf(p.x);
      const ny = cellOf(p.y);
      if (nx !== cx || ny !== cy) this.leaveCell(p, cx, cy);
    }
    for (let i = 0; i < p.party.length; i++) this.moveFollower(p, mind, i, length);
    // also when she stands: cozy mode may just have put something under her feet
    const x = cellOf(p.x);
    const y = cellOf(p.y);
    if (Math.abs(p.x - x) <= BITE_REACH && Math.abs(p.y - y) <= BITE_REACH) this.bite(p, x, y);
  }

  /**
   * Is a key that is only still down older than what she is about to do? People hold one direction and tap
   * the next one early: the held key must neither cancel that turn nor undo it in the cell where it was taken.
   */
  private outdated(p: PlayerState, mind: PlayerMind, dir: Dir): boolean {
    if (mind.want !== null && mind.want !== p.dir) return dir === p.dir;
    return mind.turned === cellOf(p.y) * this.maze.w + cellOf(p.x);
  }

  /** Takes the wanted direction as soon as the maze allows it. */
  private steer(p: PlayerState, mind: PlayerMind, cx: number, cy: number): void {
    const { want } = mind;
    if (want === null) return;
    const free = isOpen(this.maze, cx + DX[want]!, cy + DY[want]!);
    if (!mind.going) {
      if (!free) return;
      mind.going = true;
    } else if (want === opposite(p.dir)) {
      // half a corridor is enough to turn back into
      const past = (p.x - cx) * DX[p.dir]! + (p.y - cy) * DY[p.dir]!;
      if (!free && past <= 0) return;
      mind.turned = -1;
    } else if (want !== p.dir) {
      const off = Math.abs(DX[p.dir] !== 0 ? p.x - cx : p.y - cy);
      if (!free || off > CORNER) return;
      mind.turned = cy * this.maze.w + cx;
    }
    p.dir = want;
    mind.want = null;
  }

  private leaveCell(p: PlayerState, x: number, y: number): void {
    if (p.abilityLeft === 0) return;
    if (p.char === 'neon') this.drop(p, 'trail', x, y, TRAIL_TIME);
    if (p.char === 'inky') {
      const old = this.state.props.find((q) => q.kind === 'ink' && q.x === x && q.y === y);
      if (old) old.left = old.total;
      else this.drop(p, 'ink', x, y, INK_TIME);
    }
  }

  private drop(p: PlayerState, kind: PropState['kind'], x: number, y: number, seconds: number): void {
    this.state.props.push({ id: this.nextId++, kind, x, y, dir: p.dir, char: p.char, left: seconds, total: seconds });
  }

  private moveFollower(p: PlayerState, mind: PlayerMind, slot: number, moved: number): void {
    const s = this.state;
    const i = s.friends.findIndex((f) => f.char === p.party[slot]);
    const f = s.friends[i]!;
    const fm = this.fm[i]!;
    // a new friend waits until the line has passed, then falls in behind it
    fm.lag = Math.min((slot + 1) * LINE_GAP, fm.lag + moved);
    fm.ox = fade(fm.ox, moved * 0.7);
    fm.oy = fade(fm.oy, moved * 0.7);
    mind.trail.sample(fm.lag);
    f.x = wrapX(this.maze, mind.trail.x + fm.ox);
    f.y = mind.trail.y + fm.oy;
    mendSeam(this.maze, f);
    const dx = f.x - f.px;
    const dy = f.y - f.py;
    f.moving = Math.abs(dx) + Math.abs(dy) > 1e-7;
    if (f.moving) f.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
  }

  // ------------------------------------------------------------------------------------------ sweets

  /** Adds points as they are and gives away the hearts that come with them. */
  private addPoints(points: number): void {
    const s = this.state;
    s.score += points;
    while (s.score >= this.nextHeart) {
      this.nextHeart += HEART_EVERY;
      if (s.hearts >= MAX_HEARTS || s.cfg.mode === 'cozy') continue;
      s.hearts++;
      this.emit({ type: 'heartGained', hearts: s.hearts });
    }
  }

  /** Points for something a player did: times one plus the friends in her line. Returns what it was worth. */
  private score(p: PlayerState, base: number): number {
    const points = base * (1 + p.party.length);
    this.addPoints(points);
    return points;
  }

  private addSugar(p: PlayerState, bites: number): void {
    if (p.abilityLeft > 0 || p.sugar >= 1) return;
    p.sugar = Math.min(1, p.sugar + bites / METER);
    // 55 fifty-fifths add up to a little less than one
    if (p.sugar < 1 - 1e-6) return;
    p.sugar = 1;
    this.emit({ type: 'abilityReady', player: p.index });
  }

  private bite(p: PlayerState, x: number, y: number): void {
    const s = this.state;
    const i = y * this.maze.w + x;
    const pellet = s.pellets[i] as Pellet;
    if (pellet === Pellet.None) return;
    s.pellets[i] = Pellet.None;
    s.pelletsLeft--;
    s.combo++;
    s.comboLeft = COMBO_TIME;
    s.bestCombo = Math.max(s.bestCombo, s.combo);
    p.sinceBite = 0;
    const points = this.score(p, pellet === Pellet.Cake ? 100 : pellet === Pellet.Macaron ? 50 : 10);
    this.emit({ type: 'bite', player: p.index, pellet, x, y, points, combo: s.combo });
    if (pellet === Pellet.Cake) this.startCake(p, x, y);
    else this.addSugar(p, pellet === Pellet.Macaron ? 5 : 1);
    if (s.combo % 50 === 0) this.emit({ type: 'comboMilestone', player: p.index, combo: s.combo, points: this.score(p, 500) });
    const eaten = 1 - s.pelletsLeft / s.pelletsTotal;
    if (this.treatsServed < TREAT_AT.length && eaten >= TREAT_AT[this.treatsServed]!) this.serveTreat();
  }

  private startCake(p: PlayerState, x: number, y: number): void {
    const s = this.state;
    const seconds = s.cfg.tuning.cakeTime;
    s.cakeLeft = s.cakeTotal = seconds;
    s.cakeHugs = 0;
    s.gloomies.forEach((g, i) => {
      const mind = this.gm[i]!;
      if (mind.where === 'floating') return;
      if (mind.where === 'out' && !mind.shy) mind.walker.turnRound();
      mind.shy = true;
      mind.lag = mind.dash = 0;
      this.showGloomy(g, mind);
    });
    this.emit({ type: 'cake', player: p.index, x, y, seconds });
  }

  private endCake(): void {
    const s = this.state;
    s.cakeLeft = s.cakeTotal = 0;
    s.gloomies.forEach((g, i) => { this.gm[i]!.shy = false; this.showGloomy(g, this.gm[i]!); });
    this.emit({ type: 'cakeOver' });
  }

  private serveTreat(): void {
    const s = this.state;
    const { x, y } = this.maze.treatSpot;
    // the spot is taken: the next bite asks again
    if (s.treats.some((t) => t.x === x && t.y === y)) return;
    const second = this.treatsServed++ === 1;
    const alone = s.players.length === 1;
    this.serve(second && alone ? ROSTER[s.players[0]!.char].favourite : this.rng.pick(THEMES[s.cfg.theme].treats), x, y, TREAT_TIME);
  }

  private serve(treat: TreatKind, x: number, y: number, seconds: number): void {
    this.state.treats.push({ id: this.nextId++, kind: treat, x, y, left: seconds });
    this.emit({ type: 'treatSpawn', treat, x, y });
  }

  /** Eating comes before melting away, so the last moment still counts. */
  private treats(dt: number): void {
    const { treats, players } = this.state;
    for (let i = treats.length - 1; i >= 0; i--) {
      const t = treats[i]!;
      const p = players.find((q) => q.status === 'run' && apart(this.maze, q, t) < TOUCH_HUG);
      if (p) {
        treats.splice(i, 1);
        const favourite = t.kind === ROSTER[p.char].favourite;
        const points = this.score(p, t.kind === 'giant_cake' || favourite ? 1000 : 500);
        p.sinceBite = 0;
        this.addSugar(p, 15);
        this.emit({ type: 'treat', player: p.index, treat: t.kind, x: t.x, y: t.y, points, favourite });
        continue;
      }
      t.left -= dt;
      if (t.left > 0) continue;
      treats.splice(i, 1);
      this.emit({ type: 'treatGone', x: t.x, y: t.y });
    }
  }

  /** Cozy mode never ends: new sweets, and everybody goes for a stroll to be met again. */
  private refill(): void {
    const s = this.state;
    s.pellets.set(this.maze.pellets);
    s.pelletsLeft = s.pelletsTotal;
    s.pelletsVersion++;
    this.treatsServed = 0;
    s.friends.forEach((f, i) => {
      if (f.status !== 'follow') return;
      const mind = this.fm[i]!;
      f.status = 'wander';
      f.owner = -1;
      f.slot = 0;
      mind.stroll = STROLL_TIME;
      mind.rest = 0;
      mind.walker.settle();
    });
    for (const p of s.players) p.party.length = 0;
    this.emit({ type: 'refill' });
  }

  // --------------------------------------------------------------------------------------- abilities

  private useAbility(p: PlayerState, mind: PlayerMind): void {
    const s = this.state;
    const { seconds } = ROSTER[p.char].ability;
    p.sugar = 0;
    p.abilityLeft = p.abilityTotal = seconds;
    this.emit({ type: 'ability', player: p.index, char: p.char, x: p.x, y: p.y });
    switch (p.char) {
      case 'gemma': this.soothe(p, BASS_RADIUS, (g) => { g.stun = Math.max(g.stun, BASS_STUN); }); break;
      case 'claude': this.soothe(p, GLOW_RADIUS, (g) => { g.calm = seconds; }); break;
      case 'mini': { const c = this.cell(p); this.drop(p, 'decoy', c.x, c.y, seconds); break; }
      case 'kimi': mind.pullLeft = mind.pullRing = 0; break;
      case 'chonk': if (s.cakeLeft === 0) s.cakeHugs = 0; break;
      default: break;              // Neon, Dipsy and Inky work through abilityLeft alone
    }
  }

  private soothe(p: PlayerState, radius: number, effect: (g: GloomyMind) => void): void {
    this.state.gloomies.forEach((g, i) => {
      const mind = this.gm[i]!;
      if (mind.where !== 'out' || apart(this.maze, p, g) > radius) return;
      effect(mind);
      this.showGloomy(g, mind);
    });
  }

  private endAbility(p: PlayerState): void {
    if (p.abilityTotal === 0) return;
    const lasting = p.abilityLeft;
    p.abilityLeft = p.abilityTotal = 0;
    if (p.char === 'mini') this.popDecoy(p);
    // she may be right on top of someone when the ride is over
    if (lasting < 1e-6) this.pm[p.index]!.grace = Math.max(this.pm[p.index]!.grace, GRACE_TIME);
    this.emit({ type: 'abilityOver', player: p.index, char: p.char });
  }

  private popDecoy(p: PlayerState): void {
    const { props } = this.state;
    const i = props.findIndex((q) => q.kind === 'decoy' && q.char === p.char);
    if (i >= 0) props.splice(i, 1);
  }

  /** Kimi: sweets come from further and further down every corridor, ring after ring. */
  private pullSweets(p: PlayerState, mind: PlayerMind): void {
    if (p.char !== 'kimi' || p.abilityLeft === 0) return;
    mind.pullLeft -= SIM_DT;
    if (mind.pullLeft > 1e-6) return;
    mind.pullLeft += PULL_EVERY;
    mind.pullRing = (mind.pullRing % PULL_REACH) + 1;
    const { maze } = this;
    const c = this.cell(p);
    for (let d = 0; d < 4; d++) {
      let { x, y } = c;
      let k = 0;
      for (; k < mind.pullRing; k++) {
        if (!isOpen(maze, x + DX[d]!, y + DY[d]!)) break;
        x = wrapX(maze, x + DX[d]!);
        y += DY[d]!;
      }
      if (k === mind.pullRing && this.state.pellets[y * maze.w + x] !== Pellet.Cake) this.bite(p, x, y);
    }
  }

  private props(): void {
    const { props, players, gloomies } = this.state;
    for (let i = props.length - 1; i >= 0; i--) {
      const q = props[i]!;
      q.left -= SIM_DT;
      if (q.kind === 'decoy') {
        const owner = players.find((p) => p.char === q.char)!;
        // it lives and ends with the ability
        q.left = owner.abilityLeft;
        const g = gloomies.findIndex((v) => (v.status === 'chase' || v.status === 'scatter') && apart(this.maze, v, q) < TOUCH_BUMP);
        if (g >= 0) {
          this.gm[g]!.stun = DECOY_STUN;
          this.showGloomy(gloomies[g]!, this.gm[g]!);
        }
        continue;
      }
      if (q.kind === 'ink') {
        const g = gloomies.findIndex((v) => (v.status === 'chase' || v.status === 'scatter' || v.status === 'shy' || v.status === 'calm') && apart(this.maze, v, q) < 0.5);
        if (g >= 0) {
          this.gm[g]!.stun = INK_STUN;
          this.showGloomy(gloomies[g]!, this.gm[g]!);
          q.left = 0;
        }
      }
      if (q.left <= 0) props.splice(i, 1);
    }
  }

  // ----------------------------------------------------------------------------------------- friends

  private moveFriend(f: FriendState, mind: FriendMind, dt: number): void {
    if (f.status === 'poof') {
      f.timer = Math.max(0, f.timer - dt);
      f.moving = false;
      if (!mind.jumped && f.timer <= POOF_TIME - POOF_FADE) {
        mind.jumped = true;
        const c = this.farCorner();
        place(f, c.x, c.y);
        mind.walker.settle();
      }
      if (f.timer === 0) f.status = 'wander';
      return;
    }
    mind.stroll = Math.max(0, mind.stroll - dt);
    if (mind.rest > 0) { mind.rest -= dt; f.moving = false; return; }
    f.moving = true;
    mind.walker.advance(FRIEND_SPEED * dt, (x, y) => {
      if (this.rng.chance(0.07)) mind.rest = 0.6 + this.rng.next() * 1.4;
      return this.anyWay(x, y, f.dir);
    });
  }

  /** A quiet place well away from all players, not always the same one. */
  private farCorner(): { x: number; y: number } {
    const { maze } = this;
    const s = this.state;
    const steps = distances(maze, s.players.map((p) => this.cell(p)));
    const taken = (c: { x: number; y: number }): boolean => s.friends.some((f) => f.status === 'wander' && Math.hypot(f.x - c.x, f.y - c.y) < 2);
    const spots = [...maze.friendSpots].sort((a, b) => steps[b.y * maze.w + b.x]! - steps[a.y * maze.w + a.x]!);
    const free = spots.filter((c) => !taken(c));
    return this.rng.pick((free.length > 0 ? free : spots).slice(0, 3));
  }

  /** Any open way, straight back only if there is no other. */
  private anyWay(x: number, y: number, dir: Dir): Dir {
    let count = 0;
    let found = opposite(dir);
    for (let d = 0; d < 4; d++) {
      if (d === opposite(dir) || !isOpen(this.maze, x + DX[d]!, y + DY[d]!)) continue;
      count++;
      if (this.rng.int(count) === 0) found = d as Dir;
    }
    return found;
  }

  // ---------------------------------------------------------------------------------------- gloomies

  private lagPause(): number { return 4.4 + this.rng.next() * 1.2; }

  /** Derives the public status. Several things may be true at once; the strongest one shows. */
  private showGloomy(g: GloomyState, mind: GloomyMind): void {
    g.timer = 0;
    if (mind.where === 'home') { g.status = 'nook'; g.timer = mind.wait; }
    else if (mind.where === 'leaving') g.status = 'leave';
    else if (mind.where === 'floating') g.status = 'happy';
    else if (mind.stun > 0) { g.status = 'stunned'; g.timer = mind.stun; }
    else if (mind.shy) g.status = 'shy';
    else if (mind.calm > 0) { g.status = 'calm'; g.timer = mind.calm; }
    else { g.status = this.scatter ? 'scatter' : 'chase'; g.timer = mind.lag; }
  }

  private moveGloomy(g: GloomyState, mind: GloomyMind, index: number, dt: number): void {
    switch (mind.where) {
      case 'home':
        mind.wait = Math.max(0, mind.wait - dt);
        if (mind.wait < 1e-6) mind.where = 'leaving';
        break;
      case 'leaving': this.leaveNook(g, mind, LEAVE_SPEED * dt); break;
      case 'floating': {
        const dx = mind.bedX - g.x;
        const dy = mind.bedY - g.y;
        const far = Math.hypot(dx, dy);
        const d = Math.min(far, FLOAT_SPEED * dt);
        if (far > 0) { g.x += (dx / far) * d; g.y += (dy / far) * d; }
        g.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
        if (far - d < 1e-6) {
          mind.where = 'home';
          mind.wait = HOME_TIME;
          this.emit({ type: 'gloomyHome', gloomy: g.kind });
        }
        break;
      }
      case 'out': this.roam(g, mind, index, dt); break;
    }
    this.showGloomy(g, mind);
  }

  private leaveNook(g: GloomyState, mind: GloomyMind, reach: number): void {
    const { nookExit } = this.maze;
    let left = reach;
    const side = nookExit.x - g.x;
    if (Math.abs(side) > 1e-9) {
      const d = Math.min(left, Math.abs(side));
      g.dir = side > 0 ? 1 : 3;
      g.x += Math.sign(side) * d;
      left -= d;
      if (Math.abs(nookExit.x - g.x) > 1e-9) return;
      g.x = nookExit.x;
    }
    if (left > 0) g.dir = 0;
    g.y = Math.max(nookExit.y, g.y - left);
    if (g.y > nookExit.y) return;
    mind.where = 'out';
    mind.walker.settle();
  }

  private roam(g: GloomyState, mind: GloomyMind, index: number, dt: number): void {
    if (mind.calm > 0) mind.calm = Math.max(0, mind.calm - dt);
    if (mind.stun > 0) {
      mind.stun = Math.max(0, mind.stun - dt);
      return;
    }
    let speed = this.state.cfg.tuning.gloomySpeed;
    if (mind.shy) speed *= SHY_SPEED;
    else if (mind.calm > 0) speed *= CALM_SPEED;
    else if (g.kind === 'laggy') {
      if (mind.lag > 0) {
        mind.lag = Math.max(0, mind.lag - dt);
        if (mind.lag > 0) return;
        mind.dash = DASH_TIME;
      }
      if (mind.dash > 0) {
        mind.dash -= dt;
        speed *= DASH_SPEED;
      } else {
        mind.lagIn -= dt;
        if (mind.lagIn <= 0) { mind.lagIn = this.lagPause(); mind.lag = LAG_TIME; return; }
      }
    }
    mind.walker.advance(speed * dt, (x, y) => this.wayFor(g, mind, index, x, y));
  }

  private nearestPlayer(x: number, y: number): PlayerState | null {
    let best: PlayerState | null = null;
    let bestD = Infinity;
    for (const p of this.state.players) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (p.status === 'run' && d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  private wayFor(g: GloomyState, mind: GloomyMind, index: number, x: number, y: number): Dir {
    const { maze } = this;
    const { gloomies, props } = this.state;
    if (mind.calm > 0 && !mind.shy) return this.anyWay(x, y, g.dir);
    const player = this.nearestPlayer(x, y);
    let tx = index % 2 === 0 ? maze.w - 2 : 1;
    let ty = index < 2 ? 1 : maze.h - 2;
    let sign = 1;
    if (mind.shy) {
      if (!player) return this.anyWay(x, y, g.dir);
      tx = cellOf(player.x);
      ty = cellOf(player.y);
      sign = -1;
    } else {
      const decoy = props.find((q) => q.kind === 'decoy');
      if (decoy) { tx = decoy.x; ty = decoy.y; }
      else if (player && !this.scatter) {
        const px = cellOf(player.x);
        const py = cellOf(player.y);
        const near = g.kind === 'slop' && Math.hypot(player.x - x, player.y - y) <= 6;
        if (!near) { tx = px; ty = py; }
        if (g.kind === 'loopy') { tx += 4 * DX[player.dir]!; ty += 4 * DY[player.dir]!; }
        if (g.kind === 'laggy') { tx = 2 * px - cellOf(gloomies[0]!.x); ty = 2 * py - cellOf(gloomies[0]!.y); }
      }
    }
    const back = opposite(g.dir);
    let best = back;
    let bestD = Infinity;
    for (const d of LOOK_ORDER) {
      if (d === back || !isOpen(maze, x + DX[d]!, y + DY[d]!)) continue;
      const v = sign * ((x + DX[d]! - tx) ** 2 + (y + DY[d]! - ty) ** 2);
      if (v < bestD) { bestD = v; best = d; }
    }
    return best;
  }

  // ----------------------------------------------------------------------------------------- touches

  /** At most one hug per step. Returns true when the world now stands still for it. */
  private hugs(): boolean {
    const s = this.state;
    for (const p of s.players) {
      if (p.status !== 'run') continue;
      for (let i = 0; i < s.friends.length; i++) {
        const f = s.friends[i]!;
        if (f.status === 'wander' && this.fm[i]!.stroll === 0 && apart(this.maze, p, f) < TOUCH_HUG) { this.hugFriend(p, f, this.fm[i]!); return true; }
      }
    }
    for (const p of s.players) {
      if (p.status !== 'run') continue;
      const big = p.char === 'chonk' && p.abilityLeft > 0;
      for (let i = 0; i < s.gloomies.length; i++) {
        const mind = this.gm[i]!;
        if (mind.where !== 'out' || apart(this.maze, p, s.gloomies[i]!) >= (big ? TOUCH_BIG : TOUCH_HUG)) continue;
        if (mind.shy || big) { this.hugGloomy(p, s.gloomies[i]!, mind, true); return true; }
        if (mind.calm > 0) { this.hugGloomy(p, s.gloomies[i]!, mind, false); return true; }
      }
    }
    this.hugEachOther();
    return false;
  }

  private startHug(p: PlayerState, other: { x: number; y: number }, who: HugInfo['with'], seconds: number): HugInfo {
    const s = this.state;
    s.phase = 'hug';
    s.phaseLeft = seconds;
    // at a tunnel the middle may lie a little outside the maze: it belongs to the end where the player is
    s.hug = { player: p.index, with: who, x: p.x + gapX(this.maze, p.x, other.x) / 2, y: (p.y + other.y) / 2 };
    // there may be someone gloomy right behind; the hug must not be the reason for a bump
    this.pm[p.index]!.grace = GRACE_TIME;
    return s.hug;
  }

  private hugFriend(p: PlayerState, f: FriendState, mind: FriendMind): void {
    const s = this.state;
    const { x, y } = this.startHug(p, f, { type: 'friend', char: f.char }, HUG_FRIEND_TIME);
    s.hugs++;
    const points = this.score(p, 250);
    f.status = 'follow';
    f.owner = p.index;
    f.slot = p.party.length;
    f.moving = false;
    p.party.push(f.char);
    mind.lag = 0;
    mind.ox = gapX(this.maze, p.x, f.x);
    mind.oy = f.y - p.y;
    this.emit({ type: 'hugFriend', player: p.index, friend: f.char, x, y, points, partySize: p.party.length });
  }

  private hugGloomy(p: PlayerState, g: GloomyState, mind: GloomyMind, chained: boolean): void {
    const s = this.state;
    const { x, y } = this.startHug(p, g, { type: 'gloomy', kind: g.kind }, HUG_GLOOMY_TIME);
    s.gloomyHugs++;
    if (chained) s.cakeHugs++;
    const chain = chained ? s.cakeHugs : 1;
    const points = this.score(p, 200 * 2 ** (Math.min(chain, 4) - 1));
    mind.where = 'floating';
    mind.shy = false;
    mind.stun = mind.calm = mind.lag = mind.dash = 0;
    this.showGloomy(g, mind);
    this.emit({ type: 'hugGloomy', player: p.index, gloomy: g.kind, x, y, points, chain });
    if (chained && chain === s.gloomies.length) this.emit({ type: 'groupHug', player: p.index, points: this.score(p, 3000) });
  }

  /** Two players who meet while neither is busy. The world does not stop for it. */
  private hugEachOther(): void {
    const s = this.state;
    const [a, b] = s.players;
    if (!a || !b || s.time - this.lastPlayerHug < PLAYER_HUG_PAUSE) return;
    const free = (p: PlayerState): boolean => p.status === 'run' && p.abilityLeft === 0 && p.safe === 0;
    if (!free(a) || !free(b) || apart(this.maze, a, b) >= TOUCH_HUG) return;
    this.lastPlayerHug = s.time;
    this.playerHugLeft = HUG_FRIEND_TIME;
    const x = a.x + gapX(this.maze, a.x, b.x) / 2;
    const y = (a.y + b.y) / 2;
    s.hug = { player: 0, with: { type: 'player', player: 1 }, x, y };
    s.hugs++;
    const giver = a.party.length >= b.party.length ? a : b;
    this.emit({ type: 'hugFriend', player: giver.index, friend: (giver === a ? b : a).char, x, y, points: this.score(giver, 250), partySize: giver.party.length });
  }

  private bumps(): void {
    const s = this.state;
    if (s.cfg.mode === 'cozy') return;
    for (const p of s.players) {
      if (p.status !== 'run' || p.safe > 0 || this.pm[p.index]!.grace > 0 || (p.char === 'neon' && p.abilityLeft > 0)) continue;
      const i = s.gloomies.findIndex((g) => (g.status === 'chase' || g.status === 'scatter') && apart(this.maze, p, g) < TOUCH_BUMP);
      if (i < 0) continue;
      const lost = p.party.at(-1);
      if (lost === undefined) { this.loseHeart(p); return; }
      this.loseFriend(p, lost);
      this.gm[i]!.stun = BUMP_STUN;
      this.showGloomy(s.gloomies[i]!, this.gm[i]!);
    }
  }

  private loseFriend(p: PlayerState, char: CharId): void {
    const i = this.state.friends.findIndex((f) => f.char === char);
    const f = this.state.friends[i]!;
    p.party.pop();
    p.safe = SAFE_TIME;
    f.status = 'poof';
    f.owner = -1;
    f.slot = 0;
    f.timer = POOF_TIME;
    f.moving = false;
    this.fm[i]!.jumped = false;
    this.fm[i]!.rest = 0;
    this.emit({ type: 'friendLost', player: p.index, friend: char, x: f.x, y: f.y });
  }

  private loseHeart(p: PlayerState): void {
    const s = this.state;
    this.calmDown();
    s.hearts--;
    s.heartsLost++;
    p.status = 'dizzy';
    s.phase = 'bump';
    s.phaseLeft = BUMP_TIME;
    this.emit({ type: 'heartLost', player: p.index, x: p.x, y: p.y, heartsLeft: s.hearts });
  }
}

/** Ties go to the first: up, left, down, right. */
const LOOK_ORDER: readonly Dir[] = [0, 3, 2, 1];

/** Seconds a gloomy still stands loading (Laggy's habit), 0 when it does not. */
export function lagLeft(g: GloomyState): number {
  return g.status === 'chase' || g.status === 'scatter' ? g.timer : 0;
}
