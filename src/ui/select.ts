// SPDX-License-Identifier: AGPL-3.0-or-later
/** Choosing a chibi, alone or for two at the same time. */
import { ROSTER, TREAT_NAMES } from '../core/roster';
import { CHAR_IDS, type CharId } from '../core/types';
import { icon, treat } from './art';
import { drawing, h } from './dom';
import type { Device } from './input';
import { hints, key, lettering, padKey, relabel, type Page, type Shell } from './shell';

/** Who points at whom. Two players never stand on the same chibi. */
export class Picks {
  readonly at: [number, number];
  readonly ready: [boolean, boolean] = [false, false];
  joined = false;

  constructor(private readonly count: number, first: number, second: number) {
    this.at = [first, second === first ? (first + 1) % count : second];
  }

  move(player: number, step: number): boolean {
    if (this.ready[player] || (player === 1 && !this.joined)) return false;
    let to = this.at[player]!;
    do to = (to + step + this.count) % this.count; while (this.taken(player, to));
    this.at[player] = to;
    return true;
  }

  /** Points at one directly, as with the mouse. */
  point(player: number, to: number): boolean {
    if (this.ready[player] || this.at[player] === to || this.taken(player, to)) return false;
    this.at[player] = to;
    return true;
  }

  join(): void {
    this.joined = true;
    this.ready[1] = false;
    if (this.at[1] === this.at[0]) this.at[1] = (this.at[0] + 1) % this.count;
  }

  /** Takes back the last step of `player`, then of the other. False: nothing left, leave the page. */
  undo(player: number): boolean {
    if (this.ready[player]) this.ready[player] = false;
    else if (this.ready[1 - player]) this.ready[1 - player] = false;
    else if (this.joined) { this.joined = false; this.ready[1] = false; }
    else return false;
    return true;
  }

  get done(): boolean {
    return this.ready[0] && (!this.joined || this.ready[1]);
  }

  private taken(player: number, i: number): boolean {
    return (player === 1 || this.joined) && this.at[1 - player] === i;
  }
}

class Card {
  readonly el: HTMLElement;
  private readonly name = lettering('', 'h2', 'char-name');
  private readonly title = h('p.char-title');
  private readonly bio = h('p.char-bio');
  private readonly move = h('b');
  private readonly moveText = h('p');
  private readonly sweet = h('span.char-sweet');
  private readonly hugs = h('p.char-hugs');
  private readonly keys = h('p.char-keys');

  constructor(private readonly ui: Shell, player: number) {
    this.el = h('article', { class: `panel char-card p${player + 1}` }, h('i.ice', { 'aria-hidden': 'true' }),
      h('span.tag', null, `Player ${player + 1}`),
      this.name, this.title, this.bio,
      h('div.char-move', null, drawing(icon('flash')), h('div', null, h('small', null, 'Special move'), this.move, this.moveText)),
      h('div.char-likes', null, this.sweet, this.hugs), this.keys,
      h('span.stamp', null, 'Ready!'));
  }

  show(id: CharId): void {
    const c = ROSTER[id];
    this.el.style.setProperty('--frost', c.accent);
    relabel(this.name, c.name);
    this.title.textContent = c.title;
    this.bio.textContent = c.bio;
    this.move.textContent = c.ability.name;
    this.moveText.textContent = c.ability.text;
    this.sweet.replaceChildren(drawing(treat(c.favourite)), h('span', null, h('small', null, 'Favourite treat, counts double'), TREAT_NAMES[c.favourite]));
    const n = this.ui.save.hugs[id] ?? 0;
    this.hugs.replaceChildren(...(n > 0 ? [drawing(icon('hug')), h('span', null, h('small', null, 'Hugs'), String(n))] : []));
  }

  /** For two players: whose keys are whose. */
  controls(d: Device | null): void {
    const [look, choose] = typeof d === 'number' ? [padKey('Stick'), padKey('A')] : d === 'arrows' ? [key('Left Right'), key('Enter')] : [key('A D'), key('Space')];
    this.keys.replaceChildren(look, h('span', null, 'Look'), choose, h('span', null, 'Choose'));
  }

  bounce(): void {
    this.el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], { duration: 200, easing: 'ease-out' });
  }
}

