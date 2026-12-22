// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What is shown during play. `update` runs every frame, so every part remembers what it shows and only
 * touches the page when that changes; nothing here ever reads the layout.
 */
import { ROSTER } from '../core/roster';
import type { CharId, Expr, PlayerState, SimEvent, SimState } from '../core/types';
import { icon, pearl, treat } from './art';
import { digits, drawing, h } from './dom';
import type { Device, Input } from './input';
import { cap, padKey } from './shell';
import type { HudInfo, UiHost } from './ui';

/** Seconds before the little cozy display fades away, and how long it shows up again for news. */
const COZY_SHOW = 5;
const COZY_NEWS = 3.5;
const FACE_TIME = 0.9;

/** Digits that roll like the ones of an old till. */
class Rolling {
  readonly el = h('span.rolling', { role: 'img' });
  private value = -1;
  private readonly cells: { strip: HTMLElement; digit: number }[] = [];

  set(n: number): void {
    if (n === this.value) return;
    this.value = n;
    let rest = n;
    let i = 0;
    do {
      let cell = this.cells[i];
      if (!cell) {
        const strip = h('i', null, '0\n1\n2\n3\n4\n5\n6\n7\n8\n9');
        cell = { strip, digit: 0 };
        this.cells.push(cell);
        this.el.prepend(h('span', i > 0 && i % 3 === 0 ? { class: 'group' } : null, strip));
      }
      const d = rest % 10;
      if (d !== cell.digit) {
        cell.digit = d;
        cell.strip.style.transform = `translateY(${-d}em)`;
      }
      rest = Math.floor(rest / 10);
      i++;
    } while (rest > 0);
    while (this.cells.length > i) {
      this.cells.pop();
      this.el.firstElementChild!.remove();
    }
    this.el.setAttribute('aria-label', String(n));
  }
}

const RING = 2 * Math.PI * 40;
const DONUT = `<svg class="donut" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="40" class="donut-edge"/><circle cx="50" cy="50" r="40" class="donut-dough"/><circle cx="50" cy="50" r="40" class="donut-icing" stroke-dasharray="${RING.toFixed(2)}" transform="rotate(-90 50 50)"/><g class="donut-sprinkles">${
  [20, 62, 100, 145, 190, 235, 280, 325].map((a, i) => `<path d="M-2.600 0h5.200" transform="rotate(${a} 50 50) translate(50 ${i % 2 ? 8.500 : 11.500}) rotate(${i * 50})" stroke="${['#ffe45c', '#5ecbff', '#fff', '#8fe0a8'][i % 4]}"/>`).join('')
}</g></svg>`;

/** Portrait in a donut whose icing is the sugar meter, with the party line beside it. */
class Badge {
  readonly el: HTMLElement;
  private readonly ring = drawing(DONUT);
  private readonly icingEl = this.ring.querySelector<SVGElement>('.donut-icing')!;
  private readonly face = h('img.face', { alt: '', draggable: 'false' });
  private readonly keyEl = h('span');
  private readonly mult = h('b.mult', null, '\u00d71');
  private readonly slots: { el: HTMLElement; img: HTMLImageElement; char: CharId | null; found: boolean }[] = [];
  private sugar = -1;
  private ready = false;
  private running = false;
  private device: Device | null = null;
  private expr: Expr | null = null;
  private exprLeft = 0;
  private party: CharId[] | null = null;
  private missing: CharId[] = [];
  private times = 1;

  constructor(private readonly host: UiHost, private readonly char: CharId, private readonly index: number, private readonly two: boolean, friends: readonly CharId[]) {
    const c = ROSTER[char];
    for (let i = 0; i < friends.length; i++) {
      const img = h('img.face', { alt: '', draggable: 'false' });
      const el = h('span.slot', null, img);
      el.hidden = true;
      this.slots.push({ el, img, char: null, found: false });
    }
    this.el = h('div', { class: `badge p${index + 1}${two ? ' duo' : ''}`, style: `--c:${c.accent}` },
      h('div.badge-ring', null, this.ring, h('span.badge-face', null, this.face), two ? h('span.flag', null, `P${index + 1}`) : null,
        h('span.ready', null, this.keyEl, h('span', null, c.ability.name))),
      h('div.party', null, ...this.slots.map((s) => s.el), friends.length ? this.mult : null));
    this.look('idle');
  }

  /** Changes the face; it falls back to the resting one by itself. */
  look(expr: Expr, seconds = 0): void {
    this.exprLeft = seconds;
    if (expr === this.expr) return;
    this.expr = expr;
    this.face.src = this.host.portrait(this.char, expr);
  }

