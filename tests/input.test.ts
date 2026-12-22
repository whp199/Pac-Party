// SPDX-License-Identifier: AGPL-3.0-or-later
import { beforeEach, describe, expect, it } from 'vitest';
import { Input, stickDir, type NavAction } from '../src/ui/input';

interface FakePad { id: string; index: number; connected: boolean; axes: number[]; buttons: { pressed: boolean }[]; rumbles: number }

const [UP, RIGHT, DOWN, LEFT] = [0, 1, 2, 3] as const;
const [A, B, X, Y, START, PAD_UP, PAD_RIGHT] = [0, 1, 2, 3, 9, 12, 15];

class FakeWindow extends EventTarget {
  pads: (FakePad | null)[] = [];
  readonly navigator = { getGamepads: () => this.pads };

  key(type: 'keydown' | 'keyup', code: string, more: Partial<KeyboardEvent> = {}): boolean {
    return this.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false, altKey: false, ctrlKey: false, metaKey: false, ...more }));
  }
  down(...codes: string[]): void { for (const c of codes) this.key('keydown', c); }
  up(...codes: string[]): void { for (const c of codes) this.key('keyup', c); }
  click(): void { this.dispatchEvent(new Event('pointerdown')); }
  tap(code: string): void { this.down(code); this.up(code); }
  pad(index: number): FakePad {
    const pad: FakePad = { id: 'Xbox pad', index, connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })), rumbles: 0 };
    Object.assign(pad, { vibrationActuator: { playEffect: async () => { pad.rumbles++; } } });
    return this.pads[index] = pad;
  }
}

let win: FakeWindow;
let input: Input;
let clock: number;
let nav: [NavAction, number][];

beforeEach(() => {
  win = new FakeWindow();
  clock = 0;
  input = new Input(win as unknown as Window, () => clock);
  nav = [];
  input.onNav = (a, p) => nav.push([a, p]);
});

const read = (i = 0) => ({ ...input.player(i) });
const press = (pad: FakePad, button: number): void => {
  pad.buttons[button]!.pressed = true;
  input.poll();
  pad.buttons[button]!.pressed = false;
  input.poll();
};

describe('steering with keys', () => {
  it('lets the newest key win and falls back to the older one', () => {
    win.down('KeyD');
    expect(read().dir).toBe(RIGHT);
    win.down('ArrowUp');
    expect(read().dir).toBe(UP);
    win.up('ArrowUp');
    expect(read().dir).toBe(RIGHT);
    win.up('KeyD');
    expect(read().dir).toBeNull();
  });

  it('never loses a short tap', () => {
    win.tap('KeyA');
    input.poll();
    input.poll();
    expect(read().dir).toBe(LEFT);
    expect(read().dir).toBeNull();
    win.down('KeyD');
    read();
    win.tap('KeyW');
    expect(read().dir).toBe(UP);
    expect(read().dir).toBe(RIGHT);
  });

  it('marks a direction that is only still down', () => {
    win.down('KeyD');
    expect(read()).toMatchObject({ dir: RIGHT, held: false });
    expect(read()).toMatchObject({ dir: RIGHT, held: true });
    win.tap('KeyW');
    expect(read()).toMatchObject({ dir: UP, held: false });
    expect(read()).toMatchObject({ dir: RIGHT, held: true });
    win.up('KeyD');
    expect(read()).toMatchObject({ dir: null, held: false });
  });

  it('lets go of everything when the window loses focus', () => {
    win.down('KeyS', 'Space');
    win.dispatchEvent(new Event('blur'));
    expect(read()).toEqual({ dir: null, ability: false, held: false });
  });

  it('reports an ability press once', () => {
    win.down('Space');
    expect(read().ability).toBe(true);
    expect(read().ability).toBe(false);
    win.key('keydown', 'Space', { repeat: true });
    expect(read().ability).toBe(false);
    win.up('Space');
    win.down('ControlRight');
    expect(read().ability).toBe(true);
  });

  it('splits the keyboard between two players', () => {
    input.setPlayers(2);
    win.down('KeyW', 'ArrowLeft', 'Enter');
    expect(read(0)).toEqual({ dir: UP, ability: false, held: false });
    expect(read(1)).toEqual({ dir: LEFT, ability: true, held: false });
    win.down('ShiftLeft');
    expect(read(0).ability).toBe(true);
  });

  it('keeps the letters working while player 2 holds right Ctrl', () => {
    input.setPlayers(2);
    win.key('keydown', 'ControlRight', { ctrlKey: true });
    win.key('keydown', 'KeyW', { ctrlKey: true });
    expect(read(0).dir).toBe(UP);
    win.up('ControlRight', 'KeyW');
    expect(win.key('keydown', 'KeyA', { ctrlKey: true })).toBe(true);
    expect(read(0).dir).toBeNull();
  });

  it('stops the page from scrolling but leaves other keys alone', () => {
    expect(win.key('keydown', 'ArrowDown')).toBe(false);
    expect(win.key('keydown', 'Tab')).toBe(true);
  });

  it('notices activity between polls', () => {
    input.poll();
    expect(input.anyActivity()).toBe(false);
    win.tap('KeyK');
    win.tap('KeyD');
    input.poll();
    expect(input.anyActivity()).toBe(true);
    input.poll();
    expect(input.anyActivity()).toBe(false);
    win.down('KeyD');
    input.poll();
    input.poll();
    expect(input.anyActivity()).toBe(true);
  });
});