export function charsPage(ui: Shell, done: (chars: CharId[]) => void): Page {
  const { host, input, save } = ui;
  const place = (id: CharId | undefined, or: number): number => (id ? CHAR_IDS.indexOf(id) : or);
  const picks = new Picks(CHAR_IDS.length, place(save.lastChars[0], 0), place(save.lastChars[1], 1));
  let leaving = false;

  const cards = [new Card(ui, 0), new Card(ui, 1)] as const;
  const joinKey = h('span.join-key');
  const joinFace = h('img.face', { alt: '', draggable: 'false' });
  const join = h('aside.join', null, h('div.join-two', null, joinFace, h('i', null, '?')), h('p', null, h('b', null, 'Player 2: '), 'press ', joinKey, ' to join'));
  const frames = CHAR_IDS.map((id, i) => {
    const el = h('button.pick', { type: 'button', tabindex: '-1', 'aria-label': ROSTER[id].name, style: `--c:${ROSTER[id].accent};--c2:${ROSTER[id].accent2};--arc:${Math.abs(i - 3.5)}` },
      h('span.pick-ring', null, h('img.face', { src: host.portrait(id, 'idle'), alt: '', draggable: 'false' })),
      h('span.pick-name', null, ROSTER[id].name.replace('Pac-', '')),
      h('span.flag.f1', null, 'P1'), h('span.flag.f2', null, 'P2'));
    el.addEventListener('pointermove', () => { if (!leaving && picks.point(0, i)) { ui.sfx('uiMove'); show(0); } });
    el.addEventListener('click', () => {
      // the mouse is player 1's; what player 2 has is not hers to take
      if (leaving || (picks.joined && picks.at[1] === i)) return;
      if (picks.ready[0]) picks.undo(0);
      picks.point(0, i);
      if (picks.at[0] === i) { show(0); choose(0); }
    });
    return el;
  });
  const bubble = h('div.pick-line');
  const el = h('section.screen.chars', null,
    h('header.head', null, lettering('Pick your chibi', 'h1')),
    cards[0].el, h('div.p2-side', null, join, cards[1].el), bubble,
    h('div.strip', null, ...frames),
    hints([
      { keys: 'Left Right', pad: 'Stick', text: 'Look around' },
      { keys: 'Enter', pad: 'A', text: 'Choose' },
      { keys: 'Esc', pad: 'B', text: 'Back', act: () => nav('back', 0) },
    ]));

  const shown: (CharId | null)[] = [null, null];
  let stageTimer = 0;
  /** The 3D chibis follow a moment later, so that running through the row does not build all of them. */
  const stage = (): void => {
    const want: (CharId | null)[] = [CHAR_IDS[picks.at[0]]!, picks.joined ? CHAR_IDS[picks.at[1]]! : null];
    if (want[0] === shown[0] && want[1] === shown[1]) return;
    [shown[0], shown[1]] = want as [CharId, CharId | null];
    host.showcase(want);
  };
  const marks = (): void => {
    frames.forEach((f, i) => {
      const a = picks.at[0] === i;
      const b = picks.joined && picks.at[1] === i;
      f.classList.toggle('by1', a);
      f.classList.toggle('by2', b);
      f.classList.toggle('set', (a && picks.ready[0]) || (b && picks.ready[1]));
    });
    el.classList.toggle('two', picks.joined);
    cards.forEach((c, p) => c.el.classList.toggle('set', picks.ready[p]!));
  };
  const show = (player: number): void => {
    const id = CHAR_IDS[picks.at[player]!]!;
    cards[player]!.show(id);
    if (player === 0) joinFace.src = host.portrait(id, 'happy');
    cards[player]!.bounce();
    marks();
    clearTimeout(stageTimer);
    stageTimer = window.setTimeout(stage, 90);
  };

  const choose = (player: number): void => {
    if (picks.ready[player]) return;
    picks.ready[player] = true;
    marks();
    const id = CHAR_IDS[picks.at[player]!]!;
    const lines = ROSTER[id].lines.pick;
    frames[picks.at[player]!]!.querySelector('img')!.src = host.portrait(id, 'happy');
    bubble.textContent = lines[Math.floor(Math.random() * lines.length)]!;
    bubble.style.setProperty('--c', ROSTER[id].accent);
    bubble.classList.add('talk');
    ui.sfx('uiSelect');
    if (!picks.done) return;
    leaving = true;
    const chars = CHAR_IDS.filter((_, i) => i === picks.at[0]).concat(picks.joined ? [CHAR_IDS[picks.at[1]]!] : []);
    ui.later(900, () => done(chars));
  };

  const nav = (a: string, player: number): boolean => {
    if (leaving) return true;
    const p = player === 1 ? 1 : 0;
    if (a === 'back') {
      const was = picks.joined;
      if (!picks.undo(p)) { ui.back(); return true; }
      if (was && !picks.joined) input?.unjoin();
      bubble.classList.remove('talk');
      ui.sfx('uiBack');
      marks();
      stage();
      hint();
    } else if (p === 1 && !picks.joined) {
      if (a !== 'ok') return true;
      picks.join();
      cards.forEach((c, n) => c.controls(input?.device(n) ?? null));
      ui.sfx('uiToggle');
      show(1);
    } else if (a === 'ok') {
      choose(p);
    } else if ((a === 'left' || a === 'right') && picks.move(p, a === 'left' ? -1 : 1)) {
      ui.sfx('uiMove');
      show(p);
      hint();
    }
    return true;
  };

  let hinted = '';
  const hint = (): void => {
    const { key: name, pad } = input?.joinHint() ?? { key: 'Right Shift', pad: false };
    const now = name + pad;
    if (now === hinted) return;
    hinted = now;
    joinKey.replaceChildren(key(name), ...(pad ? [' or ', padKey('A')] : []));
  };
  input?.openLobby();
  hint();
  // a pad can be plugged in while the page is open
  const watch = window.setInterval(hint, 500);

  show(0);
  stage();
  return {
    name: 'chars', el, nav,
    leave: () => {
      clearInterval(watch);
      clearTimeout(stageTimer);
      input?.closeLobby();
    },
  };
}