  update(p: PlayerState, missing: readonly CharId[], dt: number, input: Input | null): void {
    if (this.exprLeft > 0 && (this.exprLeft -= dt) <= 0) this.look(this.ready ? 'sparkle' : 'idle');
    const active = p.abilityLeft > 0;
    const level = Math.round((active ? p.abilityLeft / Math.max(p.abilityTotal, 0.01) : p.sugar) * 110) / 110;
    if (level !== this.sugar) {
      this.sugar = level;
      this.icingEl.style.strokeDashoffset = String(RING * (1 - level));
    }
    if (active !== this.running) {
      this.running = active;
      this.el.classList.toggle('active', active);
    }
    const ready = p.sugar >= 1 && !active;
    if (ready !== this.ready) {
      this.ready = ready;
      this.el.classList.toggle('is-ready', ready);
      if (this.exprLeft <= 0) this.look(ready ? 'sparkle' : 'idle');
    }
    const device = input?.device(this.index) ?? (this.index === 1 ? 'arrows' : 'wasd');
    if (device !== this.device) {
      this.device = device;
      this.keyEl.replaceChildren(typeof device === 'number' ? padKey('A') : cap(this.two && device === 'arrows' ? 'Enter' : 'Space'));
    }
    this.line(p.party, missing);
  }

  private line(party: readonly CharId[], missing: readonly CharId[]): void {
    if (this.party && same(party, this.party) && same(missing, this.missing)) return;
    this.party = [...party];
    this.missing = [...missing];
    this.slots.forEach((s, i) => {
      const char = party[i] ?? missing[i - party.length] ?? null;
      const found = i < party.length;
      if (char !== s.char) {
        s.char = char;
        s.el.hidden = char === null;
        if (char) s.img.src = this.host.portrait(char, 'idle');
      }
      if (found !== s.found) {
        s.found = found;
        s.el.classList.toggle('found', found);
      }
    });
    const times = 1 + party.length;
    if (times === this.times) return;
    this.times = times;
    this.mult.textContent = `\u00d7${times}`;
    this.mult.classList.toggle('more', times > 1);
    this.mult.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.45) rotate(-8deg)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' });
  }
}

