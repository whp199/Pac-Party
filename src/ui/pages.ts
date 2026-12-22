// SPDX-License-Identifier: AGPL-3.0-or-later
/** The quiet pages: title, worlds, how to play, settings, credits, pause. */
import { GLOOMIES } from '../core/roster';
import { THEMES } from '../core/themes';
import { GLOOMY_KINDS, THEME_IDS, type CharId, type Mode, type Quality, type ThemeId } from '../core/types';
import { gamepad, gloomy, icon, lace, logo, pearl, treat, world, type IconName } from './art';
import { digits, drawing, h, type Child } from './dom';
import type { Settings } from './save';
import { adjusters, button, cap, chooseBack, hints, key, lettering, padKey, panel, type PadButton, type Page, type Shell } from './shell';
import type { HudInfo } from './ui';

export const GAME_VERSION = '1.0.0';
/** Where the game lives: source, downloads, bug reports. */
export const REPO = 'https://github.com/whp199/Pac-Party';

// -------------------------------------------------------------------------------------------- title

export interface TitleActions { play(mode: Mode): void; help(): void; settings(): void; credits(): void }

export function titlePage(ui: Shell, go: TitleActions): Page {
  const { save, host } = ui;
  const total = Object.values(save.stars).flat().filter(Boolean).length;
  const best = save.endlessBest;
  const el = h('section.screen.title', null,
    h('div.menu-card', null,
      h('i.card-paper'), drawing(lace(40)),
      drawing(logo()),
      h('nav.menu', { 'aria-label': 'Main menu' },
        button('Party Tour', { icon: 'tour', className: 'big', note: total ? `${total} of 36 stars` : '3 worlds, 12 mazes' }, () => go.play('tour')),
        button('Endless Party', { icon: 'endless', className: 'big', note: best ? `Best ${digits(best.score)}` : 'How far can you go?' }, () => go.play('endless')),
        button('Cozy Party', { icon: 'cozy', className: 'big', note: 'No gloomies, only sweets' }, () => go.play('cozy')),
        h('div.menu-small', null,
          button('How to play', { icon: 'help', className: 'small' }, () => go.help()),
          button('Settings', { icon: 'settings', className: 'small' }, () => go.settings()),
          button('Credits', { icon: 'credits', className: 'small' }, () => go.credits()),
          host.canQuit ? button('Quit', { icon: 'quit', className: 'small' }, () => host.quit()) : null)),
      // a real link: the desktop window hands it to the browser of the system
      h('a.btn.small.repo', { href: REPO, target: '_blank', rel: 'noopener noreferrer', draggable: 'false', 'data-item': 'repo', 'aria-label': 'Chibi Pac-Party on GitHub' },
        drawing(icon('github')), h('span.btn-text', null, h('span.btn-label', null, REPO.replace('https://', '')))),
      h('p.colophon', null, h('span', null, 'A JungleKit side dish'), h('span', null, `Version ${GAME_VERSION}`))));
  return { name: 'title', el };
}

// ------------------------------------------------------------------------------------------- worlds

export function worldsPage(ui: Shell, start: (theme: ThemeId) => void): Page {
  const cards = THEME_IDS.map((id) => {
    const t = THEMES[id];
    const el = h('button.world-card.pick-world', { type: 'button', 'data-item': id, 'data-theme': id },
      h('span.card-pic', null, drawing(world(id))),
      h('span.card-name', null, t.name),
      h('span.card-line', null, t.tagline));
    el.addEventListener('click', () => start(id));
    return el;
  });
  const el = h('section.screen.worlds', null,
    h('header.head', null, lettering('Where shall we party?', 'h1'), h('p.lead', null, 'Sweets come back, nobody loses. Leave the keys alone and the party plays itself.')),
    h('div.world-row', null, ...cards),
    chooseBack(ui, 'Start'));
  return { name: 'worlds', el };
}

// --------------------------------------------------------------------------------------------- help