describe('menu actions', () => {
  it('names the keys', () => {
    win.tap('ArrowUp'); win.tap('KeyS'); win.tap('Enter'); win.tap('Backspace'); win.tap('KeyP');
    win.tap('KeyC'); win.tap('KeyM'); win.tap('F11'); win.key('keydown', 'Enter', { altKey: true });
    expect(nav.map((n) => n[0])).toEqual(['up', 'down', 'ok', 'back', 'pause', 'camera', 'mute', 'fullscreen', 'fullscreen']);
  });

  it('uses Escape to pause in the game and to go back in menus', () => {
    win.tap('Escape');
    input.menu = true;
    win.tap('Escape');
    expect(nav.map((n) => n[0])).toEqual(['pause', 'back']);
  });

  it('does not fire the ability with the key that closed a menu', () => {
    input.menu = true;
    input.onNav = () => { input.menu = false; };
    win.down('Space');
    expect(read().ability).toBe(false);
  });

  it('lets P pause and resume, and otherwise only go back', () => {
    win.tap('KeyP');
    input.menu = true;
    win.tap('KeyP');
    expect(nav.map((n) => n[0])).toEqual(['pause', 'back']);
  });

  it('does not run through a menu with a key that was held for steering', () => {
    win.down('ArrowDown');
    for (clock = 0; clock < 1000; clock += 16) input.poll();
    input.menu = true;
    nav = [];
    for (; clock < 2000; clock += 16) input.poll();
    expect(nav).toEqual([]);
    input.menu = false;
    expect(read().dir).toBe(DOWN);
  });

  it('repeats a held direction after a while', () => {
    win.down('ArrowDown');
    for (clock = 0; clock < 700; clock += 16) input.poll();
    expect(nav.length).toBe(1 + 3);
    win.up('ArrowDown');
    for (; clock < 1400; clock += 16) input.poll();
    expect(nav.length).toBe(4);
  });
});

describe('gamepads', () => {
  it('reads the stick in four ways with hysteresis', () => {
    expect(stickDir(0.4, 0, null)).toBeNull();
    expect(stickDir(0.6, 0, null)).toBe(RIGHT);
    expect(stickDir(0.4, 0, RIGHT)).toBe(RIGHT);
    expect(stickDir(0.2, 0, RIGHT)).toBeNull();
    expect(stickDir(0.6, 0.7, RIGHT)).toBe(RIGHT);
    expect(stickDir(0.5, 0.8, RIGHT)).toBe(DOWN);
    expect(stickDir(-0.7, 0.6, DOWN)).toBe(DOWN);
    expect(stickDir(0.1, -0.9, null)).toBe(UP);
  });

  it('steers, acts and pauses', () => {
    const pad = win.pad(0);
    pad.buttons[PAD_RIGHT]!.pressed = true;
    input.poll();
    expect(read().dir).toBe(RIGHT);
    pad.axes[1] = -1;
    input.poll();
    expect(read().dir).toBe(UP);
    pad.axes[1] = 0;
    input.poll();
    expect(read().dir).toBe(RIGHT);
    press(pad, X);
    expect(read().ability).toBe(true);
    nav = [];
    for (const b of [A, B, Y, START]) press(pad, b);
    expect(nav.map((n) => n[0])).toEqual(['ok', 'back', 'camera', 'pause']);
  });

  it('forgets a pad that was pulled out', () => {
    win.pad(0).buttons[PAD_UP]!.pressed = true;
    input.poll();
    read();
    win.pads[0] = null;
    input.poll();
    expect(read().dir).toBeNull();
  });

  it('knows the shapes on a PlayStation pad', () => {
    expect(input.padStyle()).toBe('letters');
    win.pad(0).id = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
    input.poll();
    expect(input.padStyle()).toBe('shapes');
    press(win.pad(1), A);
    expect(input.padStyle()).toBe('letters');
  });

  it('gives one pad to player 2 and two pads to both', () => {
    const one = win.pad(0);
    input.setPlayers(2);
    one.axes[0] = 1;
    input.poll();
    expect([read(0).dir, read(1).dir]).toEqual([null, RIGHT]);
    const two = win.pad(1);
    two.axes[0] = -1;
    input.poll();
    expect([read(0).dir, read(1).dir]).toEqual([RIGHT, LEFT]);
    input.rumble(1, 0.5, 100);
    expect([one.rumbles, two.rumbles]).toEqual([0, 1]);
  });
});

