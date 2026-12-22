// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Keyboard and gamepads, for steering and for menus.
 *
 * One player: every key and every pad belongs to her. Two players: WASD with Space or left Shift is
 * player 1, the arrows with Enter, right Shift or right Ctrl are player 2. A single pad goes to player 2
 * if player 1 is at the keyboard, otherwise the first pad is player 1 and the second is player 2.
 *
 * The lobby (character select) knows better: there the device that opened the page is player 1. If that
 * was the mouse, it is the first device that is touched. The choice stays for the game.
 * Many people steer with one hand and confirm with the other, or change from the mouse to the keyboard.
 * So Enter and Space always choose for player 1 until somebody joins, and nobody joins by accident:
 * player 2 presses the Shift key of her half of the keyboard, or A on another pad.
 */
import type { Dir, PlayerInput } from '../core/types';

export type NavAction = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'pause' | 'camera' | 'fullscreen' | 'mute';

export type KeySet = 'wasd' | 'arrows';
/** Half of the keyboard, or the index of a gamepad. */
export type Device = KeySet | number;

interface Key { set: KeySet; dir: Dir | null }

const move = (set: KeySet, dir: Dir): Key => ({ set, dir });
const KEYS: Readonly<Record<string, Key>> = {
  KeyW: move('wasd', 0), KeyD: move('wasd', 1), KeyS: move('wasd', 2), KeyA: move('wasd', 3),
  ArrowUp: move('arrows', 0), ArrowRight: move('arrows', 1), ArrowDown: move('arrows', 2), ArrowLeft: move('arrows', 3),
  Space: { set: 'wasd', dir: null }, ShiftLeft: { set: 'wasd', dir: null },
  Enter: { set: 'arrows', dir: null }, NumpadEnter: { set: 'arrows', dir: null },
  ShiftRight: { set: 'arrows', dir: null }, ControlRight: { set: 'arrows', dir: null },
};
const OK_KEYS: readonly string[] = ['Space', 'Enter', 'NumpadEnter'];
const DIR_NAV = ['up', 'right', 'down', 'left'] as const;

const BTN = { a: 0, b: 1, x: 2, y: 3, start: 9 } as const;
/** D-pad buttons in the order of Dir. */
const DPAD: readonly number[] = [12, 15, 13, 14];
const STICK_ON = 0.5;
const STICK_OFF = 0.35;
/** The other axis has to be this much stronger before the stick changes its mind. */
const STICK_KEEP = 1.3;

const REPEAT_FIRST = 380;
const REPEAT_NEXT = 115;

/** Left stick to one of four directions, with hysteresis around the dead zone and the diagonals. */
export function stickDir(x: number, y: number, was: Dir | null): Dir | null {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  if (Math.hypot(x, y) < (was === null ? STICK_ON : STICK_OFF)) return null;
  const wasX = was === 1 || was === 3;
  const wasY = was === 0 || was === 2;
  const horizontal = wasX ? ax * STICK_KEEP >= ay : wasY ? ax > ay * STICK_KEEP : ax >= ay;
  return horizontal ? (x > 0 ? 1 : 3) : (y > 0 ? 2 : 0);
}

interface Held { src: string; device: Device; dir: Dir }

interface PadState {
  index: number;
  down: boolean[];
  stick: Dir | null;
  seen: boolean;
  /** Its buttons carry shapes instead of letters. */
  shapes: boolean;
}

const PLAYSTATION = /054c|dualsense|dualshock|playstation/i;

interface Seat {
  /** A direction pressed since the last read, even if it was let go again. */
  tap: Dir | null;
  ability: boolean;
  last: Device | null;
  readonly out: PlayerInput;
}

const seat = (): Seat => ({ tap: null, ability: false, last: null, out: { dir: null, ability: false, held: false } });

export class Input {
  onNav: ((a: NavAction, player: number) => void) | null = null;
  /** The pad somebody is playing with is gone: unplugged, or its battery is empty. */
  onLost: (() => void) | null = null;

