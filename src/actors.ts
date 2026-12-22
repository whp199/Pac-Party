// SPDX-License-Identifier: AGPL-3.0-or-later
/** Moves chibis and gloomies the way the simulation says, with all the bounce it does not know about. */
import * as THREE from 'three';
import { REST_POSE, type BeatInfo, type CharId, type ChibiPose, type Dir, type Expr, type GloomyKind, type GloomyState } from './core/types';
import { createChibi, type Chibi } from './render/chibi/index';
import { createGloomy, type GloomyModel, type GloomyPose } from './render/gloomy';
import { addBlob, removeBlob } from './render/stage';
import { lagLeft } from './sim/sim';

/**
 * Yaw per direction. South (towards the camera) is 0. Walking east or west she turns a little less than
 * a quarter, so that the face stays in the picture.
 */
const YAW: readonly number[] = [Math.PI, 0.94, 0, -0.94];
/** Leaning back towards the steep camera shows the face instead of the crown of the head. */
const TILT = -0.46;
/** Whoever stands still for so many seconds turns round to the player. */
const LOOK_AFTER = 0.6;
const PIVOT = 0.42;

export const damp = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-rate * dt));
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

const turnTowards = (from: number, to: number, rate: number, dt: number): number => {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + d * (1 - Math.exp(-rate * dt));
};

export interface ActorInput {
  x: number;
  z: number;
  dir: Dir;
  /** Overrides the yaw that belongs to `dir`. */
  yaw: number | null;
  run: number;
  mouth: number;
  expr: Expr;
  hug: number;
  /** 0..1 how high to dance on the beat. */
  dance: number;
  scale: number;
  flash: number;
  visible: boolean;
}

export const actorInput = (): ActorInput => ({
  x: 0, z: 0, dir: 2, yaw: null, run: 0, mouth: 0, expr: 'idle', hug: 0, dance: 0, scale: 1, flash: 0, visible: true,
});

/** How far somebody is drawn from where the rules have her: into a hug, and softly back out of it. */
export class Shift {
  x = 0;
  z = 0;
  private toX = 0;
  private toZ = 0;

  /** Where to, for this frame; without it the way leads back. */
  aim(x: number, z: number): void { this.toX = x; this.toZ = z; }

  step(dt: number): void {
    this.x = damp(this.x, this.toX, 13, dt);
    this.z = damp(this.z, this.toZ, 13, dt);
    this.toX = this.toZ = 0;
  }
}

export class ChibiActor {
  readonly root = new THREE.Group();
  readonly in: ActorInput = actorInput();
  readonly shift = new Shift();
  private readonly turn = new THREE.Group();
  private readonly chibi: Chibi;
  private readonly pose: ChibiPose = { ...REST_POSE };
  private yaw = 0;
  private mouth = 0;
  private squash = 0;
  private squashV = 0;
  private scale = 1;
  private lean = 0;
  private still = 99;
  private blinkIn: number;
  private readonly seed: number;

  constructor(readonly id: CharId, seed: number, tilt = TILT) {
    this.chibi = createChibi(id);
    this.seed = seed;
    this.blinkIn = 1.5 + (seed * 1.7) % 3;
    const pivot = new THREE.Group();
    pivot.position.y = PIVOT;
    pivot.rotation.x = tilt;
    this.turn.add(this.chibi.root);
    this.chibi.root.position.y -= PIVOT;
    pivot.add(this.turn);
    this.root.add(pivot);
    addBlob(this.root);
  }

  /** A little jelly wobble: positive squashes, negative stretches. */
  bump(v: number): void { this.squashV += v; }

  face(dir: Dir): void { this.yaw = YAW[dir]; }

