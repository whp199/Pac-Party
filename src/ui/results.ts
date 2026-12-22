// SPDX-License-Identifier: AGPL-3.0-or-later
/** After a stage: stars, points, a kind word. */
import { ROSTER } from '../core/roster';
import { icon, type IconName } from './art';
import { clock, digits, drawing, h, reducedMotion } from './dom';
import { button, lettering, panel, type Page, type Shell } from './shell';
import type { ResultsInfo } from './ui';

const STAR_AT = [0.55, 1.05, 1.55];
const STAR_NAMES = ['Cleared', 'All friends in line', 'No heart lost'];
const COUNT_FROM = 0.3;
const COUNT_TIME = 1.5;

export function resultsPage(ui: Shell, r: ResultsInfo): Page {
  const { host } = ui;
  const won = r.kind === 'clear';
  const tour = r.mode === 'tour';
  const lead = r.chars[0] ?? 'gemma';
  const score = h('output.final', null, '0');
  const best = h('p.final-best', null, r.newBest ? '' : r.best > 0 ? `Best ${digits(r.best)}` : '');
  const crown = r.newBest ? h('span.new-best', null, drawing(icon('crown')), 'New best!') : null;
  const starEls = tour && won
    ? r.result.stars.map((got, i) => h('div', { class: `big-star${got ? ' got' : ''}` },
      h('span', null, drawing(icon('starEmpty')), got ? drawing(icon('star'), 'gold') : null), h('small', null, STAR_NAMES[i]!)))
    : [];
  const fact = (ic: IconName, what: string, value: string): HTMLElement => h('div.fact', null, drawing(icon(ic)), h('small', null, what), h('b', null, value));
  const facts = [
    fact('hug', 'Friends hugged', String(r.result.hugs)),
    fact('heart', 'Gloomies hugged', String(r.result.gloomyHugs)),
    fact('combo', 'Best combo', String(r.result.bestCombo)),
    fact('time', 'Time', clock(r.result.time)),
  ];

  const next = r.hasNext ? button('Next stage', { icon: 'next', className: 'big' }, () => press(() => host.next())) : null;
  const again = button(won ? 'Play again' : 'Try again', { icon: 'again', className: next ? '' : 'big' }, () => press(() => host.restart()));
  const leave = (): void => { if (tour) ui.toMap(r.chars); host.quitToTitle(); };
  const menu = button(tour ? 'To the map' : 'Menu', { icon: tour ? 'tour' : 'home' }, () => press(leave));

  const el = h('section.screen.results.dim', null,
    panel(`results-panel${won ? '' : ' over'}`,
      lettering(won ? (tour && !r.hasNext ? 'Tour complete!' : 'Stage clear!') : r.mode === 'endless' ? 'What a party!' : 'The party is over', 'h1'),
      h('p.lead', null, r.title, r.mode === 'endless' ? h('b.mazes', null, r.mazes === 1 ? '1 maze cleared' : `${r.mazes} mazes cleared`) : null),
      h('div.results-body', null,
        h('div.results-who', null,
          h('p.says', { style: `--c:${ROSTER[lead].accent}` }, r.line),
          h('div.who-faces', null, ...r.chars.map((c) => h('img.face', { src: host.portrait(c, won ? 'sparkle' : 'dizzy'), alt: ROSTER[c].name, draggable: 'false' })))),
        h('div.results-sum', null,
          starEls.length ? h('div.big-stars', null, ...starEls) : null,
          h('div.final-row', null, score, h('div.final-side', null, best, crown)),
          h('div.facts', null, ...facts))),
      h('nav.results-nav', { 'aria-label': 'What next?' }, next, again, menu)));

  let frame = 0;
  let t0 = -1;
  let shownStars = 0;
  let running = true;
  const draw = (t: number): void => {
    const p = Math.min(1, Math.max(0, (t - COUNT_FROM) / COUNT_TIME));
    score.textContent = digits(r.result.score * (1 - (1 - p) ** 3));
    while (shownStars < starEls.length && t >= STAR_AT[shownStars]!) {
      starEls[shownStars]!.classList.add('shown');
      if (r.result.stars[shownStars]) ui.sfx('star', { step: shownStars });
      shownStars++;
    }
    if (p < 1) return;
    running = false;
    crown?.classList.add('shown');
    if (r.newBest) ui.sfx('favourite');
  };
  const tick = (now: number): void => {
    if (t0 < 0) t0 = now;
    draw((now - t0) / 1000);
    if (running) frame = requestAnimationFrame(tick);
  };
  if (reducedMotion()) draw(99);
  else frame = requestAnimationFrame(tick);

  /** The first press only ends the counting, so that nobody skips the stars by accident. */
  const press = (act: () => void): void => {
    if (!running) { act(); return; }
    cancelAnimationFrame(frame);
    draw(99);
  };
  return { name: 'results', el, first: next ?? again, back: () => press(leave), leave: () => cancelAnimationFrame(frame) };
}