  /** Directions held down right now, oldest first. */
  private readonly held: Held[] = [];
  private readonly seats: readonly [Seat, Seat] = [seat(), seat()];
  private readonly pads = new Map<number, PadState>();
  private players: 1 | 2 = 1;
  private lobby = false;
  private readonly claims: [Device | null, Device | null] = [null, null];
  private lastDevice: Device | null = null;
  private inMenu = false;
  private rightCtrl = false;
  private repeatSrc = '';
  private repeatAt = 0;
  private fresh = false;
  private active = false;

  constructor(private readonly target: Window, private readonly now: () => number = () => performance.now()) {
    target.addEventListener('keydown', (e) => this.keyDown(e));
    target.addEventListener('keyup', (e) => {
      if (e.code === 'ControlRight') this.rightCtrl = false;
      this.release(e.code);
    });
    target.addEventListener('blur', () => this.releaseKeys());
    target.addEventListener('pointerdown', () => { this.fresh = true; this.lastDevice = null; });
  }

  // ----------------------------------------------------------------------------------- who is who

  /** Starts a game for one or two. Devices claimed in the lobby keep their player. */
  setPlayers(n: 1 | 2): void {
    this.players = n;
    this.lobby = false;
    if (n === 1) { this.claims.fill(null); this.seats[1].last = null; }
    this.forget();
  }

  /**
   * Menus: Escape goes back instead of pausing. Leaving the menu forgets half-finished presses, so that
   * the key that chose "Start" does not also fire the ability. A key still down from steering does not run
   * through the menu that opens.
   */
  set menu(on: boolean) {
    if (on === this.inMenu) return;
    this.inMenu = on;
    this.repeatSrc = '';
    this.forget();
  }

  /**
   * Opens the character select: the device used last is player 1, everybody else may join. When two come
   * back from a later page, player 1 stays who she was.
   */
  openLobby(): void {
    this.lobby = true;
    this.players = 1;
    if (this.claims[1] === null) this.claims[0] = this.lastDevice;
    this.claims[1] = null;
  }

  /** Player 2 changed her mind; the lobby stays open. */
  unjoin(): void {
    this.claims[1] = null;
  }

  /** The page was left. Who joined stays joined. */
  closeLobby(): void {
    this.lobby = false;
    if (this.claims[1] !== null) this.players = 2;
  }

  /** What a second player has to press in the lobby. */
  joinHint(): { key: string; pad: boolean } {
    let others = 0;
    for (const p of this.pads.values()) if (p.index !== this.claims[0]) others++;
    // as long as nobody has touched anything, the first pad belongs to player 1
    return { key: this.claims[0] === 'arrows' ? 'Left Shift' : 'Right Shift', pad: others > (this.claims[0] === null ? 1 : 0) };
  }

  /** What `player` pressed last; for one player any device counts. */
  device(player: number): Device | null {
    return this.seats[player]?.last ?? this.claims[player] ?? null;
  }

  /** How the buttons of the pad in use are marked: A B X Y, or the shapes of a PlayStation pad. */
  padStyle(): 'letters' | 'shapes' {
    const used = typeof this.lastDevice === 'number' ? this.pads.get(this.lastDevice) : [...this.pads.values()][0];
    return used?.shapes ? 'shapes' : 'letters';
  }

  private ownerOf(d: Device): number {
    if (this.claims[0] === d) return 0;
    if (this.claims[1] === d) return 1;
    if (this.lobby) return this.claims[1] === null ? -1 : this.defaultOwner(d);
    return this.players === 1 ? 0 : this.defaultOwner(d);
  }

  private defaultOwner(d: Device): number {
    const [c0, c1] = this.claims;
    if (typeof d === 'string') {
      // one at the keyboard, the other with a pad: all keys are hers. If the pad is gone, both get a half again
      if (typeof c0 === 'string' && typeof c1 === 'number' && this.pads.has(c1)) return 0;
      if (typeof c0 === 'number' && typeof c1 === 'string' && this.pads.has(c0)) return 1;
      if (typeof c0 === 'string') return 1;
      if (typeof c1 === 'string') return 0;
      return d === 'wasd' ? 0 : 1;
    }
    let place = 0;
    let free = 0;
    for (const p of this.pads.values()) {
      if (p.index === c0 || p.index === c1) continue;
      if (p.index < d) place++;
      free++;
    }
    const oneAtKeys = c0 === null ? free < 2 : typeof c0 === 'string';
    const takers: number[] = [];
    if (typeof c0 !== 'number' && !oneAtKeys) takers.push(0);
    if (typeof c1 !== 'number') takers.push(1);
    if (oneAtKeys) takers.push(0);
    return takers[place] ?? -1;
  }

