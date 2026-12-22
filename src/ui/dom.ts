// SPDX-License-Identifier: AGPL-3.0-or-later
/** The few helpers that building a page needs. */

export type Child = Node | string | null | undefined | false;

/** Creates an element: h('div.card.big', { title: 'x' }, child, 'text'). Attributes that are null are left out. */
export function h<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}`, attrs?: Record<string, string | null> | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag as K);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs ?? {})) if (v !== null) el.setAttribute(k, v);
  for (const c of children) if (c) el.append(c);
  return el;
}

/** Turns one of our own drawings (never foreign text) into an element. */
export function drawing(svg: string, className = ''): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = svg;
  const el = t.content.firstElementChild as SVGSVGElement;
  if (className) el.classList.add(...className.split(' '));
  return el;
}

export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 12345 as "12 345" with a thin space, the same in every language. */
export const digits = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u2009');

/** Seconds as m:ss. */
export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
