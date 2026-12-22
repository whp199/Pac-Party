// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The menus and the display over the game, as HTML. The game tells it what to show, it tells the game
 * what was chosen (UiHost). One page is open at a time; the display during play is a page of its own.
 */
import '@fontsource/fredoka/latin-400.css';
import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/fredoka/latin-700.css';
import '@fontsource/m-plus-rounded-1c/latin-500.css';
import '@fontsource/m-plus-rounded-1c/latin-700.css';
import './base.css';
import './pages.css';
import './hud.css';
import { wordRoom } from '../core/screen';
import { THEMES, type Theme } from '../core/themes';
import type { CharId, Expr, Mode, SfxName, SfxOptions, SimEvent, SimState, StageResult, ThemeId } from '../core/types';
import { TOUR } from '../sim/stages';
import type { IconName } from './art';
import { digits, h } from './dom';
import { pickNext, type Step } from './focus';
import { Hud } from './hud';
import type { Input, NavAction } from './input';
import { Overlay } from './overlay';
import { creditsPage, helpPage, pausePage, settingsPage, titlePage, worldsPage } from './pages';
import { resultsPage } from './results';
import { storeSave, type SaveData, type Settings } from './save';
import { charsPage } from './select';
import { adjusters, setDrip, type Page, type Shell } from './shell';
import { tourPage } from './tour';

export interface StartRequest {
  mode: Mode;
  chars: CharId[];
  /** Index into TOUR. */
  stage: number;
  /** For cozy mode. */
  theme: ThemeId;
}

export interface UiHost {
  start(r: StartRequest): void;
  resume(): void;
  restart(): void;
  next(): void;
  quitToTitle(): void;
  /** Image URL. */
  portrait(id: CharId, expr: Expr): string;
  /** Live 3D chibis behind the select screen; [] = none. */
  showcase(ids: (CharId | null)[]): void;
  /** Apply and save. */
  settings(s: Settings): void;
  sfx(name: SfxName, o?: SfxOptions): void;
  /** The sound was switched off with the M key. */
  muted?(): boolean;
  canQuit: boolean;
  quit(): void;
}

export interface HudInfo { mode: Mode; title: string; subtitle: string; theme: Theme; chars: CharId[]; friends: CharId[]; best: number }

export interface ResultsInfo {
  kind: 'clear' | 'over';
  mode: Mode;
  result: StageResult;
  title: string;
  newBest: boolean;
  best: number;
  chars: CharId[];
  hasNext: boolean;
  /** Endless: mazes cleared. */
  mazes: number;
  /** What the first chibi says. */
  line: string;
}

export type ScreenName = 'title' | 'mode' | 'chars' | 'stages' | 'worlds' | 'help' | 'settings' | 'credits' | 'hud' | 'pause' | 'results';

/** Quiet time between two sounds of the same name, in milliseconds. */
const SOUND_GAP = 55;
/** The press that opened a page must not act on it, and nobody should skip the results while still chomping. */
const DEAF_PAUSE = 60;
const DEAF_RESULTS = 500;
const DEAF_CHARS = 350;

export class Ui implements Shell {
  private page: Page | null = null;
  private current: HTMLElement | null = null;
  private readonly layer = h('div.pages');
  private readonly over: Overlay;
  private readonly display: Hud;
  private info: HudInfo | null = null;
  private menuTheme: Theme = THEMES.pastel_bakery;
  private timers: number[] = [];
  private readonly sounds = new Map<SfxName, number>();
  /** Last focus of every page, by key. */
  private readonly remembered = new Map<ScreenName, string>();
  private deafUntil = 0;
  /** Party cakes of this stage, and when the last extra heart came. */
  private cakes = 0;
  private heartAt = -1e9;
  private mapFor: CharId[] | null = null;

  /**
   * With `input`, two players can join on the character select, Escape goes back in menus, and the hints
   * show the buttons of the device in use. Without it everything else still works.
   */
  constructor(private readonly root: HTMLElement, readonly host: UiHost, readonly save: SaveData, readonly input: Input | null = null) {
    root.classList.add('pp-ui');
    setDrip(root);
    this.over = new Overlay(host);
    this.display = new Hud(host, input);
    root.replaceChildren(this.layer, this.over.el);
    this.setTheme(this.menuTheme);
    root.addEventListener('pointermove', (e) => {
      const item = this.itemAt(e.target);
      if (item && item !== this.current) this.move(item);
    });
    root.addEventListener('focusin', (e) => {
      const item = this.itemAt(e.target);
      if (item && item !== this.current) this.focus(item);
    });
    // the sound of a choice is the same for mouse, key and pad
    root.addEventListener('click', (e) => { if (this.itemAt(e.target)?.classList.contains('btn')) this.sfx('uiSelect'); }, { capture: true });
  }

