// SPDX-License-Identifier: AGPL-3.0-or-later
/** One running stage on screen: owns the simulation and everything in the scene that belongs to it. */
import * as THREE from 'three';
import type { AudioEngine } from './audio/index';
import { ChibiActor, GloomyActor, clamp01, damp } from './actors';
import { ROSTER, type LineKind } from './core/roster';
import { THEMES, type Theme } from './core/themes';
import {
  DX, DY, Pellet, SILENT_BEAT, SIM_DT, type BeatInfo, type CharId, type Expr, type FriendState, type HugInfo, type PlayerInput, type PlayerState, type Quality, type SimConfig, type SimEvent,
} from './core/types';
import { createArena, type Arena } from './render/arena';
import type { CameraRig } from './render/cameraRig';
import { createFx, type Fx } from './render/fx';
import { createPelletField, createTreat, type PelletField, type TreatModel } from './render/items';
import { createProp, type PropModel } from './render/props';
import { createSky } from './render/sky';
import { wrapX } from './sim/maze';
import { POOF_TIME, Sim } from './sim/sim';

/** Where the two stand in a hug, left and right of the middle, turned towards each other and the camera. */
const HUG_OFFSET = 0.4;
const HUG_YAW = 0.95;
/** The party line keeps this far away from a hug, so that nobody stands in it. */
const HUG_ROOM = 1.25;
/** And so far from each other. */
const LINE_ROOM = 0.6;
const MAX_STEPS = 5;
/** A bumped friend is out of sight for so long; the simulation moves her after half a second. */
const POOF_HIDE = 0.55;

export interface WorldHost {
  audio: AudioEngine;
  rig: CameraRig;
  readonly shake: boolean;
  readonly flashes: boolean;
  speech(char: CharId, text: string): void;
  rumble(player: number, strong: number, ms: number): void;
  /** Every event, after the world has shown it. */
  event(e: SimEvent): void;
}

interface TreatView { model: TreatModel; id: number }
interface PropView { model: PropModel | null; decoy: ChibiActor | null }

export class World {
  readonly root = new THREE.Group();
  readonly sim: Sim;
  readonly theme: Theme;
  /** For the camera: players first. */
  readonly focus: THREE.Vector3[] = [];
  /** How far the camera leans in. */
  hug = 0;
  readonly hugAt = new THREE.Vector3();
  /** Off on the title screen: no sounds, words or speech, just the party. */
  quiet = false;

  private arena: Arena;
  private sky: Arena;
  private readonly pellets: PelletField;
  private readonly fx: Fx;
  private readonly players: ChibiActor[] = [];
  private readonly friends = new Map<CharId, ChibiActor>();
  private readonly gloomies: GloomyActor[] = [];
  private readonly treats = new Map<number, TreatView>();
  private readonly props = new Map<number, PropView>();
  private readonly pending: PlayerInput[] = [];
  private acc = 0;
  /** The hug on show; `side` is where the player stands. */
  private clasp: { hug: HugInfo; side: -1 | 1 } | null = null;
  /** The beat for everything that glows; without the pulses if the player does not want flashes. */
  private readonly glow: BeatInfo = { ...SILENT_BEAT };
  private t = 0;
  private pelletsVersion = -1;
  private sinceLine = 99;
  private readonly lastLine = new Map<string, number>();
  private readonly tmp = new THREE.Vector3();

  constructor(cfg: SimConfig, quality: Quality, private readonly host: WorldHost) {
    this.sim = new Sim(cfg);
    this.theme = THEMES[cfg.theme];
    this.arena = createArena(cfg.maze, this.theme, quality);
    this.sky = createSky(this.theme, quality);
    this.pellets = createPelletField(cfg.maze, this.theme);
    this.fx = createFx();
    this.root.add(this.sky.root, this.arena.root, this.pellets.root, this.fx.root);
    const s = this.sim.state;
    s.players.forEach((p, i) => {
      const a = new ChibiActor(p.char, i + 1);
      a.face(2);
      this.players.push(a);
      this.focus.push(new THREE.Vector3(p.x, 0, p.y));
      this.pending.push({ dir: null, ability: false });
      this.root.add(a.root);
    });
    s.friends.forEach((f, i) => {
      const a = new ChibiActor(f.char, i + 5);
      this.friends.set(f.char, a);
      this.root.add(a.root);
    });
    for (const g of s.gloomies) {
      const a = new GloomyActor(g.kind);
      this.gloomies.push(a);
      this.root.add(a.root);
    }
    host.rig.setMaze(cfg.maze.w, cfg.maze.h);
    // the first frame must already be right, with nothing left to compile when the game starts
    this.mirror(0, 0, SILENT_BEAT);
  }

