// SPDX-License-Identifier: AGPL-3.0-or-later
/** The tour: three worlds, each with four stages along a trail of pearls. */
import { THEMES } from '../core/themes';
import { THEME_IDS, type CharId } from '../core/types';
import { TOUR } from '../sim/stages';
import { icon, world } from './art';
import { digits, drawing, h } from './dom';
import { stageOpen } from './save';
import { chooseBack, lettering, stars, type Page, type Shell } from './shell';

/** Places of the stage nodes in a world card, in percent. */
const SPOTS: readonly (readonly [number, number])[] = [[13, 66], [38, 32], [63, 66], [87, 32]];
const TRAIL = 'M28.600 59.400C52 59.400 58 28.800 83.600 28.800S113 59.400 138.600 59.400 166 28.800 191.400 28.800';

export function tourPage(ui: Shell, chars: readonly CharId[], start: (stage: number) => void): Page {
  const { save, host } = ui;
  const ids = TOUR.map((s) => s.id);
  const won = (n: number): readonly boolean[] => save.stars[ids[n]!] ?? [false, false, false];
  const total = ids.reduce((sum, _, n) => sum + won(n).filter(Boolean).length, 0);

  const name = h('b');
  const place = h('span.info-place');
  const text = h('p');
  const score = h('span.info-best');
  const wins = h('div.info-stars');
  const info = h('div.info', null, h('div.info-name', null, place, name), text, wins, score);
  const riders = h('span.riders', null, ...chars.map((c) => h('img.face', { src: host.portrait(c, 'happy'), alt: '', draggable: 'false' })));

  const nodes = TOUR.map((s, n) => {
    const open = stageOpen(save, ids, n);
    const [x, y] = SPOTS[s.index]!;
    const el = h('button', {
      type: 'button', 'data-item': s.id, class: `node${open ? '' : ' locked'}${won(n)[0] ? ' won' : ''}`,
      style: `left:${x}%;top:${y}%`, 'aria-label': open ? s.name : `${s.name}, locked`,
    }, h('span.node-dot', null, open ? h('b', null, String(s.index + 1)) : drawing(icon('lock'))), open ? stars(won(n)) : null);
    el.addEventListener('click', () => {
      if (open) { start(n); return; }
      ui.sfx('uiBack');
      el.firstElementChild!.animate([0, -7, 6, -4, 0].map((d) => ({ transform: `translateX(${d}%) rotate(${d}deg)` })), { duration: 260 });
    });
    return el;
  });

  const cards = THEME_IDS.map((id, w) => {
    const mine = nodes.filter((_, n) => TOUR[n]!.world === w);
    const first = TOUR.findIndex((s) => s.world === w);
    const shut = !stageOpen(save, ids, first);
    return h('article', { class: `world-card${shut ? ' shut' : ''}`, 'data-theme': id },
      h('span.card-pic', null, drawing(world(id))),
      h('span.card-name', null, THEMES[id].name),
      h('span.card-line', null, THEMES[id].tagline),
      h('div.trail', null, drawing(`<svg viewBox="0 0 220 90" aria-hidden="true"><path d="${TRAIL}" class="trail-edge"/><path d="${TRAIL}" class="trail-dots"/></svg>`), ...mine));
  });

  const el = h('section.screen.stages', null,
    h('header.head', null, lettering('Party Tour', 'h1'), h('span.count', null, drawing(icon('star')), `${total} of ${TOUR.length * 3}`)),
    h('div.world-row', null, ...cards),
    info,
    chooseBack(ui, 'Start'));

  const wish = (on: boolean, what: string): HTMLElement => h('span', { class: on ? 'wish got' : 'wish' }, drawing(icon(on ? 'star' : 'starEmpty')), what);
  const onFocus = (item: HTMLElement): void => {
    const n = nodes.indexOf(item as HTMLButtonElement);
    const s = TOUR[n];
    if (!s) return;
    const open = stageOpen(save, ids, n);
    info.dataset.theme = s.theme;
    place.textContent = `${s.world + 1}-${s.index + 1}`;
    name.textContent = s.name;
    text.textContent = open ? '' : 'Clear the stage before it first.';
    wins.replaceChildren(...(open ? [wish(won(n)[0]!, 'Cleared'), wish(won(n)[1]!, 'All friends in line'), wish(won(n)[2]!, 'No heart lost')] : []));
    const best = save.best[s.id];
    score.textContent = best ? `Best ${digits(best)}` : '';
    if (open) nodes[n]!.append(riders);
    else riders.remove();
  };
  const next = nodes.findIndex((_, n) => stageOpen(save, ids, n) && !won(n)[0]);
  return { name: 'stages', el, first: nodes[next < 0 ? 0 : next]!, onFocus };
}