describe('lobby', () => {
  const open = (key: string): void => {
    input.menu = true;
    win.tap(key);
    input.openLobby();
    nav = [];
  };

  it('joins with right Shift while player 1 is on WASD', () => {
    open('Space');
    expect(input.joinHint()).toEqual({ key: 'Right Shift', pad: false });
    win.tap('KeyD'); win.tap('Space'); win.tap('Enter'); win.tap('ShiftRight'); win.tap('ArrowUp'); win.tap('KeyA'); win.tap('Enter');
    expect(nav).toEqual([['right', 0], ['ok', 0], ['ok', 0], ['ok', 1], ['up', 1], ['left', 0], ['ok', 1]]);
  });

  it('lets a lonely player come from the mouse to any key', () => {
    for (const first of ['Enter', 'Space', 'ArrowLeft', 'KeyA']) {
      input.menu = true;
      win.tap('KeyD');
      win.click();
      input.openLobby();
      nav = [];
      win.tap(first); win.tap('Enter'); win.tap('Space');
      expect(nav.map(([, player]) => player)).toEqual([0, 0, 0]);
      expect(input.device(1)).toBe(null);
    }
  });

  it('gives the first pad to player 1 after the mouse, the second one joins', () => {
    const [one, two] = [win.pad(0), win.pad(1)];
    input.menu = true;
    win.click();
    input.openLobby();
    nav = [];
    press(one, A);
    expect(input.joinHint().pad).toBe(true);
    press(two, A);
    expect(nav).toEqual([['ok', 0], ['ok', 1]]);
  });

  it('listens to the keyboard although player 1 opened the page with a pad', () => {
    const one = win.pad(0);
    input.menu = true;
    press(one, A);
    input.openLobby();
    nav = [];
    win.tap('ArrowUp'); win.tap('Enter');
    expect(nav).toEqual([['up', 0], ['ok', 0]]);
    win.tap('ShiftRight');
    expect(nav.at(-1)).toEqual(['ok', 1]);
  });

  it('does not mistake a lonely player on the arrows for two', () => {
    open('Enter');
    win.tap('ArrowLeft'); win.tap('Enter'); win.tap('Space');
    expect(nav).toEqual([['left', 0], ['ok', 0], ['ok', 0]]);
    expect(input.joinHint().key).toBe('Left Shift');
    nav = [];
    win.tap('ShiftLeft'); win.tap('KeyD'); win.tap('Space');
    expect(nav).toEqual([['ok', 1], ['right', 1], ['ok', 1]]);
    input.closeLobby();
    input.setPlayers(2);
    win.down('KeyW', 'ArrowDown');
    expect([read(0).dir, read(1).dir]).toEqual([DOWN, UP]);
    expect([input.device(0), input.device(1)]).toEqual(['arrows', 'wasd']);
  });

  it('gives a pad to whoever pressed on it', () => {
    const [one, two] = [win.pad(0), win.pad(1)];
    input.menu = true;
    press(two, A);
    input.openLobby();
    nav = [];
    expect(input.joinHint().pad).toBe(true);
    press(one, PAD_UP);
    expect(nav).toEqual([]);
    press(one, A);
    press(one, PAD_UP);
    press(two, PAD_UP);
    expect(nav).toEqual([['ok', 1], ['up', 1], ['up', 0]]);
    input.setPlayers(2);
    one.axes[0] = 1;
    input.poll();
    expect([read(0).dir, read(1).dir]).toEqual([null, RIGHT]);
  });

  it('gives all keys to the one at the keyboard when the other has a pad', () => {
    const one = win.pad(0);
    input.poll();
    open('Space');
    press(one, A);
    nav = [];
    win.tap('ArrowRight'); win.tap('Enter');
    press(one, PAD_RIGHT);
    expect(nav).toEqual([['right', 0], ['ok', 0], ['right', 1]]);
    input.setPlayers(2);
    win.down('ArrowUp', 'Enter');
    expect([read(0), read(1)]).toMatchObject([{ dir: UP, ability: true }, { dir: null, ability: false }]);
    // the battery is empty: she gets the arrows until the pad is back
    win.pads[0] = null;
    input.poll();
    expect([read(0).dir, read(1).dir]).toEqual([null, UP]);
  });

  it('gives everybody a half of the keyboard when a pad is gone, whoever had it', () => {
    const one = win.pad(0);
    input.poll();
    open('Enter');                          // player 1 is on the arrows
    press(one, A);
    input.setPlayers(2);
    win.pads[0] = null;
    input.poll();
    win.down('ArrowUp', 'KeyD');
    expect([read(0).dir, read(1).dir]).toEqual([UP, RIGHT]);
    win.up('ArrowUp', 'KeyD');
    const two = win.pad(0);                 // now player 1 has the pad, player 2 is on WASD
    input.setPlayers(1);
    input.menu = true;
    press(two, A);
    input.openLobby();
    win.tap('ShiftLeft');
    input.setPlayers(2);
    win.pads[0] = null;
    input.poll();
    win.down('ArrowUp', 'KeyD');
    expect([read(0).dir, read(1).dir]).toEqual([UP, RIGHT]);
  });

  it('gives all keys to player 2 when player 1 has the pad', () => {
    const one = win.pad(0);
    input.menu = true;
    press(one, A);
    input.openLobby();
    nav = [];
    win.tap('ShiftRight'); win.tap('KeyD'); win.tap('Space');
    press(one, PAD_RIGHT);
    expect(nav).toEqual([['ok', 1], ['right', 1], ['ok', 1], ['right', 0]]);
  });

  it('joins with Start on another pad', () => {
    const [one, two] = [win.pad(0), win.pad(1)];
    input.menu = true;
    press(one, START);
    expect(input.device(0)).toBe(0);
    input.openLobby();
    nav = [];
    press(two, START);
    expect(nav).toEqual([['pause', 1]]);
    expect(input.device(1)).toBe(1);
  });

  it('keeps player 1 when two come back from a later page', () => {
    const one = win.pad(0);
    input.poll();
    open('Space');
    press(one, A);
    input.closeLobby();
    press(one, PAD_RIGHT);                 // player 2 looked around on the map
    input.openLobby();
    expect(input.joinHint()).toEqual({ key: 'Right Shift', pad: true });
    nav = [];
    press(one, A);
    expect(nav).toEqual([['ok', 1]]);
    // a new game from the title is chosen by whoever opens it
    input.setPlayers(1);
    press(one, A);
    input.openLobby();
    nav = [];
    press(one, A);
    expect(nav).toEqual([['ok', 0]]);
  });

  it('tells when the pad of a player is gone', () => {
    let lost = 0;
    input.onLost = () => { lost++; };
    const [one] = [win.pad(0), win.pad(1)];
    press(one, PAD_UP);
    win.pads[1] = null;
    input.poll();
    expect(lost).toBe(0);
    win.pads[0] = null;
    input.poll();
    input.poll();
    expect(lost).toBe(1);
  });

  it('does not miss the pad of an earlier game for two', () => {
    let lost = 0;
    input.onLost = () => { lost++; };
    const one = win.pad(0);
    input.poll();
    open('Space');
    press(one, A);
    input.setPlayers(2);
    input.setPlayers(1);
    win.tap('KeyD');
    win.pads[0] = null;
    input.poll();
    expect(lost).toBe(0);
  });

  it('lets player 2 leave again', () => {
    open('Space');
    win.tap('ShiftRight');
    input.unjoin();
    nav = [];
    win.tap('ArrowUp');
    expect(nav).toEqual([['up', 0]]);
    input.closeLobby();
    input.setPlayers(1);
    win.down('ArrowUp');
    expect(read(0).dir).toBe(UP);
  });
});