  /** The maze and the sky are built for one quality; the rest does not care. */
  setQuality(q: Quality): void {
    this.arena.dispose();
    this.sky.dispose();
    this.arena = createArena(this.sim.state.cfg.maze, this.theme, q);
    this.sky = createSky(this.theme, q);
    this.root.add(this.sky.root, this.arena.root);
  }

  /** Says one of the character's lines, not too often. */
  say(char: CharId, kind: LineKind, chance = 1, gap = 5): void {
    if (this.quiet || this.sinceLine < gap || Math.random() > chance) return;
    const lines = ROSTER[char].lines[kind];
    const key = `${char}:${kind}`;
    const at = ((this.lastLine.get(key) ?? Math.floor(Math.random() * lines.length)) + 1) % lines.length;
    this.lastLine.set(key, at);
    this.sinceLine = 0;
    this.host.speech(char, lines[at]!);
  }

  /** `running` false freezes the game but keeps the picture alive. */
  update(dt: number, running: boolean, inputs: PlayerInput[], beat: BeatInfo): void {
    this.t += dt;
    this.sinceLine += dt;
    if (running) {
      this.pending.forEach((p, i) => {
        const n = inputs[i];
        if (!n) return;
        // a tap between two steps is not covered up by a key that is only still down
        if (n.dir !== null && (!n.held || p.dir === null)) { p.dir = n.dir; p.held = n.held === true; }
        p.ability ||= n.ability;
      });
      this.acc = Math.min(this.acc + dt, SIM_DT * MAX_STEPS);
      while (this.acc >= SIM_DT) {
        this.acc -= SIM_DT;
        this.sim.step(this.pending);
        for (const p of this.pending) { p.dir = null; p.ability = p.held = false; }
      }
      for (const e of this.sim.drainEvents()) this.show(e);
    }
    this.mirror(this.acc / SIM_DT, dt, beat);
  }

  // ------------------------------------------------------------------------------------ every frame