  get screen(): ScreenName {
    return this.page?.name ?? 'title';
  }

  // --------------------------------------------------------------------------------- what is shown

  /** The title page. `theme` colours the menus like the party behind them. */
  title(theme: Theme = THEMES.pastel_bakery): void {
    this.menuTheme = theme;
    this.info = null;
    this.over.clear(true);
    const { mapFor } = this;
    this.mapFor = null;
    if (!mapFor) { this.openTitle(); return; }
    this.setTheme(theme);
    this.openTour(mapFor);
  }

  toMap(chars: CharId[]): void {
    this.mapFor = chars;
  }

  /** A setting was changed from outside the page that shows it. */
  refresh(): void {
    this.root.dataset.camera = this.save.settings.camera;
    this.page?.refresh?.();
  }

  hud(i: HudInfo): void {
    this.info = i;
    this.cakes = 0;
    // with two, hearts and score stand above the bars
    wordRoom.base = i.chars.length > 1 ? 0.53 : 0.69;
    // a new game pauses on "Keep playing", not on what ended the last one
    this.remembered.delete('pause');
    this.over.clear();
    this.setTheme(i.theme);
    this.display.show(i);
    this.open({ name: 'hud', el: this.display.el });
  }

  /** Every frame of play. */
  update(s: SimState, dt: number): void {
    if (this.page?.name === 'hud') this.display.update(s, dt);
  }

  event(e: SimEvent): void {
    if (this.page?.name !== 'hud') return;
    this.display.event(e);
    const cozy = this.info?.mode === 'cozy';
    switch (e.type) {
      case 'ready': if (!cozy) this.over.banner('Ready?', 'plain', this.info?.title ?? '', 1900); break;
      case 'go': if (!cozy) this.over.banner('Go!', 'go', '', 800); break;
      // once per stage with the hint; the bar above says the rest
      case 'cake': if (!cozy) this.over.banner('Party cake!', 'cake', this.cakes++ === 0 ? 'Hug the gloomies' : '', 800); break;
      case 'groupHug': this.over.banner('Group hug!', 'hug', `+${digits(e.points)}`, 1500); break;
      case 'comboMilestone': if (!cozy) this.over.banner(`Sweet combo \u00d7${e.combo}`, 'combo', `+${digits(e.points)}`, 800); break;
      case 'heartGained': this.heartAt = performance.now(); this.over.banner('Extra heart!', 'hug'); break;
      // the bonus may have brought a heart in the same step
      case 'clear': this.over.banner('All eaten up!', 'go', performance.now() - this.heartAt < 100 ? 'and an extra heart!' : '', 1500); break;
      case 'over': this.over.banner('Out of hearts', 'plain', '', 1500); break;
      default:
    }
  }

  speech(char: CharId, text: string): void {
    if (this.page?.name !== 'hud') return;
    // seen from above, the maze reaches down to the edge of the picture: there the bubble goes beside it
    this.root.dataset.camera = this.save.settings.camera;
    this.over.speech(char, text);
  }

  track(title: string, key: string, bpm: number): void {
    this.over.ticket(title, key, bpm);
  }

  /** A short note at the top, for things without a place of their own: "Sound off". */
  note(text: string, ic: IconName | null = null): void {
    if (this.page?.name === 'settings') return;           // it says so itself
    this.over.note(text, ic);
  }

  pause(): void {
    this.over.clear();
    this.openPause();
    this.deafUntil = performance.now() + DEAF_PAUSE;
  }

  results(r: ResultsInfo): void {
    this.over.clear();
    this.remembered.delete('results');
    // the map opens on the next stage
    if (r.kind === 'clear') this.remembered.delete('stages');
    this.open(resultsPage(this, r));
    this.deafUntil = performance.now() + DEAF_RESULTS;
  }

  // ---------------------------------------------------------------------------------------- the way

  private openTitle(): void {
    this.host.showcase([]);
    // the next game is chosen by whoever opens it
    this.input?.setPlayers(1);
    this.setTheme(this.menuTheme);
    const again = (): void => this.openTitle();
    this.open(titlePage(this, {
      play: (mode) => this.openChars(mode),
      help: () => this.open(this.backTo(helpPage(this, null), again)),
      settings: () => this.open(this.backTo(settingsPage(this), again)),
      credits: () => this.open(this.backTo(creditsPage(this), again)),
    }));
  }

  private openChars(mode: Mode): void {
    // the showcase stands in the bakery
    this.setTheme(THEMES.pastel_bakery);
    this.open(this.backTo(charsPage(this, (chars) => {
      this.save.lastChars = chars;
      storeSave(this.save);
      if (mode === 'endless') {
        this.launch({ mode, chars, stage: 0, theme: 'pastel_bakery' }, () => this.openChars(mode));
        return;
      }
      this.host.showcase([]);
      this.setTheme(this.menuTheme);
      if (mode === 'tour') this.openTour(chars);
      else this.openWorlds(chars);
    }), () => this.openTitle()));
    // the second half of a double press must not choose somebody
    this.deafUntil = performance.now() + DEAF_CHARS;
  }

