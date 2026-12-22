// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a page needs from the menu system, and the parts all pages are built from. */
import type { CharId, SfxName, SfxOptions } from '../core/types';
import { DRIP_TILE, arrow, icon, padShape, type IconName } from './art';
import { h, drawing, type Child } from './dom';
import type { Input, NavAction } from './input';
import type { SaveData } from './save';
import type { ScreenName, UiHost } from './ui';

export interface Shell {
  readonly host: UiHost;
  readonly save: SaveData;
  readonly input: Input | null;
  sfx(name: SfxName, o?: SfxOptions): void;
  /** Runs `fn` unless the page is gone by then. */
  later(ms: number, fn: () => void): void;
  /** Moves the focus, without a sound. */
  focus(el: HTMLElement): void;
  back(): void;
  /** The menu that opens next is the map of the tour, for the same players. */
  toMap(chars: CharId[]): void;
}

export interface Page {
  name: ScreenName;
  el: HTMLElement;
  /** Focus when the page opens; otherwise the first item. */
  first?: HTMLElement;
  /** Takes an action before the usual focus handling does. True when it was used. */
  nav?(a: NavAction, player: number): boolean;
  back?(): void;
  /** The focus moved. */
  onFocus?(el: HTMLElement): void;
  /** Settings changed outside the page. */
  refresh?(): void;
  leave?(): void;
}

/** Items that react to left and right, like sliders. */
export const adjusters = new WeakMap<HTMLElement, (d: -1 | 1) => void>();

export interface ButtonOptions {
  icon?: IconName;
  /** Small second line. */
  note?: string;
  className?: string;
  /** Name under which the focus is remembered. */
  key?: string;
}

export function button(label: string, o: ButtonOptions, act: () => void): HTMLButtonElement {
  const el = h('button', { type: 'button', class: `btn ${o.className ?? ''}`.trim(), 'data-item': o.key ?? label },
    o.icon ? drawing(icon(o.icon)) : null,
    h('span.btn-text', null, h('span.btn-label', null, label), o.note ? h('span.btn-note', null, o.note) : null));
  el.addEventListener('click', act);
  return el;
}

/**
 * Big lettering with an ink outline and a white sticker edge. The letters are drawn as SVG on top of the
 * real, invisible text, because only SVG strokes have round corners; the real text gives the size.
 */
export function lettering(text: string, tag: 'h1' | 'h2' | 'div' = 'h2', className = ''): HTMLElement {
  const layer = (name: string): string => `<text class="${name}" y=".944em"></text>`;
  const el = h(tag, { class: `lettering ${className}`.trim() }, drawing(`<svg aria-hidden="true">${['shade', 'edge', 'ink', 'fill'].map(layer).join('')}</svg>`), h('span'));
  relabel(el, text);
  return el;
}

export function relabel(el: HTMLElement, text: string): void {
  for (const t of el.querySelectorAll('text, span')) t.textContent = text;
}

/** Paper with icing along the top. */
export function panel(className: string, ...children: Child[]): HTMLElement {
  return h('div', { class: `panel ${className}`.trim() }, h('i.ice', { 'aria-hidden': 'true' }), ...children);
}

/** One key cap. The names of the arrow keys are drawn. */
export function cap(name: string): HTMLElement {
  const turn = ['Up', 'Right', 'Down', 'Left'].indexOf(name);
  return turn < 0 ? h('kbd', null, name) : h('kbd', { 'aria-label': name }, drawing(arrow(turn * 90)));
}

/** A key cap and, shown instead when the player holds a pad, the pad's button. */
export function key(keys: string, pad: PadButton | null = null): HTMLElement {
  return h('span.keys', null,
    h('span', pad ? { class: 'on-keys' } : null, ...(keys.endsWith(' Shift') ? [cap(keys)] : keys.split(' ').map(cap))),
    pad ? h('span.on-pad', null, padKey(pad)) : null);
}

export type PadButton = 'A' | 'B' | 'X' | 'Y' | 'Start' | 'Stick';
/** A pad button. Which mark shows, letter or shape, is decided by the style sheet. */
export function padKey(name: PadButton): HTMLElement {
  const other = name === 'Start' ? h('span.shape', null, 'Options') : name === 'Stick' ? null : drawing(padShape(name));
  return h('kbd', { class: `pad-${name}` }, h('span', other ? { class: 'letter' } : null, name), other);
}

export interface Hint { keys: string; pad: PadButton; text: string; act?: () => void }

/** The line at the bottom that says what the buttons do. Hints with an action can be clicked. */
export function hints(list: readonly Hint[]): HTMLElement {
  return h('footer.hints', null, ...list.map((i) => {
    const el = h(i.act ? 'button' : 'span', i.act ? { type: 'button', class: 'hint', tabindex: '-1' } : { class: 'hint' }, key(i.keys, i.pad), h('span', null, i.text));
    if (i.act) el.addEventListener('click', i.act);
    return el;
  }));
}

export const chooseBack = (ui: Shell, choose = 'Choose'): HTMLElement => hints([
  { keys: 'Enter', pad: 'A', text: choose },
  { keys: 'Esc', pad: 'B', text: 'Back', act: () => ui.back() },
]);

export function stars(won: readonly boolean[]): HTMLElement {
  const n = won.filter(Boolean).length;
  return h('span.stars', { role: 'img', 'aria-label': `${n} of ${won.length} stars` }, ...won.map((w) => drawing(icon(w ? 'star' : 'starEmpty'))));
}

export function setDrip(root: HTMLElement): void {
  root.style.setProperty('--drip', DRIP_TILE);
}