  update(t: number, dt: number, beat: BeatInfo): void {
    const i = this.in;
    this.root.visible = i.visible;
    if (!i.visible) return;
    this.shift.step(dt);
    this.root.position.set(i.x + this.shift.x, 0, i.z + this.shift.z);
    this.still = i.run > 0 ? 0 : this.still + dt;
    const want = i.yaw ?? (this.still > LOOK_AFTER ? 0 : YAW[i.dir]);
    const before = this.yaw;
    this.yaw = turnTowards(this.yaw, want, 16, dt);
    const spin = dt > 0 ? Math.atan2(Math.sin(this.yaw - before), Math.cos(this.yaw - before)) / dt : 0;
    this.lean = damp(this.lean, THREE.MathUtils.clamp(-spin * 0.02, -0.22, 0.22), 12, dt);
    this.turn.rotation.y = this.yaw;

    // the mouth snaps shut faster than it opens
    this.mouth = damp(this.mouth, i.mouth, i.mouth < this.mouth ? 38 : 26, dt);
    // squash is a damped spring
    const steps = dt > 0.02 ? 2 : 1;
    for (let k = 0; k < steps; k++) {
      const h = dt / steps;
      this.squashV += (-this.squash * 260 - this.squashV * 17) * h;
      this.squash += this.squashV * h;
    }
    this.scale = damp(this.scale, i.scale, 9, dt);
    this.root.scale.setScalar(this.scale);

    this.blinkIn -= dt;
    if (this.blinkIn < -0.13) this.blinkIn = 2 + Math.abs(Math.sin(t * 12.9 + this.seed * 78.2)) * 3.2;
    const canBlink = i.expr === 'idle' || i.expr === 'smug' || i.expr === 'determined';

    const p = this.pose;
    const beatHop = i.dance > 0 && beat.playing ? Math.max(0, Math.sin(beat.phase * Math.PI)) * i.dance * 0.16 : 0;
    const idleHop = i.dance > 0 && !beat.playing ? Math.abs(Math.sin(t * 5 + this.seed)) * i.dance * 0.1 : 0;
    p.t = t + this.seed * 3.7;
    p.mouth = this.mouth;
    p.expr = canBlink && this.blinkIn < 0 ? 'blink' : i.expr;
    p.squash = THREE.MathUtils.clamp(this.squash + beat.kick * 0.1 * (1 - i.run * 0.4), -1, 1);
    p.hop = beatHop + idleHop + i.run * Math.abs(Math.sin((t + this.seed) * 13)) * 0.035;
    p.hug = damp(p.hug, i.hug, 14, dt);
    p.run = damp(p.run, i.run, 12, dt);
    p.lean = this.lean;
    p.flash = i.flash;
    this.chibi.setPose(p);
  }

  dispose(): void {
    removeBlob(this.root);
    this.root.removeFromParent();
    this.chibi.dispose();
  }
}

export class GloomyActor {
  readonly root = new THREE.Group();
  readonly shift = new Shift();
  private readonly model: GloomyModel;
  private readonly pose: GloomyPose = { t: 0, status: 'nook', yaw: 0, moving: false, ending: false, lag: 0 };
  private yaw = 0;

  constructor(readonly kind: GloomyKind) {
    this.model = createGloomy(kind);
    this.root.add(this.model.root);
  }

  /** `cheer`: the stage is won, and they are as happy about it as everybody. */
  update(g: GloomyState, x: number, z: number, t: number, dt: number, ending: boolean, cheer = false): void {
    this.shift.step(dt);
    this.root.position.set(x + this.shift.x, 0, z + this.shift.z);
    this.yaw = turnTowards(this.yaw, cheer ? 0 : YAW[g.dir], 12, dt);
    const p = this.pose;
    const moved = Math.abs(g.x - g.px) + Math.abs(g.y - g.py) > 1e-5;
    p.t = t;
    p.status = cheer ? 'happy' : g.status;
    p.yaw = this.yaw;
    p.moving = moved;
    p.ending = ending;
    p.lag = damp(p.lag, g.kind === 'laggy' && lagLeft(g) > 0 ? 1 : 0, 14, dt);
    this.model.setPose(p);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.model.dispose();
  }
}