const tile = (title: string, text: string, ...picture: Child[]): HTMLElement =>
  h('article.tile', null, h('div.tile-pic', null, ...picture), h('h3', null, title), h('p', null, text));

const face = (ui: Shell, id: CharId, expr: 'idle' | 'happy' | 'hug' | 'sparkle' = 'idle'): HTMLImageElement =>
  h('img.face', { src: ui.host.portrait(id, expr), alt: '', draggable: 'false' });

const cross = (up: string, left: string, down: string, right: string): HTMLElement =>
  h('span.key-cross', null, cap(up), cap(left), cap(down), cap(right));

/** With `onDone` the page stands between choosing a stage and the very first game. */
export function helpPage(ui: Shell, onDone: (() => void) | null): Page {
  const [me = 'gemma'] = ui.save.lastChars;
  const line = (['chonk', 'mini', 'dipsy', 'kimi'] as const).filter((c) => c !== me).slice(0, 3);
  const control = (what: string, keys: readonly string[], ...pad: PadButton[]): HTMLElement =>
    h('div.control', null, h('span.control-keys', null, ...keys.map(cap)), h('span.control-pad', null, ...pad.map(padKey)), h('b', null, what));
  const el = h('section.screen.help', null,
    panel('help-panel',
      lettering('How to play', 'h1'),
      h('div.help-grid', null,
        h('div.controls', null,
          h('div.control-cols', null,
            h('div', null,
              h('div.control-move', null, cross('W', 'A', 'S', 'D'), h('span.or', null, 'or'), cross('Up', 'Left', 'Down', 'Right')),
              control('Special move, once the ring is full', ['Space'], 'A', 'X'),
              control('Pause', ['Esc'], 'Start'),
              control('Camera near or far', ['C'], 'Y'),
              control('Sound off, full screen', ['M', 'F11'])),
            h('div.pad-side', null, drawing(gamepad()), h('p', null, 'Left stick or D-pad to move'))),
          h('p.two', null, h('b', null, 'Two players:'), ' W A S D and Space, arrows and Enter, or a gamepad.')),
        tile('Eat every pearl', 'The maze is done when all sweets are gone.',
          face(ui, me, 'happy'), drawing(pearl()), drawing(pearl()), drawing(pearl()), drawing(pearl())),
        tile('Make a party line', 'Friends you hug follow you: more points, more protection.',
          h('b.mult', null, '\u00d74'), ...line.map((c) => face(ui, c)).reverse(), face(ui, me, 'happy')),
        tile('Party cake!', 'It makes gloomies shy. That is the moment to hug them.',
          drawing(treat('giant_cake')), face(ui, me, 'hug'), drawing(icon('heart'), 'beat'), drawing(gloomy('oomi', true)))),
      h('div.gloomies', null, ...GLOOMY_KINDS.map((k) =>
        h('div.gloomy-card', { style: `--g:${GLOOMIES[k].color}` }, drawing(gloomy(k)), h('div', null, h('b', null, GLOOMIES[k].name), h('p', null, GLOOMIES[k].text)))))),
    onDone
      ? h('div.go-row', null, button("Let's go!", { icon: 'play', className: 'big' }, onDone))
      : hints([{ keys: 'Esc', pad: 'B', text: 'Back', act: () => ui.back() }]));
  // without a button to press, "ok" simply closes the page
  return { name: 'help', el, nav: (a) => { if (a !== 'ok' || onDone) return false; ui.back(); return true; } };
}

// ----------------------------------------------------------------------------------------- settings