  private mirror(alpha: number, dt: number, beat: BeatInfo): void {
    const s = this.sim.state;
    const { maze } = s.cfg;
    const t = this.t;
    const hugging = s.phase === 'hug' && s.hug !== null;
    const cheer = s.phase === 'clear';
    if (!hugging) this.clasp = null;
    else if (this.clasp?.hug !== s.hug) this.clasp = { hug: s.hug!, side: this.sideOf(s.hug!) };
    const { clasp } = this;
    // a gloomy is hugged in passing, a friend is worth a closer look; the way back begins before the hug ends
    const near = hugging && s.phaseLeft > 0.15;
    // of two players nobody may be left out of the party
    const lean = cheer ? (s.players.length > 1 ? 0 : 0.6) : !near ? 0 : s.hug!.with.type === 'gloomy' ? 0.4 : 1;
    this.hug = damp(this.hug, lean, cheer ? 3 : near ? 13 : 6, dt);
    Object.assign(this.glow, beat);
    if (!this.host.flashes) { this.glow.kick = this.glow.snare = this.glow.hat = 0; this.glow.energy = 0.4; }
    if (hugging) this.hugAt.set(s.hug!.x, 0.42, s.hug!.y);
    else if (cheer) this.hugAt.set(s.players[0]!.x, 0.42, s.players[0]!.y);
    const party = s.cakeLeft > 0;

    s.players.forEach((p, i) => {
      const a = this.players[i]!;
      const n = a.in;
      n.x = p.px + (p.x - p.px) * alpha;
      n.z = p.py + (p.y - p.py) * alpha;
      n.dir = p.dir;
      n.yaw = cheer ? Math.sin(t * 5 + i) * 0.5 : null;
      n.run = p.moving && p.status === 'run' && s.phase === 'play' ? 1 : 0;
      n.mouth = cheer ? 0.7 : p.status === 'run' && s.phase === 'play' ? this.appetite(p) : 0;
      n.expr = this.mood(p, party, cheer);
      n.hug = 0;
      n.dance = cheer ? 1 : n.run ? 0 : 0.55;
      n.scale = p.char === 'chonk' && p.abilityLeft > 0 ? 1.5 : 1;
      n.flash = p.safe > 0 && p.status === 'run' ? (this.host.flashes ? (0.5 + 0.5 * Math.sin(t * 16)) * 0.42 : 0.2) : 0;
      n.visible = p.status !== 'out';
      this.focus[i]!.set(n.x, 0, n.z);
    });

    for (const f of s.friends) {
      const a = this.friends.get(f.char)!;
      const n = a.in;
      n.x = f.px + (f.x - f.px) * alpha;
      n.z = f.py + (f.y - f.py) * alpha;
      n.dir = f.dir;
      n.yaw = cheer ? Math.sin(t * 5 + f.slot) * 0.5 : null;
      n.run = f.moving && s.phase === 'play' ? (f.status === 'follow' ? 1 : 0.6) : 0;
      n.expr = f.status === 'follow' ? (cheer ? 'happy' : party ? 'sparkle' : 'idle') : f.status === 'poof' ? 'surprised' : 'idle';
      n.mouth = cheer ? 0.6 : 0;
      n.hug = 0;
      n.dance = cheer ? 1 : f.status === 'follow' ? 0.3 : 0.5;
      n.scale = f.status === 'follow' ? 0.86 : f.status === 'poof' ? this.poofScale(f) : 0.94;
      n.flash = 0;
      n.visible = true;
    }

    if (clasp) this.poseHug(clasp.hug, clasp.side);
    if (!hugging && s.hug?.with.type === 'player') this.poseGreeting(s.hug.player, s.hug.with.player);

    for (const [i, g] of s.gloomies.entries()) {
      const a = this.gloomies[i]!;
      let x = g.px + (g.x - g.px) * alpha;
      const z = g.py + (g.y - g.py) * alpha;
      if (clasp?.hug.with.type === 'gloomy' && clasp.hug.with.kind === g.kind) {
        x = this.beside(x, clasp.hug.x);
        a.shift.aim(clasp.hug.x - clasp.side * HUG_OFFSET - x, clasp.hug.y - z);
      }
      a.update(g, x, z, t, dt, party && s.cakeLeft < 2, cheer);
    }

    for (const a of this.players) a.update(t, dt, beat);
    for (const a of this.friends.values()) a.update(t, dt, beat);

    this.mirrorTreats(dt);
    this.mirrorProps(t, dt, beat);
    if (this.pelletsVersion !== s.pelletsVersion) {
      this.pelletsVersion = s.pelletsVersion;
      this.pellets.sync(s.pellets);
    }
    this.pellets.update(t, dt, this.glow);
    const focus = this.focus[0]!;
    this.arena.update(t, dt, this.glow, focus);
    this.sky.update(t, dt, this.glow, focus);
    this.host.rig.setMaze(maze.w, maze.h);
    this.fx.update(dt, this.camera);
  }

  /** Set by the owner; words and hearts face it. */
  camera: THREE.Camera = new THREE.PerspectiveCamera();

  /** How far the mouth is open: she opens up as the next sweet comes close. */
  private appetite(p: PlayerState): number {
    const s = this.sim.state;
    const { maze } = s.cfg;
    if (!p.moving) return 0;
    const cx = Math.round(p.x);
    const cy = Math.round(p.y);
    for (let k = 0; k <= 1; k++) {
      const x = wrapX(maze, cx + DX[p.dir]! * k);
      const y = cy + DY[p.dir]! * k;
      if (x < 0 || x >= maze.w || y < 0 || y >= maze.h || s.pellets[y * maze.w + x] === Pellet.None) continue;
      const d = (cx + DX[p.dir]! * k - p.x) * DX[p.dir]! + (y - p.y) * DY[p.dir]!;
      if (d >= -0.1) return clamp01(1.25 - d * 1.15);
    }
    return 0.1;
  }