function same(a: readonly CharId[], b: readonly CharId[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class Hud {
  readonly el = h('div.hud');
  private readonly score = new Rolling();
  private best: HTMLElement | null = null;
  private readonly badges: Badge[] = [];
  private readonly missing: CharId[] = [];
  private info: HudInfo | null = null;
  private heartEls: HTMLElement[] = [];
  private heartsEl = h('div.hearts', { role: 'img' });
  private hearts = -1;
  private bar = h('i.bar-fill');
  private pellets = -1;
  private cakeEl = h('div.cake-time');
  private cakeBar = h('i.cake-fill');
  private cake = -1;
  private comboEl = h('div.combo');
  private comboText = document.createTextNode('');
  private comboBar = h('i.combo-fill');
  private combo = -1;
  private comboLeft = -1;
  private awake = 0;
  private quiet = false;

  constructor(private readonly host: UiHost, private readonly input: Input | null) {}

  show(info: HudInfo): void {
    this.info = info;
    const two = info.chars.length > 1;
    const cozy = info.mode === 'cozy';
    // faces are drawn on the graphics card when first asked for; do that now and not in the middle of play
    for (const c of info.chars) for (const e of ['idle', 'happy', 'hug', 'sparkle', 'dizzy', 'surprised'] as const) this.host.portrait(c, e);
    for (const c of info.friends) for (const e of ['idle', 'happy'] as const) this.host.portrait(c, e);
    this.badges.length = 0;
    info.chars.forEach((c, i) => this.badges.push(new Badge(this.host, c, i, two, cozy ? [] : info.friends)));
    this.hearts = this.pellets = this.cake = this.combo = this.comboLeft = -1;
    this.heartEls = [];
    this.awake = COZY_SHOW;
    this.quiet = false;
    this.el.className = `hud${two ? ' duo' : ''}${cozy ? ' cozy' : ''}`;
    if (cozy) {
      this.el.replaceChildren(h('div.cozy-row', null, ...this.badges.map((b) => b.el), h('p', null, h('b', null, info.title), 'Take your time.')));
      return;
    }
    this.heartsEl = h('div.hearts', { role: 'img' });
    this.bar = h('i.bar-fill');
    this.cakeBar = h('i.cake-fill');
    this.cakeEl = h('div.cake-time', null, drawing(treat('giant_cake')), h('span.cake-track', null, this.cakeBar));
    this.comboBar = h('i.combo-fill');
    this.comboText = document.createTextNode('');
    this.comboEl = h('div.combo', null, drawing(icon('combo')), h('b', null, this.comboText), h('span', null, 'combo'), h('u', null, this.comboBar));
    const score = h('div.score', null, this.score.el);
    this.best = info.best > 0 ? h('p.best', null, `Best ${digits(info.best)}`) : null;
    const way = h('div.way', null, h('p.way-name', null, h('b', null, info.title), info.subtitle === info.title ? null : h('span', null, info.subtitle)),
      h('div.bar', null, h('span.bar-track', null, this.bar), drawing(pearl())));
    const left = h('div.corner.left', null, this.badges[0]!.el, two ? null : this.heartsEl);
    const middle = h('div.corner.middle', null, two ? h('div.shared', null, this.heartsEl, score, this.comboEl) : null, way, this.cakeEl);
    const right = h('div.corner.right', null, ...(two ? [this.badges[1]!.el] : [score, this.best, this.comboEl]));
    this.el.replaceChildren(left, middle, right);
  }

  update(s: SimState, dt: number): void {
    const { info } = this;
    if (!info) return;
    this.missing.length = 0;
    for (const f of s.friends) if (f.status !== 'follow') this.missing.push(f.char);
    for (let i = 0; i < this.badges.length; i++) {
      const p = s.players[i];
      if (p) this.badges[i]!.update(p, this.missing, dt, this.input);
    }
    if (info.mode === 'cozy') {
      this.awake -= dt;
      const quiet = this.awake <= 0;
      if (quiet !== this.quiet) {
        this.quiet = quiet;
        this.el.classList.toggle('quiet', quiet);
      }
      return;
    }
    this.score.set(s.score);
    // an endless party counts from the first maze on, a stage only once it is cleared
    if (this.best && info.mode === 'endless' && s.score > info.best) {
      this.best.textContent = 'New best!';
      this.best = null;
    }
    if (s.hearts !== this.hearts) this.showHearts(s.hearts);
    if (s.pelletsLeft !== this.pellets) {
      this.pellets = s.pelletsLeft;
      this.bar.style.transform = `scaleX(${1 - s.pelletsLeft / Math.max(1, s.pelletsTotal)})`;
    }
    this.showCake(s);
    this.showCombo(s);
  }

  private showHearts(n: number): void {
    const before = this.hearts;
    this.hearts = n;
    while (this.heartEls.length < Math.max(3, n)) {
      const el = h('span.heart', null, drawing(icon('heartEmpty')), drawing(icon('heart'), 'full'));
      this.heartEls.push(el);
      this.heartsEl.append(el);
    }
    this.heartsEl.setAttribute('aria-label', `${n} hearts`);
    this.heartEls.forEach((el, i) => {
      el.classList.toggle('gone', i >= n);
      if (before >= 0 && i >= Math.min(n, before) && i < Math.max(n, before)) {
        el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.7) rotate(-14deg)' }, { transform: 'scale(.8) rotate(8deg)' }, { transform: 'scale(1)' }], { duration: 520, easing: 'ease-out' });
      }
    });
  }

  private showCake(s: SimState): void {
    const left = s.cakeLeft > 0 ? Math.ceil((s.cakeLeft / Math.max(s.cakeTotal, 0.01)) * 100) : 0;
    if (left === this.cake) return;
    if ((left > 0) !== (this.cake > 0)) this.cakeEl.classList.toggle('in', left > 0);
    const ending = left > 0 && s.cakeLeft < 2;
    if (ending !== this.cakeEl.classList.contains('ending')) this.cakeEl.classList.toggle('ending', ending);
    this.cake = left;
    this.cakeBar.style.transform = `scaleX(${left / 100})`;
  }

  private showCombo(s: SimState): void {
    const combo = s.combo >= 5 ? s.combo : 0;
    if (combo !== this.combo) {
      if ((combo > 0) !== (this.combo > 0)) this.comboEl.classList.toggle('in', combo > 0);
      this.combo = combo;
      if (combo > 0) this.comboText.data = String(combo);
    }
    const left = combo > 0 ? Math.round((s.comboLeft / 1.6) * 20) : 0;
    if (left === this.comboLeft) return;
    this.comboLeft = left;
    this.comboBar.style.transform = `scaleX(${Math.min(1, left / 20)})`;
  }

  event(e: SimEvent): void {
    if (e.type === 'hugFriend' || e.type === 'hugGloomy') this.badges[e.player]?.look('hug', FACE_TIME);
    else if (e.type === 'treat') this.badges[e.player]?.look('happy', FACE_TIME);
    else if (e.type === 'heartLost') this.badges[e.player]?.look('dizzy', FACE_TIME * 1.5);
    else if (e.type === 'friendLost') this.badges[e.player]?.look('surprised', FACE_TIME);
    else if (e.type === 'abilityReady') this.awake = Math.max(this.awake, COZY_NEWS);
    else if (e.type === 'groupHug' || e.type === 'comboMilestone') this.badges[e.player]?.look('sparkle', FACE_TIME);
  }
}
