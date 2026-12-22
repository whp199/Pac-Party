// SPDX-License-Identifier: AGPL-3.0-or-later
/** Things that pop up for a moment: banners, speech bubbles, the music ticket, short notes. */
import { ROSTER } from '../core/roster';
import { wordRoom } from '../core/screen';
import type { CharId } from '../core/types';
import { icon, type IconName } from './art';
import { drawing, h, reducedMotion } from './dom';
import { lettering, relabel } from './shell';
import type { UiHost } from './ui';

const SPEECH_TIME = 2600;
const SPEECH_QUEUE = 2;
const TYPE_EVERY = 24;
const TICKET_TIME = 4200;
const NOTE_TIME = 1500;

export type BannerLook = 'plain' | 'go' | 'cake' | 'hug' | 'combo';

const POP: Keyframe[] = [
  { opacity: 0, transform: 'scale(.35) rotate(-7deg)', easing: 'cubic-bezier(.2,1.6,.4,1)' },
  { opacity: 1, transform: 'scale(1.06) rotate(1.5deg)', offset: 0.2, easing: 'ease-out' },
  { opacity: 1, transform: 'scale(1) rotate(-1deg)', offset: 0.32 },
  { opacity: 1, transform: 'scale(1) rotate(0deg)', offset: 0.8, easing: 'ease-in' },
  { opacity: 0, transform: 'scale(1.12) translateY(-22%)' },
];
const FADE: Keyframe[] = [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }];

export class Overlay {
  readonly el: HTMLElement;
  private readonly bannerText = lettering('', 'div', 'banner-text');
  private readonly bannerNote = h('div.banner-note');
  private readonly bannerEl = h('div.banner', { role: 'status' }, this.bannerNote, this.bannerText);
  private readonly said = document.createTextNode('');
  private readonly unsaid = document.createTextNode('');
  private readonly face = h('img.face', { alt: '', draggable: 'false' });
  private readonly speechName = h('b');
  private readonly speechEl = h('div.speech', { role: 'status' },
    h('span.speech-face', null, this.face),
    h('p', null, this.speechName, h('span', null, this.said), h('span.unsaid', { 'aria-hidden': 'true' }, this.unsaid)));
  private readonly ticketTitle = h('b');
  private readonly ticketNote = h('small');
  private readonly ticketEl = h('div.ticket', { role: 'status' }, drawing(icon('music')), h('div', null, h('span', null, 'Now playing'), this.ticketTitle, this.ticketNote));
  private readonly noteIcon = h('span.note-icon');
  private readonly noteText = h('span');
  private readonly noteEl = h('div.note', { role: 'status' }, this.noteIcon, this.noteText);
  private readonly queue: { char: CharId; text: string }[] = [];
  private talking = 0;
  private typing = 0;
  private ticketTimer = 0;
  private roomTimer = 0;

  constructor(private readonly host: UiHost) {
    this.el = h('div.overlay', null, this.bannerEl, this.speechEl, this.ticketEl, this.noteEl);
  }

  /** Big lettering in the upper third. A new one replaces the old one at once. */
  banner(text: string, look: BannerLook, note = '', ms = 1100): void {
    relabel(this.bannerText, text);
    this.bannerNote.textContent = note;
    this.bannerEl.dataset.look = look;
    // the words in the maze make room: this is the lower edge of the lettering, see hud.css
    const small = look === 'cake' || look === 'combo';
    wordRoom.top = small ? wordRoom.base - (note ? 0.27 : 0.16) : note ? 0.16 : 0.3;
    clearTimeout(this.roomTimer);
    this.roomTimer = window.setTimeout(() => { wordRoom.top = wordRoom.base; }, ms);
    this.bannerEl.getAnimations().forEach((a) => a.cancel());
    this.bannerEl.animate(reducedMotion() ? FADE : POP, { duration: ms, fill: 'both' });
  }

  speech(char: CharId, text: string): void {
    if (this.queue.length >= SPEECH_QUEUE) this.queue.shift();
    this.queue.push({ char, text });
    if (!this.talking) this.talk();
  }

  private talk(): void {
    const next = this.queue.shift();
    clearInterval(this.typing);
    if (!next) {
      this.talking = 0;
      this.speechEl.classList.remove('in');
      return;
    }
    const { char, text } = next;
    const { accent, name } = ROSTER[char];
    this.speechEl.style.setProperty('--c', accent);
    this.face.src = this.host.portrait(char, 'happy');
    this.speechName.textContent = name;
    this.speechEl.classList.add('in');
    let n = reducedMotion() ? text.length : 0;
    const type = (): void => {
      this.said.data = text.slice(0, n);
      this.unsaid.data = text.slice(n);
      if (n >= text.length) { clearInterval(this.typing); return; }
      if (n % 3 === 0 && text[n] !== ' ') this.host.sfx('uiType', { char, gain: 0.5 });
      n++;
    };
    type();
    if (n < text.length) this.typing = window.setInterval(type, TYPE_EVERY);
    this.talking = window.setTimeout(() => this.talk(), SPEECH_TIME);
  }

  ticket(title: string, key: string, bpm: number): void {
    this.ticketTitle.textContent = title;
    this.ticketNote.textContent = [key, bpm > 0 ? `${Math.round(bpm)} beats a minute` : ''].filter(Boolean).join(' \u00b7 ');
    this.ticketEl.classList.add('in');
    clearTimeout(this.ticketTimer);
    this.ticketTimer = window.setTimeout(() => this.ticketEl.classList.remove('in'), TICKET_TIME);
  }

  note(text: string, ic: IconName | null = null): void {
    this.noteText.textContent = text;
    this.noteIcon.replaceChildren(...(ic ? [drawing(icon(ic))] : []));
    this.noteEl.getAnimations().forEach((a) => a.cancel());
    this.noteEl.animate(FADE, { duration: NOTE_TIME, fill: 'both' });
  }

  /** Stops everything that belongs to a running game; the music ticket stays unless `all`. */
  clear(all = false): void {
    if (all) this.ticketEl.classList.remove('in');
    clearTimeout(this.roomTimer);
    wordRoom.top = wordRoom.base;
    this.queue.length = 0;
    clearTimeout(this.talking);
    clearInterval(this.typing);
    this.talking = 0;
    this.speechEl.classList.remove('in');
    this.bannerEl.getAnimations().forEach((a) => a.cancel());
  }
}