  private mood(p: PlayerState, party: boolean, cheer: boolean): Expr {
    const s = this.sim.state;
    if (p.status === 'dizzy' || s.phase === 'over') return 'dizzy';
    if (cheer) return 'happy';
    if (party || p.abilityLeft > 0) return 'sparkle';
    for (const g of s.gloomies) {
      if (g.status === 'chase' && Math.abs(g.x - p.x) + Math.abs(g.y - p.y) < 3.2) return 'determined';
    }
    if (p.sinceBite < 0.3 && s.combo >= 25) return 'happy';
    return p.char === 'gemma' ? 'smug' : 'idle';
  }

  /** Whoever comes from the west stays in the west: nobody walks through anybody. */
  private sideOf(h: HugInfo): -1 | 1 {
    const s = this.sim.state;
    const p = s.players[h.player]!;
    const { with: w } = h;
    const other = w.type === 'friend' ? s.friends.find((f) => f.char === w.char) : w.type === 'gloomy' ? s.gloomies.find((g) => g.kind === w.kind) : s.players[w.player];
    const d = p.x - this.beside(other?.x ?? p.x, p.x);
    return d < -0.05 ? -1 : d > 0.05 ? 1 : p.dir === 3 ? 1 : -1;
  }

  /** `x`, or the same place through the tunnel if that is nearer to `to`. */
  private beside(x: number, to: number): number {
    const { w } = this.sim.state.cfg.maze;
    return x + Math.round((to - x) / w) * w;
  }

  private poseHug(h: HugInfo, side: -1 | 1): void {
    const place = (a: ChibiActor, at: number): void => {
      const n = a.in;
      n.x = this.beside(n.x, h.x);
      a.shift.aim(h.x + at * HUG_OFFSET - n.x, h.y - n.z);
      n.yaw = -at * HUG_YAW;
      n.expr = 'hug';
      n.hug = 1;
      n.mouth = 0;
      n.run = 0;
      n.dance = 0.4;
    };
    place(this.players[h.player]!, side);
    const friend = h.with.type === 'friend' ? h.with.char : null;
    if (friend) place(this.friends.get(friend)!, -side);
    // the rest of the line makes room, the nearest first, so that nobody ends up inside of anybody
    const line = this.sim.state.friends.filter((f) => f.status === 'follow' && f.char !== friend).map((f) => {
      const a = this.friends.get(f.char)!;
      const dx = this.beside(a.in.x, h.x) - h.x || side * 0.01;
      const dz = a.in.z - h.y;
      return { a, dx, dz, d: Math.hypot(dx, dz) };
    }).sort((a, b) => a.d - b.d);
    const spots: { x: number; z: number }[] = [];
    for (const { a, dx, dz, d } of line) {
      let r = Math.max(d, HUG_ROOM);
      while (spots.some((q) => Math.hypot((dx * r) / d - q.x, (dz * r) / d - q.z) < LINE_ROOM)) r += 0.05;
      spots.push({ x: (dx * r) / d, z: (dz * r) / d });
      a.shift.aim(dx * (r / d - 1), dz * (r / d - 1));
    }
  }

  /** Two players hug while they run; the world does not stop for it. */
  private poseGreeting(one: number, other: number): void {
    const a = this.players[one]!.in;
    const b = this.players[other]!.in;
    const left = a.x <= this.beside(b.x, a.x);
    for (const [n, side] of [[a, left ? -1 : 1], [b, left ? 1 : -1]] as const) {
      n.yaw = -side * HUG_YAW;
      n.expr = 'hug';
      n.hug = 1;
      n.mouth = 0;
    }
  }

  /**
   * A bumped friend vanishes, then turns up small in a far corner and grows until she can be hugged again.
   * The time is the simulation's, which stands still in a pause and runs slowly during Deep Think.
   */
  private poofScale(f: FriendState): number {
    const since = POOF_TIME - f.timer;
    return since < POOF_HIDE ? 0.02 : 0.5 + 0.4 * clamp01((since - POOF_HIDE) / (POOF_TIME - POOF_HIDE));
  }