  /** Lobby: decides who pressed. Player 1 may change between the halves of the keyboard until somebody joins. */
  private claim(d: Device, press: 'dir' | 'ok' | 'join' | 'other'): number {
    const owner = this.ownerOf(d);
    if (!this.lobby || this.claims[1] !== null) return owner;
    const first = this.claims[0];
    const pad = typeof d === 'number';
    if (press === 'join' || (press === 'ok' && pad && first !== null && first !== d)) {
      this.claims[1] = d;
      if (!pad && (first === null || first === d)) this.claims[0] = d === 'wasd' ? 'arrows' : 'wasd';
      this.seats[0].last = this.claims[0];
      this.seats[1].last = d;
      return 1;
    }
    if (owner >= 0) return owner;
    if (first === null) { this.claims[0] = d; return 0; }
    if (pad) return -1;
    if (press === 'dir' && typeof first === 'string') this.claims[0] = d;
    return 0;
  }

  // --------------------------------------------------------------------------------------- reading

  /** Once per frame: reads the pads and repeats held menu directions. */
  poll(): void {
    this.readPads();
    this.active = this.fresh || this.held.length > 0;
    this.fresh = false;
    this.repeat();
  }

  /** The newest direction held, or one tapped since the last call. Consumes taps and ability presses. */
  player(i: number): PlayerInput {
    const s = this.seats[i]!;
    let dir = s.tap;
    for (let k = this.held.length - 1; k >= 0 && dir === null; k--) {
      const h = this.held[k]!;
      if (this.ownerOf(h.device) === i) dir = h.dir;
    }
    s.out.held = s.tap === null && dir !== null;
    s.out.dir = dir;
    s.out.ability = s.ability;
    s.tap = null;
    s.ability = false;
    return s.out;
  }

  /** Was anything pressed or held between the last two polls? The mouse only counts when it clicks. */
  anyActivity(): boolean {
    return this.active;
  }