export function settingsPage(ui: Shell): Page {
  const { host, save } = ui;
  const refreshers: (() => void)[] = [];
  const apply = (sound: 'uiToggle' | 'uiMove' = 'uiToggle'): void => {
    host.settings(save.settings);
    refreshers.forEach((f) => f());
    ui.sfx(sound);
  };
  const row = (ic: IconName, label: string, item: HTMLElement, note: Child = ''): HTMLElement => {
    item.setAttribute('aria-label', label);
    item.dataset.item = label;
    return h('label.row', null, drawing(icon(ic)), h('span.row-name', null, label, note ? h('small', null, note) : null), item);
  };
  /** The M key works here too, and nothing else would tell why the sliders are silent. */
  const silent = h('span');
  refreshers.push(() => { silent.textContent = host.muted?.() ? 'The sound is off, M turns it on' : ''; });

  const slider = (name: 'master' | 'music' | 'sfx'): HTMLElement => {
    const fill = h('i.slider-fill');
    const knob = h('i.slider-knob');
    const out = h('output');
    const track = h('span.slider-track', null, fill, knob);
    const el = h('div.slider', { role: 'slider', tabindex: '0', 'aria-valuemin': '0', 'aria-valuemax': '100' }, track, out);
    const show = (): void => {
      const v = Math.round(save.settings[name] * 100);
      el.style.setProperty('--v', String(v / 100));
      el.setAttribute('aria-valuenow', String(v));
      out.textContent = `${v}`;
    };
    const set = (v: number): void => {
      const to = Math.min(1, Math.max(0, Math.round(v * 20) / 20));
      if (to === save.settings[name]) return;
      save.settings[name] = to;
      apply(name === 'music' ? 'uiMove' : 'uiToggle');
    };
    const drag = (e: PointerEvent): void => {
      const r = track.getBoundingClientRect();
      set((e.clientX - r.left) / r.width);
    };
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); drag(e); });
    el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId)) drag(e); });
    adjusters.set(el, (d) => set(save.settings[name] + d * 0.05));
    refreshers.push(show);
    show();
    return el;
  };

  const choice = <T extends string>(options: readonly (readonly [T, string])[], get: () => T, set: (v: T) => void): HTMLElement => {
    const parts = options.map(([v, label]) => {
      const b = h('span.choice-part', null, label);
      b.addEventListener('click', (e) => { e.stopPropagation(); set(v); apply(); });
      return b;
    });
    const el = h('div.choice', { role: 'button', tabindex: '0' }, ...parts);
    const at = (): number => options.findIndex(([v]) => v === get());
    const go = (to: number): void => { set(options[(to + options.length) % options.length]![0]); apply(); };
    el.addEventListener('click', () => go(at() + 1));
    adjusters.set(el, (d) => go(at() + d));
    const show = (): void => parts.forEach((p, i) => p.classList.toggle('chosen', i === at()));
    refreshers.push(show);
    show();
    return el;
  };

  const toggle = (name: 'shake' | 'flashes' | 'fullscreen'): HTMLElement => {
    const el = h('div.toggle', { role: 'switch', tabindex: '0' }, h('i'), h('span'));
    const flip = (): void => { save.settings[name] = !save.settings[name]; apply(); };
    el.addEventListener('click', flip);
    adjusters.set(el, (d) => { if (save.settings[name] !== d > 0) flip(); });
    const show = (): void => {
      const on = save.settings[name];
      el.classList.toggle('yes', on);
      el.setAttribute('aria-checked', String(on));
      el.lastElementChild!.textContent = on ? 'On' : 'Off';
    };
    refreshers.push(show);
    show();
    return el;
  };

  const s = save.settings;
  const el = h('section.screen.settings', null,
    panel('settings-panel',
      lettering('Settings', 'h1'),
      h('div.rows', null,
        row('sound', 'Volume', slider('master'), silent),
        row('music', 'Music', slider('music')),
        row('bell', 'Sounds', slider('sfx')),
        row('picture', 'Picture', choice<Quality>([['low', 'Light'], ['medium', 'Nice'], ['high', 'Fancy']], () => s.quality, (v) => { s.quality = v; }), 'Light is best for small laptops'),
        row('camera', 'Camera', choice<Settings['camera']>([['close', 'Close'], ['classic', 'From above']], () => s.camera, (v) => { s.camera = v; })),
        row('shake', 'Camera shake', toggle('shake')),
        row('flash', 'Bright flashes', toggle('flashes')),
        row('screen', 'Full screen', toggle('fullscreen')))),
    hints([
      { keys: 'Left Right', pad: 'Stick', text: 'Change' },
      { keys: 'Esc', pad: 'B', text: 'Back', act: () => ui.back() },
    ]));
  const refresh = (): void => refreshers.forEach((f) => f());
  refresh();
  return { name: 'settings', el, refresh };
}