  private mirrorTreats(dt: number): void {
    const { treats } = this.sim.state;
    for (const tr of treats) {
      let v = this.treats.get(tr.id);
      if (!v) {
        v = { model: createTreat(tr.kind), id: tr.id };
        v.model.root.position.set(tr.x, 0, tr.y);
        this.treats.set(tr.id, v);
        this.root.add(v.model.root);
      }
      v.model.update(this.t, dt, tr.left);
    }
    for (const [id, v] of this.treats) {
      if (treats.some((tr) => tr.id === id)) continue;
      v.model.root.removeFromParent();
      v.model.dispose();
      this.treats.delete(id);
    }
  }

  private mirrorProps(t: number, dt: number, beat: BeatInfo): void {
    const { props } = this.sim.state;
    for (const p of props) {
      let v = this.props.get(p.id);
      if (!v) {
        v = { model: null, decoy: null };
        if (p.kind === 'decoy') {
          v.decoy = new ChibiActor(p.char, 9);
          v.decoy.in.x = p.x;
          v.decoy.in.z = p.y;
          this.root.add(v.decoy.root);
        } else {
          v.model = createProp(p);
          v.model.root.position.set(p.x, 0, p.y);
          this.root.add(v.model.root);
        }
        this.props.set(p.id, v);
      }
      v.model?.update(t, p.left, p.total);
      if (v.decoy) {
        const n = v.decoy.in;
        n.dir = 2;
        n.expr = 'happy';
        n.dance = 1;
        n.scale = p.left < 0.25 ? 0.02 : 1;
        n.flash = 0.18 + 0.14 * Math.sin(t * 9);
        v.decoy.update(t, dt, beat);
      }
    }
    for (const [id, v] of this.props) {
      if (props.some((p) => p.id === id)) continue;
      v.model?.root.removeFromParent();
      v.model?.dispose();
      v.decoy?.dispose();
      this.props.delete(id);
    }
  }

  // ----------------------------------------------------------------------------------------- events

  private at(x: number, y: number, up: number): THREE.Vector3 { return this.tmp.set(x, up, y); }