  rumble(player: number, strong: number, ms: number): void {
    for (const pad of this.target.navigator.getGamepads()) {
      if (!pad || this.ownerOf(pad.index) !== player) continue;
      void pad.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: Math.min(1, strong * 1.4) }).catch(() => undefined);
    }
  }

  // -------------------------------------------------------------------------------------- pressing

  private press(src: string, device: Device, dir: Dir): void {
    this.fresh = true;
    this.lastDevice = device;
    this.release(src);
    this.held.push({ src, device, dir });
    const owner = this.claim(device, 'dir');
    if (owner < 0) return;
    const s = this.seats[owner]!;
    s.tap = dir;
    s.last = device;
    this.repeatSrc = src;
    this.repeatAt = this.now() + REPEAT_FIRST;
    this.onNav?.(DIR_NAV[dir], owner);
  }

  private fire(device: Device): void {
    this.fresh = true;
    this.lastDevice = device;
    const owner = this.ownerOf(device);
    if (owner < 0) return;
    this.seats[owner]!.ability = true;
    this.seats[owner]!.last = device;
  }

  private act(a: NavAction, device: Device | null, join = false): void {
    this.fresh = true;
    if (device !== null) this.lastDevice = device;
    // Start on a pad means "ok" in menus
    const owner = device === null ? 0 : this.claim(device, join ? 'join' : a === 'ok' || a === 'pause' ? 'ok' : 'other');
    if (device !== null && owner >= 0) this.seats[owner]!.last = device;
    // before anybody joins, everything but "ok" from a stranger is meant for the page
    this.onNav?.(a, Math.max(0, owner));
  }

  private release(src: string): void {
    const at = this.held.findIndex((h) => h.src === src);
    if (at >= 0) this.held.splice(at, 1);
  }

  /** The key-up of a key held while the window loses focus never arrives. Pads do not have that problem. */
  private releaseKeys(): void {
    for (let i = this.held.length - 1; i >= 0; i--) if (typeof this.held[i]!.device === 'string') this.held.splice(i, 1);
    this.rightCtrl = false;
    this.forget();
  }

  private forget(): void {
    for (const s of this.seats) { s.tap = null; s.ability = false; }
  }

  private repeat(): void {
    const newest = this.held[this.held.length - 1];
    if (!newest || newest.src !== this.repeatSrc) return;
    const t = this.now();
    if (t < this.repeatAt) return;
    this.repeatAt = t + REPEAT_NEXT;
    const owner = this.ownerOf(newest.device);
    if (owner >= 0) this.onNav?.(DIR_NAV[newest.dir], owner);
  }

  // -------------------------------------------------------------------------------------- keyboard

  private keyDown(e: KeyboardEvent): void {
    // right Ctrl is a game key, so it does not turn the other player's letters into shortcuts
    if (e.metaKey || (e.ctrlKey && e.code !== 'ControlRight' && !this.rightCtrl)) return;
    const key = KEYS[e.code];
    const full = e.code === 'F11' || (e.altKey && e.code === 'Enter');
    if (e.altKey && !full) return;
    const other = this.keyAction(e.code);
    if (!key && !other && !full) return;
    e.preventDefault();
    if (e.repeat) return;
    if (full) { this.act('fullscreen', null); return; }
    if (e.code === 'ControlRight') this.rightCtrl = true;
    if (other) { this.act(other, null); return; }
    const { set, dir } = key!;
    if (dir !== null) { this.press(e.code, set, dir); return; }
    this.fire(set);
    const open = this.lobby && this.claims[1] === null;
    if (OK_KEYS.includes(e.code)) this.act('ok', set);
    else if (open && set !== this.claims[0]) this.act('ok', set, true);
  }

  private keyAction(code: string): NavAction | null {
    switch (code) {
      case 'Escape': return this.inMenu ? 'back' : 'pause';
      case 'Backspace': return 'back';
      case 'KeyP': return this.inMenu ? 'back' : 'pause';
      case 'KeyC': return 'camera';
      case 'KeyM': return 'mute';
      default: return null;
    }
  }

  // ------------------------------------------------------------------------------------------ pads

  private readPads(): void {
    for (const p of this.pads.values()) p.seen = false;
    for (const pad of this.target.navigator.getGamepads()) {
      if (!pad?.connected) continue;
      let p = this.pads.get(pad.index);
      if (!p) this.pads.set(pad.index, p = { index: pad.index, down: [], stick: null, seen: true, shapes: PLAYSTATION.test(pad.id) });
      p.seen = true;
      this.readPad(p, pad);
    }
    for (const p of this.pads.values()) {
      if (p.seen) continue;
      for (let i = this.held.length - 1; i >= 0; i--) if (this.held[i]!.device === p.index) this.held.splice(i, 1);
      this.pads.delete(p.index);
      if (this.seats.some((s) => s.last === p.index)) this.onLost?.();
    }
  }

  private readPad(p: PadState, pad: Gamepad): void {
    for (let dir = 0; dir < 4; dir++) {
      const edge = this.edge(p, pad, DPAD[dir]!);
      if (edge > 0) this.press(`pad${p.index}:${dir}`, p.index, dir as Dir);
      else if (edge < 0) this.release(`pad${p.index}:${dir}`);
    }
    const stick = stickDir(pad.axes[0] ?? 0, pad.axes[1] ?? 0, p.stick);
    if (stick !== p.stick) {
      p.stick = stick;
      if (stick === null) this.release(`pad${p.index}:stick`);
      else this.press(`pad${p.index}:stick`, p.index, stick);
    }
    if (this.edge(p, pad, BTN.a) > 0) { this.fire(p.index); this.act('ok', p.index); }
    if (this.edge(p, pad, BTN.x) > 0) this.fire(p.index);
    if (this.edge(p, pad, BTN.b) > 0) this.act('back', p.index);
    if (this.edge(p, pad, BTN.y) > 0) this.act('camera', p.index);
    if (this.edge(p, pad, BTN.start) > 0) this.act('pause', p.index);
  }

  /** 1 when the button went down since the last poll, -1 when it came up. */
  private edge(p: PadState, pad: Gamepad, button: number): number {
    const down = pad.buttons[button]?.pressed ?? false;
    const was = p.down[button] ?? false;
    p.down[button] = down;
    return down === was ? 0 : down ? 1 : -1;
  }
}
