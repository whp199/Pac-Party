// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The camera. Every mode describes the view it wants as a small pose (what to look at, from where, how
 * wide); poses can be blended, so changing modes, closing in on a hug and shaking all stack up cleanly.
 * While playing, north is always up on the screen.
 */
import * as THREE from 'three';

export type CameraMode = 'close' | 'classic' | 'cinema' | 'showcase';

interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; dist: number; fov: number }
const pose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 1, dist: 10, fov: 34 });
const copy = (to: Pose, from: Pose): void => { Object.assign(to, from); };
function aim(to: Pose, x: number, y: number, z: number, yaw: number, pitch: number, dist: number, fov: number): void {
  to.x = x; to.y = y; to.z = z; to.yaw = yaw; to.pitch = pitch; to.dist = dist; to.fov = fov;
}

const RAD = Math.PI / 180;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
const ease = (k: number): number => { const t = clamp(k, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

function mix(out: Pose, a: Pose, b: Pose, k: number): void {
  out.x = a.x + (b.x - a.x) * k; out.y = a.y + (b.y - a.y) * k; out.z = a.z + (b.z - a.z) * k;
  out.yaw = a.yaw + wrap(b.yaw - a.yaw) * k;
  out.pitch = a.pitch + (b.pitch - a.pitch) * k;
  out.dist = a.dist * Math.pow(b.dist / a.dist, k);
  out.fov = a.fov + (b.fov - a.fov) * k;
}

/** A number that glides to its goal without ever jerking (critically damped, any frame rate). */
class Glide {
  v = 0;
  private speed = 0;
  set(v: number): void { this.v = v; this.speed = 0; }
  to(goal: number, time: number, dt: number, max = Infinity): void {
    if (dt <= 0) return;
    const w = 2 / time;
    const reach = max * time;
    const d = clamp(this.v - goal, -reach, reach);
    const g = this.v - d;
    const k = Math.exp(-w * dt);
    const tmp = (this.speed + w * d) * dt;
    this.speed = (this.speed - w * tmp) * k;
    this.v = g + (d + tmp) * k;
  }
}

/** Close view: 13 cells across at 16:9. */
const CLOSE = { fov: 34, pitch: 56 * RAD, dist: 11.96 };
const CLASSIC = { fov: 30, pitch: 63 * RAD };
/** Share of the picture height that the HUD covers at the top. */
const HUD = 0.09;

/**
 * The director's shots, taken in turn. They aim above the focus: the party walks through the lower half
 * of the picture, the sky fills the top, and the eye (y + dist * sin(pitch)) stays well above the walls.
 */
const SHOTS = [
  { dist: 6.7, pitch: 13 * RAD, y: 1.5, fov: 46, orbit: 0.075, seconds: 14 },
  { dist: 5.0, pitch: 17 * RAD, y: 1.05, fov: 42, orbit: -0.05, seconds: 10 },
  { dist: 10.5, pitch: 25 * RAD, y: 1.2, fov: 46, orbit: 0.11, seconds: 11 },
  { dist: 7.6, pitch: 12 * RAD, y: 1.65, fov: 44, orbit: -0.07, seconds: 13 },
];

/** Seconds that the camera takes from one shot to the next. */
const SHOT_BLEND = 2.6;
const SHAKE_SECONDS = 0.4;

export class CameraRig {
  mode: CameraMode = 'close';
  shakeEnabled = true;
  /** Share of the picture's width that a panel covers on the left; the view centres itself in what is left. */
  coverLeft = 0;
  readonly position = new THREE.Vector3();

  private w = 19;
  private h = 19;
  private aspect = 16 / 9;
  private readonly focus: THREE.Vector3[] = [new THREE.Vector3()];
  private hug = 0;
  private readonly hugAt = new THREE.Vector3();

  private t = 0;
  private lastMode: CameraMode = 'close';
  private blend = 1;
  private readonly live = pose();
  private readonly shown = pose();
  private readonly from = pose();
  private readonly want = pose();
  private readonly close = pose();
  /** Maze size and aspect ratio that the classic pose was solved for. */
  private readonly solved = new THREE.Vector3();
  private readonly classicPose = pose();

  private readonly gx = new Glide();
  private readonly gz = new Glide();
  private readonly gd = new Glide();
  private readonly vel = new THREE.Vector2();
  private readonly before = new THREE.Vector3();
  /** She came out at the other end of a tunnel in this frame. */
  private warped = false;

  private shot = 0;
  private shotTime = 0;
  private az = 0.55;
  private orbit = 0.075;
  private drift = 0;
  private readonly cine = pose();
  private readonly sy = new Glide();
  private readonly sp = new Glide();
  private readonly sd = new Glide();
  private readonly sf = new Glide();

  private shakeLeft = 0;
  private shakeAmount = 0;
  private readonly cover = new Glide();
  private covered = 0;
  private readonly look = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    this.gd.set(CLOSE.dist);
    this.cut(SHOTS[0]);
  }

  setMaze(w: number, h: number): void { this.w = w; this.h = h; }

  update(dt: number, aspect: number, focus: THREE.Vector3[], hug: number, hugAt: THREE.Vector3 | null): void {
    this.t += dt;
    this.aspect = aspect;
    this.hug = clamp(hug, 0, 1);
    if (hugAt) this.hugAt.copy(hugAt);
    while (this.focus.length < focus.length) this.focus.push(new THREE.Vector3());
    this.focus.length = Math.max(1, focus.length);
    for (let i = 0; i < focus.length; i++) this.focus[i].copy(focus[i]);

    if (this.mode !== this.lastMode) {
      copy(this.from, this.shown);
      this.blend = 0;
      this.lastMode = this.mode;
    }
    this.blend = Math.min(1, this.blend + dt / 0.9);
    this.track(dt);
    this.think(dt, false);
    this.apply(dt);
  }

  shake(amount: number): void {
    if (!this.shakeEnabled || amount <= 0) return;
    this.shakeAmount = Math.max(amount, this.shakeLeft > 0 ? this.shakeAmount : 0);
    this.shakeLeft = SHAKE_SECONDS;
  }

  snap(): void {
    this.lastMode = this.mode;
    this.blend = 1;
    this.vel.set(0, 0);
    this.before.copy(this.focus[0]);
    this.shakeLeft = 0;
    this.cover.set(this.coverLeft);
    this.think(0, true);
    this.apply(0);
  }

  /**
   * Smoothed walking velocity of the first focus point; warps through a tunnel do not count. After one the
   * view cuts to the other side: gliding there would leave her out of the picture just when she is chased.
   */
  private track(dt: number): void {
    const f = this.focus[0];
    const dx = f.x - this.before.x, dz = f.z - this.before.z;
    this.warped = (this.focus.length === 1 || this.mode === 'cinema') && Math.abs(dx) > this.w / 2;
    this.before.copy(f);
    if (dt <= 0 || dx * dx + dz * dz > 2.25) return;
    const k = 1 - Math.exp(-dt * 5);
    this.vel.x += (dx / dt - this.vel.x) * k;
    this.vel.y += (dz / dt - this.vel.y) * k;
  }

  private think(dt: number, now: boolean): void {
    const { live } = this;
    if (this.mode === 'close') { this.thinkClose(dt, now); copy(live, this.close); }
    else if (this.mode === 'classic') { this.thinkClassic(); copy(live, this.classicPose); }
    else if (this.mode === 'cinema') { this.thinkCinema(dt, now); copy(live, this.cine); }
    else this.thinkShowcase(live);

    if (this.hug > 0 && this.mode !== 'showcase') {
      const w = this.want;
      // the overview only leans in a little, the other views go all the way
      const share = this.mode === 'classic' ? 0.3 : 1;
      w.x = this.hugAt.x; w.y = 0.46; w.z = this.hugAt.z;
      w.yaw = this.mode === 'cinema' ? live.yaw : this.mode === 'classic' ? 0 : 0.26;
      w.pitch = 47 * RAD; w.dist = 4.9; w.fov = 33;
      mix(live, live, w, ease(this.hug) * share);
    }
    if (this.blend < 1) mix(this.shown, this.from, live, ease(this.blend));
    else copy(this.shown, live);
  }

  private thinkClose(dt: number, now: boolean): void {
    const tanV = Math.tan(CLOSE.fov * RAD / 2), tanH = tanV * this.aspect;
    const sin = Math.sin(CLOSE.pitch), cos = Math.cos(CLOSE.pitch);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const f of this.focus) { x0 = Math.min(x0, f.x); x1 = Math.max(x1, f.x); z0 = Math.min(z0, f.z); z1 = Math.max(z1, f.z); }
    const sx = (x1 - x0) / 2, sz = (z1 - z0) / 2;
    const base = CLOSE.dist * clamp(Math.sqrt(16 / 9 / this.aspect), 0.86, 1.3);
    const both = Math.max((sx + 1.8) / tanH + sz * cos, (sz * sin + 1.7) / tanV + sz * cos);
    this.thinkClassic();
    const dist = clamp(both, base, Math.max(base, this.classicPose.dist * 0.92));

    if (now) this.gd.set(dist); else this.gd.to(dist, 0.6, dt);
    const d = this.gd.v;
    const alone = this.focus.length === 1 ? 1 : 0.35;
    const time = 0.3;
    // the first part makes up for the lag of the glide, the rest looks ahead
    const ahead = (time + 0.13) * alone;
    let x = (x0 + x1) / 2 + this.vel.x * ahead, z = (z0 + z1) / 2 + this.vel.y * ahead;

    // keep the view on the maze; what is visible north and south of the middle depends on the tilt
    const eye = d * sin, back = d * cos;
    const north = eye / Math.tan(CLOSE.pitch - CLOSE.fov * RAD / 2) - back;
    const south = back - eye / Math.tan(CLOSE.pitch + CLOSE.fov * RAD / 2);
    const half = d * tanH;
    x = clamp(x, -0.5 - 0.9 + half, this.w - 0.5 + 0.9 - half);
    z = clamp(z, -0.5 - 1.5 + north, this.h - 0.5 + 0.8 - south);
    if (now || this.warped) { this.gx.set(x); this.gz.set(z); } else { this.gx.to(x, time, dt, 34); this.gz.to(z, time, dt, 34); }
    aim(this.close, this.gx.v, 0.25, this.gz.v, 0, CLOSE.pitch, d, CLOSE.fov);
  }

  /** The smallest distance from which the whole maze fits below the HUD, solved exactly. */
  private thinkClassic(): void {
    const { solved } = this;
    if (solved.x === this.w && solved.y === this.h && solved.z === this.aspect) return;
    solved.set(this.w, this.h, this.aspect);
    const tanV = Math.tan(CLASSIC.fov * RAD / 2);
    const top = tanV * (1 - 2 * HUD - 0.03), bottom = tanV * 0.955, side = tanV * this.aspect * 0.965;
    const sin = Math.sin(CLASSIC.pitch), cos = Math.cos(CLASSIC.pitch);
    const cx = (this.w - 1) / 2, cz = (this.h - 1) / 2;
    let dist = 0, a = -Infinity, b = Infinity;
    for (const [x, z] of [[this.w / 2 + 0.3, this.h / 2 + 0.3], [this.w / 2 + 0.3, -this.h / 2 - 0.3]]) for (const y of [0, 0.7]) {
      const v = y * cos - z * sin, depth = -y * sin - z * cos;       // in camera axes: up, and away from the eye
      dist = Math.max(dist, x / side - depth);
      a = Math.max(a, v - top * depth);
      b = Math.min(b, v + bottom * depth);
    }
    dist = Math.max(dist, (a - b) / (top + bottom));
    // centre between the two vertical limits
    const lift = ((a - top * dist) + (b + bottom * dist)) / 2;
    // moving the aim along the picture's up axis: split into ground and height, then back onto the ground
    aim(this.classicPose, cx, lift * cos, cz - lift * sin, 0, CLASSIC.pitch, dist, CLASSIC.fov);
  }

  private thinkCinema(dt: number, now: boolean): void {
    this.shotTime += dt;
    if (this.shotTime > SHOTS[this.shot].seconds) { this.shotTime = 0; this.shot = (this.shot + 1) % SHOTS.length; }
    const s = SHOTS[this.shot];
    this.orbit += (s.orbit - this.orbit) * (1 - Math.exp(-dt * 0.55));
    this.az += this.orbit * dt;
    let drift = 0;
    if (this.vel.length() > 0.5) {
      // drift towards a three-quarter view of the face, too slowly to notice
      const face = Math.atan2(this.vel.x, this.vel.y);
      const side = wrap(this.az - face) > 0 ? 0.6 : -0.6;
      drift = clamp(wrap(face + side - this.az) * 0.25, -0.16, 0.16);
    }
    this.drift += (drift - this.drift) * (1 - Math.exp(-dt * 1.2));
    this.az += this.drift * dt;
    const f = this.focus[0];
    // a little towards the middle of the maze, so that the view is never mostly empty
    const x = f.x * 0.9 + (this.w - 1) / 2 * 0.1 + this.vel.x * 0.45, z = f.z * 0.9 + (this.h - 1) / 2 * 0.1 + this.vel.y * 0.45;
    if (now) { this.gx.set(x); this.gz.set(z); this.cut(s); }
    else {
      if (this.warped) { this.gx.set(x); this.gz.set(z); }
      this.gx.to(x, 0.75, dt, 9); this.gz.to(z, 0.75, dt, 9);
      this.sy.to(s.y, SHOT_BLEND, dt); this.sp.to(s.pitch, SHOT_BLEND, dt); this.sd.to(s.dist, SHOT_BLEND, dt); this.sf.to(s.fov, SHOT_BLEND, dt);
    }
    aim(this.cine, this.gx.v, this.sy.v, this.gz.v, this.az, this.sp.v, this.sd.v, this.sf.v);
  }

  private cut(s: (typeof SHOTS)[number]): void { this.sy.set(s.y); this.sp.set(s.pitch); this.sd.set(s.dist); this.sf.set(s.fov); }

  private thinkShowcase(out: Pose): void {
    let x0 = Infinity, x1 = -Infinity, z = 0;
    for (const f of this.focus) { x0 = Math.min(x0, f.x); x1 = Math.max(x1, f.x); z += f.z / this.focus.length; }
    const fov = 28, tanV = Math.tan(fov * RAD / 2);
    // cards cover both sides, two fifths in the middle are free
    const dist = Math.max(5.4, ((x1 - x0) / 2 + 0.8) / (tanV * Math.min(this.aspect, 1.9) * 0.4));
    // aiming below the feet lifts the row into the upper middle of the picture
    aim(out, (x0 + x1) / 2, 0.52 - 0.2 * tanV * dist, z, Math.sin(this.t * 0.35) * 0.07, 5.5 * RAD, dist, fov);
  }

  private apply(dt: number): void {
    const p = this.shown, { camera } = this;
    const cos = Math.cos(p.pitch);
    this.look.set(p.x, p.y, p.z);
    this.position.set(p.x + Math.sin(p.yaw) * cos * p.dist, p.y + Math.sin(p.pitch) * p.dist, p.z + Math.cos(p.yaw) * cos * p.dist);
    camera.position.copy(this.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.look);
    if (this.shakeLeft > 0) {
      this.shakeLeft = Math.max(0, this.shakeLeft - dt);
      if (this.shakeEnabled) {
        const k = this.shakeLeft / SHAKE_SECONDS;
        const a = Math.min(1.2, this.shakeAmount) * k * k * p.dist * 0.014;
        this.right.setFromMatrixColumn(camera.matrixWorld, 0);
        this.up.setFromMatrixColumn(camera.matrixWorld, 1);
        camera.position.addScaledVector(this.right, a * Math.sin(this.t * 71)).addScaledVector(this.up, a * Math.sin(this.t * 89 + 1.3));
        camera.rotateZ(a * 0.05 * Math.sin(this.t * 63 + 0.4));
      }
    }
    this.cover.to(this.coverLeft, 0.5, dt);
    const cover = Math.abs(this.cover.v - this.coverLeft) < 1e-4 ? this.coverLeft : this.cover.v;
    if (camera.fov !== p.fov || camera.aspect !== this.aspect || cover !== this.covered) {
      camera.fov = p.fov;
      this.covered = cover;
      camera.setViewOffset(this.aspect, 1, -cover / 2 * this.aspect, 0, this.aspect, 1);
    }
    camera.updateMatrixWorld();
  }
}