  private openWorlds(chars: CharId[]): void {
    this.open(this.backTo(worldsPage(this, (theme) => {
      this.launch({ mode: 'cozy', chars, stage: 0, theme }, () => this.openWorlds(chars));
    }), () => this.openChars('cozy')));
  }

  private openTour(chars: CharId[]): void {
    this.open(this.backTo(tourPage(this, chars, (stage) => {
      this.launch({ mode: 'tour', chars, stage, theme: TOUR[stage]!.theme }, () => this.openTour(chars));
    }), () => this.openChars('tour')));
  }

  /** Starts a game; the very first one after a look at the rules. */
  private launch(r: StartRequest, back: () => void): void {
    this.sfx('uiSelect');
    if (this.save.seenHelp) {
      this.host.start(r);
      return;
    }
    this.host.showcase([]);
    this.open(this.backTo(helpPage(this, () => {
      this.save.seenHelp = true;
      storeSave(this.save);
      this.host.start(r);
    }), back));
  }

  private openPause(): void {
    const again = (): void => this.openPause();
    this.open(pausePage(this, this.info, {
      resume: () => {
        this.remembered.delete('pause');
        this.open({ name: 'hud', el: this.display.el });
        this.host.resume();
      },
      help: () => this.open(this.backTo(helpPage(this, null), again)),
      settings: () => this.open(this.backTo(settingsPage(this), again)),
    }));
  }

  private backTo(p: Page, back: () => void): Page {
    p.back = back;
    return p;
  }

  private open(p: Page): void {
    this.page?.leave?.();
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.current = null;
    this.page = p;
    this.root.dataset.screen = p.name;
    this.layer.replaceChildren(p.el);
    if (this.input) this.input.menu = p.name !== 'hud';
    this.showDevice();
    const was = this.remembered.get(p.name);
    const first = this.items().find((el) => el.dataset.item === was) ?? p.first ?? this.items()[0];
    if (first) this.focus(first);
  }

  private setTheme(t: Theme): void {
    this.root.dataset.theme = t.id;
  }

  // ------------------------------------------------------------------------------------ what is done

  nav(a: string, player: number): void {
    const { page } = this;
    if (!page || page.name === 'hud') return;
    // Input already counts player 2 in when she joins, so the character page has to hear of it at any time
    if (performance.now() < this.deafUntil && !(page.name === 'chars' && player === 1)) return;
    this.showDevice();
    const act = this.meaning(a as NavAction, page.name);
    if (page.nav?.(act, player)) return;
    switch (act) {
      case 'up': case 'down': case 'left': case 'right': this.step(act); break;
      case 'ok': this.current?.click(); break;
      case 'back': this.back(); break;
      default:
    }
  }

  back(): void {
    if (!this.page?.back) return;
    this.sfx('uiBack');
    this.page.back();
  }

  /** Start on a pad confirms, except where it closes the pause. Without Input, "pause" may be Escape. */
  private meaning(a: NavAction, screen: ScreenName): NavAction {
    if (a !== 'pause') return a;
    return screen === 'pause' || !this.input ? 'back' : 'ok';
  }

  private items(): HTMLElement[] {
    return [...this.layer.querySelectorAll<HTMLElement>('[data-item]')];
  }

  private itemAt(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element ? target.closest<HTMLElement>('[data-item]') : null;
  }

  private step(to: Step): void {
    const adjust = this.current && (to === 'left' || to === 'right') ? adjusters.get(this.current) : undefined;
    if (adjust) {
      adjust(to === 'left' ? -1 : 1);
      return;
    }
    const items = this.items();
    const next = items[pickNext(items.map((el) => el.getBoundingClientRect()), this.current ? items.indexOf(this.current) : -1, to)];
    if (next) this.move(next);
  }

  private move(el: HTMLElement): void {
    this.sfx('uiMove');
    this.focus(el);
  }

  focus(el: HTMLElement): void {
    this.current?.classList.remove('on');
    this.current = el;
    el.classList.add('on');
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    if (this.page) this.remembered.set(this.page.name, el.dataset.item!);
    this.page?.onFocus?.(el);
  }

  later(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  sfx(name: SfxName, o?: SfxOptions): void {
    const now = performance.now();
    if (now - (this.sounds.get(name) ?? -1e9) < SOUND_GAP) return;
    this.sounds.set(name, now);
    this.host.sfx(name, o);
  }

  private showDevice(): void {
    this.root.dataset.device = typeof this.input?.device(0) === 'number' ? 'pad' : 'keys';
    this.root.dataset.pad = this.input?.padStyle() ?? 'letters';
  }
}