  private show(e: SimEvent): void {
    const s = this.sim.state;
    const { audio, rig } = this.host;
    const loud = !this.quiet;
    const sfx: AudioEngine['sfx'] = (name, o) => { if (loud) audio.sfx(name, o); };
    const words = (x: number, y: number, up: number, text: string, color: string, size?: number): void => {
      if (loud) this.fx.words(this.at(x, y, up), text, color, size);
    };
    const pan = (x: number): number => ((x / (s.cfg.maze.w - 1)) * 2 - 1) * 0.35;
    const shake = (v: number): void => { if (loud && this.host.shake) rig.shake(v); };
    const charOf = (i: number): CharId => s.players[i]!.char;

    switch (e.type) {
      case 'ready': sfx('ready'); this.say(charOf(0), 'start', 1, 0); break;
      case 'go': sfx('go'); break;
      case 'bite': {
        this.pellets.eat(e.x, e.y);
        if (e.pellet === Pellet.Cake) break;               // 'cake' follows
        const macaron = e.pellet === Pellet.Macaron;
        this.fx.crumbs(this.at(e.x, e.y, 0.3), macaron ? '#ffa8dc' : this.theme.pellet, macaron ? 7 : 3);
        sfx(macaron ? 'macaron' : 'chomp', { step: e.combo, pan: pan(e.x) });
        if (macaron) { this.players[e.player]!.bump(2.2); words(e.x, e.y, 0.9, `+${e.points}`, '#ff8fcb', 0.7); }
        break;
      }
      case 'cake':
        this.players[e.player]!.bump(4);
        this.fx.confetti(this.at(e.x, e.y, 0.5), 40);
        this.fx.ring(this.at(e.x, e.y, 0.05), this.theme.accent, 7, 0.8);
        for (const g of s.gloomies) if (g.status === 'shy') this.fx.puff(this.at(g.x, g.y, 0.4), '#d8c8ff');
        sfx('cake', { pan: pan(e.x) });
        this.host.rumble(e.player, 0.4, 160);
        shake(0.12);
        this.say(charOf(e.player), 'cake', 0.7);
        break;
      case 'cakeEnding': sfx('cakeEnding'); break;
      // ends with the stage or a lost heart too, and those have their own tune
      case 'cakeOver': if (s.phase !== 'clear' && s.phase !== 'bump') sfx('cakeOver'); break;
      case 'treatSpawn':
        this.fx.puff(this.at(e.x, e.y, 0.3), '#ffffff');
        this.fx.confetti(this.at(e.x, e.y, 0.6), e.treat === 'giant_cake' ? 36 : 14);
        this.fx.ring(this.at(e.x, e.y, 0.05), '#ffe888', e.treat === 'giant_cake' ? 3 : 1.6, 0.7);
        sfx('treatSpawn', { pan: pan(e.x) });
        if (e.treat === 'giant_cake') words(e.x, e.y, 1.6, 'BASS DROP CAKE!', '#ffe268', 1);
        break;
      case 'treat': {
        const char = charOf(e.player);
        this.players[e.player]!.bump(5);
        this.fx.crumbs(this.at(e.x, e.y, 0.4), '#ffe2c0', 16);
        this.fx.confetti(this.at(e.x, e.y, 0.5), e.treat === 'giant_cake' ? 48 : 20);
        if (e.favourite) this.fx.hearts(this.at(e.x, e.y, 0.8), 6);
        words(e.x, e.y, 1.4, e.favourite ? `FAVOURITE! +${e.points}` : `${e.treat === 'giant_cake' ? 'CAKE!' : 'YUM!'} +${e.points}`, '#ffe268', 1);
        sfx(e.favourite ? 'favourite' : 'treat', { pan: pan(e.x) });
        this.host.rumble(e.player, 0.3, 120);
        this.say(char, e.favourite ? 'favourite' : 'treat', 0.75);
        break;
      }
      case 'treatGone': this.fx.puff(this.at(e.x, e.y, 0.3), '#ffffff'); break;
      case 'hugFriend':
        this.fx.hearts(this.at(e.x, e.y, 1.25), 8);
        this.fx.ring(this.at(e.x, e.y, 0.05), '#ff8cc4', 1.8, 0.6);
        words(e.x, e.y, 1.55, `HUG! +${e.points}`, '#ff9cce', 1);
        sfx('hugFriend', { step: e.partySize, pan: pan(e.x) });
        this.host.rumble(e.player, 0.25, 200);
        this.say(Math.random() < 0.5 ? e.friend : charOf(e.player), 'hug', 0.8);
        break;
      case 'hugGloomy':
        this.fx.hearts(this.at(e.x, e.y, 1.15), 7);
        this.fx.puff(this.at(e.x, e.y, 0.4), '#ffd6ec');
        // the one that completes the group is announced by the group hug; Big Chonk can hug on after it
        if (e.chain !== s.gloomies.length) words(e.x, e.y, 1.45, `+${e.points}`, '#c8b4ff', 0.7 + 0.1 * e.chain);
        sfx('hugGloomy', { step: e.chain, pan: pan(e.x) });
        this.host.rumble(e.player, 0.35, 140);
        break;
      case 'groupHug': {
        const p = s.players[e.player]!;
        this.fx.hearts(this.at(p.x, p.y, 0.8), 24);
        this.fx.confetti(this.at(p.x, p.y, 0.8), 80);
        this.fx.ring(this.at(p.x, p.y, 0.05), '#ffd652', 5, 0.9);
        sfx('groupHug');
        shake(0.2);
        break;
      }
      case 'gloomyHome': sfx('gloomyHome', { gain: 0.5 }); break;
      case 'friendLost':
        this.players[e.player]!.bump(5);
        this.fx.puff(this.at(e.x, e.y, 0.4), ROSTER[e.friend].accent);
        words(e.x, e.y, 1.3, 'EEP!', '#ffffff', 0.9);
        sfx('friendLost', { pan: pan(e.x) });
        this.host.rumble(e.player, 0.7, 220);
        shake(0.3);
        this.say(charOf(e.player), 'bump', 0.6);
        break;
      case 'heartLost':
        this.players[e.player]!.bump(8);
        this.fx.puff(this.at(e.x, e.y, 0.4), '#ff8fa8');
        this.fx.ring(this.at(e.x, e.y, 0.05), '#ff8fa8', 2.4, 0.6);
        sfx('heartLost');
        this.host.rumble(e.player, 1, 380);
        shake(0.5);
        if (e.heartsLeft > 0) this.say(charOf(e.player), 'bump', 1, 0);
        break;
      case 'heartGained': {
        const p = s.players[0]!;
        this.fx.hearts(this.at(p.x, p.y, 1), 8);
        sfx('heartGained');
        break;
      }
      case 'abilityReady': {
        const p = s.players[e.player]!;
        this.fx.ring(this.at(p.x, p.y, 0.05), ROSTER[p.char].accent, 1.2, 0.5);
        sfx('abilityReady', { char: p.char });
        break;
      }
      case 'ability': this.showAbility(e.char, e.player, e.x, e.y); break;
      case 'abilityOver': break;
      case 'comboMilestone': {
        const p = s.players[e.player]!;
        if (s.cfg.mode === 'cozy') words(p.x, p.y, 1.5, `SWEET x${e.combo}`, '#7ef0ff', 0.9);   // elsewhere a banner says it
        this.fx.confetti(this.at(p.x, p.y, 0.6), 16);
        sfx('combo', { step: e.combo / 50 });
        break;
      }
      case 'warp':
        this.fx.ring(this.at(e.x, e.y, 0.1), this.theme.accent2, 1, 0.35);
        this.fx.ring(this.at(e.toX, e.toY, 0.1), this.theme.accent2, 1, 0.35);
        sfx('warp', { pan: pan(e.toX) });
        break;
      case 'refill': sfx('refill', { gain: 0.6 }); break;
      case 'clear': {
        for (const p of s.players) this.fx.confetti(this.at(p.x, p.y, 1), 70);
        for (const f of s.friends) if (f.status === 'follow') this.fx.hearts(this.at(f.x, f.y, 0.9), 3);
        for (const g of s.gloomies) this.fx.puff(this.at(g.x, g.y, 0.4), '#ffffff');
        sfx('clear');
        this.say(charOf(0), 'clear', 1, 0);
        break;
      }
      case 'over': sfx('over'); break;
    }
    this.host.event(e);
  }