// ------------------------------------------------------------------------------------------ credits

export function creditsPage(ui: Shell): Page {
  const part = (title: string, ...text: Child[]): HTMLElement => h('article.credit', null, h('h3', null, title), h('p', null, ...text));
  const by = (what: string, who: string, note = ''): HTMLElement => h('span.credit-line', null, h('b', null, what), ` ${who} `, note ? h('small', null, note) : null);
  const el = h('section.screen.credits', null,
    panel('credits-panel',
      lettering('Credits', 'h1'),
      h('div.credit-cast', null, ...(['gemma', 'neon', 'mini', 'dipsy', 'kimi', 'chonk', 'inky', 'claude'] as const).map((c) => face(ui, c, 'happy'))),
      h('div.credit-grid', null,
        h('div', null,
          part('The party', 'Seven chibis and the idea come from JungleKit, scene 9, Chibi Pac-Party. JungleKit also wrote every track, with its beat map. Pac-Claude joined for this game.'),
          part('Licence', 'This game is free software under the ', h('span.nowrap', null, 'AGPL-3.0-or-later'), '. You may use, study, share and change it; whoever passes it on also passes on the source code.'),
          part('Letters', by('Fredoka', 'The Fredoka Project Authors'), by('M PLUS Rounded 1c', 'The Rounded M+ Project Authors', 'both SIL Open Font License 1.1'))),
        h('div', null,
          part('Recorded sounds',
            by('World percussion', 'FreePats', 'CC0'),
            by('Virtuosity Drums', 'Versilian Studios', 'CC0'),
            by('Voices', 'Producer Space', 'CC0'),
            by('Vinyl', 'il112, TasmanianPower, hello_flowers (Sonic Pi)', 'CC0')),
          part('Built with', by('three.js', 'pictures in 3D', 'MIT'), by('Electron', 'the desktop window', 'MIT')))),
      h('p.thanks', null, drawing(icon('heart')), 'Thank you for hugging everybody.')),
    hints([{ keys: 'Esc', pad: 'B', text: 'Back', act: () => ui.back() }]));
  return { name: 'credits', el, nav: (a) => { if (a !== 'ok') return false; ui.back(); return true; } };
}

// -------------------------------------------------------------------------------------------- pause

export interface PauseActions { resume(): void; help(): void; settings(): void }

export function pausePage(ui: Shell, info: HudInfo | null, go: PauseActions): Page {
  const { host } = ui;
  const resume = button('Keep playing', { icon: 'play', className: 'big' }, () => go.resume());
  const el = h('section.screen.pause.dim', null,
    panel('pause-panel',
      lettering('Tea break', 'h1'),
      info ? h('p.lead', null, info.title === info.subtitle ? info.title : `${info.title} \u00b7 ${info.subtitle}`) : null,
      h('div.pause-body', null,
        h('nav.menu', { 'aria-label': 'Pause menu' },
          resume,
          info?.mode === 'cozy' ? null : button('Start again', { icon: 'again' }, () => host.restart()),
          button('How to play', { icon: 'help' }, () => go.help()),
          button('Settings', { icon: 'settings' }, () => go.settings()),
          button('Leave the party', { icon: 'home' }, () => host.quitToTitle())),
        h('div.pause-side', null, ...(info?.chars ?? []).map((c) => face(ui, c, 'happy')), drawing(icon('cozy'), 'tea'))),
      h('p.pause-hint', null, key('Esc', 'Start'), ' keeps playing')));
  return { name: 'pause', el, first: resume, back: () => go.resume() };
}