  private showAbility(char: CharId, player: number, x: number, y: number): void {
    const { audio, rig } = this.host;
    const { accent, accent2 } = ROSTER[char];
    if (!this.quiet) audio.sfx('ability', { char });
    this.players[player]!.bump(6);
    this.host.rumble(player, 0.8, 260);
    if (!this.quiet) this.fx.words(this.at(x, y, 1.9), ROSTER[char].ability.name.toUpperCase() + '!', accent, 1.1);
    const ring = (color: string, r: number, sec: number): void => this.fx.ring(this.at(x, y, 0.06), color, r, sec);
    switch (char) {
      case 'gemma':
        ring(accent, 6, 0.55); ring('#ffffff', 4.5, 0.45); ring(accent2, 6, 0.8);
        if (!this.quiet && this.host.shake) rig.shake(0.7);
        break;
      case 'claude':
        ring(accent, 7, 1.1); ring('#ffe2d2', 5, 0.9);
        this.fx.hearts(this.at(x, y, 0.8), 10);
        break;
      case 'dipsy': ring(accent, 9, 1.4); ring(accent2, 5, 1.1); break;
      case 'kimi': ring('#ffffff', 5, 0.9); this.fx.confetti(this.at(x, y, 0.6), 20); break;
      case 'mini': this.fx.puff(this.at(x, y, 0.4), accent); this.fx.puff(this.at(x, y, 0.4), '#ffffff'); break;
      case 'inky': this.fx.crumbs(this.at(x, y, 0.4), '#2a1c4a', 18); ring(accent, 1.6, 0.5); break;
      case 'chonk': ring(accent2, 3, 0.6); this.fx.confetti(this.at(x, y, 0.6), 30); if (!this.quiet && this.host.shake) rig.shake(0.45); break;
      case 'neon': ring(accent, 2.4, 0.4); ring(accent2, 3.2, 0.5); break;
    }
    this.say(char, 'ability', 0.8, 2);
  }

  dispose(): void {
    for (const a of this.players) a.dispose();
    for (const a of this.friends.values()) a.dispose();
    for (const a of this.gloomies) a.dispose();
    for (const v of this.treats.values()) v.model.dispose();
    for (const v of this.props.values()) { v.model?.dispose(); v.decoy?.dispose(); }
    this.pellets.dispose();
    this.fx.dispose();
    this.arena.dispose();
    this.sky.dispose();
    this.root.removeFromParent();
  }
}
