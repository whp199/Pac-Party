// SPDX-License-Identifier: AGPL-3.0-or-later
/** Owns the state machine: title party, choosing, playing, pausing, results. */
import { AudioEngine } from './audio/index';
import { ROSTER } from './core/roster';
import { THEMES } from './core/themes';
import {
  CHAR_IDS, THEME_IDS, type CharId, type Expr, type PlayerInput, type Quality, type SimEvent, type StageResult, type ThemeId, type TrackId,
} from './core/types';
import { CameraRig } from './render/cameraRig';
import { renderPortrait } from './render/chibi/index';
import { Stage } from './render/stage';
import { Bot } from './sim/bot';
import { TOUR, cozyStage, endlessStage, type StageDef } from './sim/stages';
import { Showcase } from './showcase';
import { Input } from './ui/input';
import { loadSave, storeSave, type SaveData, type Settings } from './ui/save';
import { Ui, type StartRequest } from './ui/ui';
import { World } from './world';

type State = 'title' | 'play' | 'pause' | 'results';

const HEARTS = 3;
/** Seconds without a key in cozy mode before the game plays itself. */
const COZY_IDLE = 12;
const PORTRAIT = 256;
/** Seconds after the start of a maze between which the music's drop should come. */
const DROP_WINDOW = [6, 40] as const;
/** Share of the picture that the title menu covers. */
const TITLE_PANEL = 0.33;
/** Looking for the right picture quality: seconds measured at a time, and in all. */
const WATCH_TIME = 3;
const WATCH_TOTAL = 90;

/** What earlier mazes of an endless party add to the results at its end. */
type Sum = Pick<StageResult, 'hugs' | 'gloomyHugs' | 'bestCombo' | 'time'>;
const NOTHING: Readonly<Sum> = { hugs: 0, gloomyHugs: 0, bestCombo: 0, time: 0 };

interface Session {
  request: StartRequest;
  stage: StageDef;
  /** Endless: mazes cleared so far, and what happened in them. */
  mazes: number;
  sum: Sum;
  seed: number;
}

/** What the desktop shell offers, see electron/preload.cjs. */
interface Desktop {
  quit(): void;
  setFullscreen(on: boolean): void;
  onFullscreen(tell: (on: boolean) => void): void;
  /** Keeps the screen from going dark: a gamepad does not count as activity for the system. */
  awake(on: boolean): void;
}
declare global { interface Window { desktop?: Desktop } }

export class Game {
  state: State = 'title';
  readonly stage: Stage;
  readonly rig: CameraRig;
  readonly audio = new AudioEngine();
  readonly input = new Input(window);
  readonly ui: Ui;
  world: World | null = null;
  private readonly save: SaveData = loadSave();
  private readonly firstRun = !this.save.seenHelp && this.save.lastChars.length === 0;
  private session: Session | null = null;
  private showcase: Showcase | null = null;
  private showcaseOn = false;
  private bots: Bot[] = [];
  private readonly portraits = new Map<string, string>();
  private idle = 0;
  private last = 0;
  private result: { kind: 'clear' | 'over'; result: StageResult; left: number } | null = null;
  private busy = false;
  /** The window does not have the focus. */
  private away = false;
  /** A pad in use was lost when no pause was possible; then it comes with the next maze. */
  private lost = false;
  private awake = false;
  private muted = false;
  /** The volumes last applied, to notice when one is moved. */
  private volumes = '';
  /** The world that was just left. It goes after the next one was drawn, so that shaders both use are kept. */
  private retired: World | null = null;
  /** Finds the picture quality on the very first run: see watchSpeed. */
  private readonly watch = { on: this.firstRun, rest: 1, time: 0, frames: 0, total: 0, before: 0, from: this.save.settings.quality };
  /** Lets the bot steer in any mode: for tests and screenshots. */
  autopilot = false;
  private readonly idleInputs: PlayerInput[] = [{ dir: null, ability: false }, { dir: null, ability: false }];

  constructor(private readonly canvas: HTMLCanvasElement, uiRoot: HTMLElement, private readonly wipeEl: HTMLElement) {
    const { settings } = this.save;
    this.stage = new Stage(canvas, settings.quality);
    this.rig = new CameraRig(this.stage.camera);
    this.ui = new Ui(uiRoot, {
      start: (r) => { void this.start(r); },
      resume: () => this.resume(),
      restart: () => { void this.restart(); },
      next: () => { void this.next(); },
      quitToTitle: () => { void this.toTitle(); },
      portrait: (id, expr) => this.portrait(id, expr),
      showcase: (ids) => this.show(ids.filter((id): id is CharId => id !== null)),
      settings: (s) => this.apply(s),
      sfx: (name, o) => this.audio.sfx(name, o),
      muted: () => this.muted,
      canQuit: window.desktop !== undefined,
      quit: () => window.desktop?.quit(),
    }, this.save, this.input);
    this.audio.onDrop = () => { if (this.state === 'play') this.world?.sim.musicDrop(); };
    this.input.onNav = (a, player) => this.nav(a, player);
    this.input.onLost = () => { this.lost = this.state === 'play' || this.busy; this.stepAway(); };
    this.volumes = this.volumeKey();
    this.setVolumes();

    const wake = (): void => { void this.audio.unlock(); };
    for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, wake, { capture: true });
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('blur', () => { this.away = true; this.stepAway(); });
    window.addEventListener('focus', () => { this.away = false; });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio.suspend(); else this.audio.resume(); });
    window.addEventListener('pagehide', () => { this.keepEndless(); storeSave(this.save); });
    if (window.desktop) {
      window.desktop.onFullscreen((on) => { this.save.settings.fullscreen = on; storeSave(this.save); this.ui.refresh(); });
      if (settings.fullscreen) window.desktop.setFullscreen(true);
    } else {
      settings.fullscreen = false;                // browsers do not allow it without a key press
      document.addEventListener('fullscreenchange', () => {
        this.save.settings.fullscreen = document.fullscreenElement !== null;
        storeSave(this.save);
        this.ui.refresh();
      });
    }
    this.resize();
  }

  async begin(): Promise<void> {
    for (const id of CHAR_IDS) this.portrait(id, 'idle');
    void this.audio.unlock();
    this.openTitle();
    this.last = performance.now();
    this.stage.renderer.setAnimationLoop((now) => this.frame(now));
  }

  // ------------------------------------------------------------------------------------------- frame

  private frame(now: number): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.input.poll();
    const beat = this.audio.beat();
    const { world, rig } = this;

    if (this.showcaseOn && this.showcase) {
      this.showcase.update(dt, beat);
      rig.mode = 'showcase';
      rig.update(dt, this.stage.camera.aspect, this.showcase.focus, 0, null);
    } else if (world) {
      const running = this.state === 'play' || this.state === 'title';
      world.update(dt, running, running ? this.steer(world, dt) : this.idleInputs, beat);
      rig.mode = this.cameraMode();
      rig.update(dt, this.stage.camera.aspect, world.focus, world.hug, world.hugAt);
      if (this.state === 'play') {
        this.ui.update(world.sim.state, dt);
        this.setMood(world);
        this.finish(dt);
      }
    }
    this.stage.render(dt);
    this.retired?.dispose();
    this.retired = null;
    this.watchSpeed(dt);
    if (this.awake !== (this.state === 'play')) window.desktop?.awake(this.awake = this.state === 'play');
  }

  private cameraMode(): CameraRig['mode'] {
    if (this.state === 'title') return 'cinema';
    return this.playsItself() ? 'cinema' : this.save.settings.camera;
  }

  private playsItself(): boolean {
    return this.session?.request.mode === 'cozy' && this.idle > COZY_IDLE;
  }

  private steer(world: World, dt: number): PlayerInput[] {
    const s = world.sim.state;
    const bots = (): PlayerInput[] => s.players.map((_, i) => this.bots[i]!.input(s, i));
    if (this.state === 'title' || this.autopilot) return bots();
    if (this.session?.request.mode === 'cozy') {
      this.idle = this.input.anyActivity() ? 0 : this.idle + dt;
      if (this.playsItself()) return bots();
    }
    return s.players.map((_, i) => this.input.player(i));
  }

  private setMood(world: World): void {
    const s = world.sim.state;
    const thinking = s.players.some((p) => p.char === 'dipsy' && p.abilityLeft > 0);
    this.audio.setMood(thinking ? 'think' : s.cakeLeft > 0 ? 'party' : 'normal');
  }

  /**
   * On the very first run: a computer that cannot keep up gets a simpler picture. If that does not make it
   * faster, the screen itself is slow and the better picture comes back. Ends when the player chooses.
   */
  private watchSpeed(dt: number): void {
    const { watch: w } = this;
    if (!w.on) return;
    if (document.hidden || this.busy || this.showcaseOn || (this.state !== 'title' && this.state !== 'play')) {
      w.rest = 1;                                 // the first moments after a change are never smooth
      w.time = w.frames = 0;
      return;
    }
    if (w.rest > 0) { w.rest -= dt; return; }
    w.frames++;
    w.time += dt;
    if (w.time < WATCH_TIME) return;
    const fps = w.frames / w.time;
    w.total += w.time;
    w.time = w.frames = 0;
    if (w.before > 0 && fps < w.before * 1.08) {
      w.on = false;
      this.setQuality(w.from);
      return;
    }
    w.before = 0;
    const { quality } = this.save.settings;
    if (quality === 'low' || w.total > WATCH_TOTAL) { w.on = false; return; }
    if (fps > 54) return;
    w.before = fps;
    w.from = quality;
    w.rest = 1;
    this.setQuality(quality === 'high' ? 'medium' : 'low');
  }

  private setQuality(q: Quality): void {
    this.save.settings.quality = q;
    storeSave(this.save);
    this.stage.setQuality(q);
    this.world?.setQuality(q);
    if (this.showcase && !this.showcaseOn) { this.showcase.dispose(); this.showcase = null; }
    this.ui.refresh();
  }

  // ------------------------------------------------------------------------------------------ states

  private build(def: StageDef, chars: CharId[], seed: number, carry: { score: number; hearts: number }, mode: StartRequest['mode']): World {
    this.retired?.dispose();
    this.retired = this.world;
    if (this.retired) this.retired.root.visible = false;
    const { save } = this;
    // everyone who is not playing is at the party
    const others = CHAR_IDS.filter((c) => !chars.includes(c));
    const world = new World({
      mode, theme: def.theme, maze: def.maze, tuning: { ...def.tuning, friends: Math.min(def.tuning.friends, others.length) },
      players: chars.map((char) => ({ char })), seed, ...carry,
    }, this.save.settings.quality, {
      audio: this.audio, rig: this.rig,
      get shake() { return save.settings.shake; },
      get flashes() { return save.settings.flashes; },
      speech: (char, text) => this.ui.speech(char, text),
      // only what a player does shakes her pad, not what the bot does
      rumble: (p, strong, ms) => { if (this.state === 'play' && !this.playsItself()) this.input.rumble(p, strong, ms); },
      event: (e) => this.event(e),
    });
    world.camera = this.stage.camera;
    this.world = world;
    this.bots = chars.map((_, i) => new Bot(seed + i));
    this.stage.setTheme(THEMES[def.theme]);
    this.stage.scene.add(world.root);
    this.result = null;
    this.idle = 0;
    this.rig.mode = this.cameraMode();
    this.rig.coverLeft = this.state === 'title' ? TITLE_PANEL : 0;
    this.rig.update(0, this.stage.camera.aspect, world.focus, 0, null);
    this.rig.snap();
    return world;
  }

  /** The title screen is a cozy party that plays itself. */
  private openTitle(): void {
    this.state = 'title';
    this.session = null;
    this.hideShowcase();
    storeSave(this.save);
    const theme = THEME_IDS[Math.floor(Math.random() * THEME_IDS.length)]!;
    const seed = Math.floor(Math.random() * 1e6);
    const star = this.save.lastChars[0] ?? 'gemma';
    const world = this.build(cozyStage(theme, seed), [star], seed, { score: 0, hearts: HEARTS }, 'cozy');
    world.quiet = true;
    this.audio.setMood('normal');
    this.play('title');
    this.ui.title(THEMES[theme]);
  }

  /** An endless party has no other end than the last heart, so whoever leaves early keeps her record. */
  private keepEndless(): void {
    const s = this.session;
    const score = this.world?.sim.state.score ?? 0;
    if (s?.request.mode !== 'endless' || score <= (this.save.endlessBest?.score ?? 0)) return;
    this.save.endlessBest = { score, mazes: s.mazes, char: s.request.chars[0]! };
  }

  private toTitle(): Promise<void> {
    this.keepEndless();
    return this.wipe(() => this.openTitle());
  }

  private start(request: StartRequest): Promise<void> {
    this.save.lastChars = [...request.chars];
    storeSave(this.save);
    const seed = Math.floor(Math.random() * 1e6);
    const stage = request.mode === 'tour' ? TOUR[request.stage]! : request.mode === 'endless' ? endlessStage(0, seed) : cozyStage(request.theme, seed);
    return this.wipe(() => this.open({ request, stage, mazes: 0, sum: NOTHING, seed }, { score: 0, hearts: HEARTS }));
  }

  private open(session: Session, carry: { score: number; hearts: number }): void {
    const { request, stage } = session;
    this.hideShowcase();
    this.session = session;
    this.state = 'play';
    this.input.setPlayers(request.chars.length > 1 ? 2 : 1);
    const world = this.build(stage, request.chars, session.seed + session.mazes * 101, carry, request.mode);
    // every maze gets its drop, and with it the celebration cake, while there is still something to eat
    if (request.mode === 'cozy') this.play('cozy');
    else this.play(world.theme.track, DROP_WINDOW);
    const { friends } = world.sim.state;
    this.ui.hud({
      mode: request.mode,
      title: stage.name,
      subtitle: request.mode === 'tour' ? `${world.theme.name}, stage ${stage.index + 1}` : request.mode === 'endless' ? `Maze ${session.mazes + 1}` : world.theme.name,
      theme: world.theme,
      chars: request.chars,
      friends: friends.map((f) => f.char),
      best: request.mode === 'endless' ? this.save.endlessBest?.score ?? 0 : this.save.best[stage.id] ?? 0,
    });
  }

  private restart(): Promise<void> {
    const s = this.session!;
    this.keepEndless();
    if (s.request.mode === 'tour') return this.wipe(() => this.open({ ...s, seed: s.seed + 1 }, { score: 0, hearts: HEARTS }));
    return this.start(s.request);
  }

  private next(): Promise<void> {
    const s = this.session!;
    const stage = TOUR[TOUR.indexOf(s.stage) + 1];
    if (!stage) return this.toTitle();
    return this.wipe(() => this.open({ ...s, stage, request: { ...s.request, stage: TOUR.indexOf(stage) } }, { score: 0, hearts: HEARTS }));
  }

  pause(): void {
    if (this.state !== 'play' || this.busy || this.result) return;
    this.state = 'pause';
    this.lost = false;
    this.audio.setMood('muffled');
    this.ui.pause();
  }

  /** The window lost the focus, or a pad its battery: nobody should lose a heart for that. */
  private stepAway(): void {
    if (this.state === 'play' && this.session?.request.mode !== 'cozy') this.pause();
  }

  private resume(): void {
    if (this.state !== 'pause') return;
    this.state = 'play';
    this.idle = 0;
    this.audio.setMood('normal');
    this.canvas.focus();
  }

  private event(e: SimEvent): void {
    if (this.state !== 'play') return;
    this.ui.event(e);
    if (e.type === 'clear' || e.type === 'over') this.result = { kind: e.type, result: e.result, left: e.type === 'clear' ? 2.5 : 1.6 };
    if (e.type === 'hugFriend') this.save.hugs[e.friend] = (this.save.hugs[e.friend] ?? 0) + 1;
  }

  /** Waits for the little party at the end, then shows the results or opens the next maze. */
  private finish(dt: number): void {
    if (!this.result) return;
    this.result.left -= dt;
    if (this.result.left > 0 || this.busy) return;
    const { kind } = this.result;
    const s = this.session!;
    // for one stage the sum so far is nothing
    const result: StageResult = { ...this.result.result };
    result.hugs += s.sum.hugs;
    result.gloomyHugs += s.sum.gloomyHugs;
    result.time += s.sum.time;
    result.bestCombo = Math.max(result.bestCombo, s.sum.bestCombo);
    this.result = null;
    if (kind === 'clear' && s.request.mode === 'endless') {
      const mazes = s.mazes + 1;
      void this.wipe(() => this.open({ ...s, mazes, sum: result, stage: endlessStage(mazes, s.seed) }, { score: result.score, hearts: result.hearts }));
      return;
    }
    this.state = 'results';
    this.lost = false;
    const { save } = this;
    let best = 0;
    if (s.request.mode === 'endless') {
      best = save.endlessBest?.score ?? 0;
      if (result.score > best) save.endlessBest = { score: result.score, mazes: s.mazes, char: s.request.chars[0]! };
    } else {
      best = save.best[s.stage.id] ?? 0;
      if (kind === 'clear') {
        if (result.score > best) save.best[s.stage.id] = result.score;
        const had = save.stars[s.stage.id] ?? [false, false, false];
        save.stars[s.stage.id] = [had[0] || result.stars[0], had[1] || result.stars[1], had[2] || result.stars[2]];
      }
    }
    const counted = kind === 'clear' || s.request.mode === 'endless';
    storeSave(save);
    const lines = ROSTER[s.request.chars[0]!].lines[kind];
    this.audio.setMood('muffled');
    this.ui.results({
      kind, mode: s.request.mode, result, title: s.stage.name, newBest: counted && result.score > best, best: Math.max(best, counted ? result.score : 0),
      chars: s.request.chars, hasNext: kind === 'clear' && s.request.mode === 'tour' && TOUR.indexOf(s.stage) < TOUR.length - 1,
      mazes: s.mazes, line: lines[Math.floor(Math.random() * lines.length)]!,
    });
  }

  // ------------------------------------------------------------------------------------------- pieces

  private nav(a: Parameters<NonNullable<Input['onNav']>>[0], player: number): void {
    if ((a as string) === 'mute') {
      this.muted = !this.muted;
      this.setVolumes();
      this.ui.note(this.muted ? 'Sound off' : 'Sound on', this.muted ? 'mute' : null);
      this.ui.refresh();
      return;
    }
    if (a === 'fullscreen') { void this.setFullscreen(!this.save.settings.fullscreen); return; }
    if (this.busy) return;
    if (this.state === 'play') {
      if (a === 'pause') this.pause();
      if (a === 'camera') {
        const { settings } = this.save;
        settings.camera = settings.camera === 'close' ? 'classic' : 'close';
        storeSave(this.save);
        this.ui.refresh();
        this.audio.sfx('uiToggle');
      }
      return;
    }
    this.ui.nav(a, player);
  }

  private apply(s: Settings): void {
    this.save.settings = s;
    storeSave(this.save);
    // who moves a slider wants to hear something
    const volumes = this.volumeKey();
    if (volumes !== this.volumes) this.muted = false;
    this.volumes = volumes;
    this.setVolumes();
    if (s.quality !== this.stage.currentQuality) {
      this.watch.on = false;
      this.setQuality(s.quality);
    }
    this.rig.shakeEnabled = s.shake;
    void this.setFullscreen(s.fullscreen);
  }

  private volumeKey(): string {
    const { master, music, sfx } = this.save.settings;
    return `${master} ${music} ${sfx}`;
  }

  private setVolumes(): void {
    const { master, music, sfx } = this.save.settings;
    this.audio.setVolumes({ master: this.muted ? 0 : master, music, sfx });
  }

  private async setFullscreen(on: boolean): Promise<void> {
    // the window's own full screen, which Escape does not leave
    if (window.desktop) { window.desktop.setFullscreen(on); return; }
    if (on === (document.fullscreenElement !== null)) return;
    try {
      if (on) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch { /* browsers refuse without a key press */ }
  }

  private play(track: TrackId, drop: readonly [number, number] | null = null): void {
    void this.audio.play(track, 1.2, drop).then(() => {
      const now = this.audio.nowPlaying();
      if (now && this.state === 'play') this.ui.track(now.title, now.key, now.bpm);
    });
  }

  private show(ids: CharId[]): void {
    if (ids.length === 0) {
      if (this.showcaseOn) { this.hideShowcase(); if (this.world) { this.world.root.visible = true; this.stage.setTheme(this.world.theme); this.rig.mode = 'cinema'; this.rig.coverLeft = TITLE_PANEL; this.rig.update(0, this.stage.camera.aspect, this.world.focus, 0, null); this.rig.snap(); } }
      return;
    }
    if (!this.showcase) {
      this.showcase = new Showcase(this.save.settings.quality);
      this.stage.scene.add(this.showcase.root);
    }
    this.showcase.show(ids);
    this.rig.coverLeft = ids.length > 1 ? 0 : 0.08;
    if (this.showcaseOn) return;
    this.showcaseOn = true;
    this.showcase.root.visible = true;
    if (this.world) this.world.root.visible = false;
    this.stage.setTheme(THEMES.pastel_bakery);
    this.rig.mode = 'showcase';
    this.rig.update(0, this.stage.camera.aspect, this.showcase.focus, 0, null);
    this.rig.snap();
  }

  private hideShowcase(): void {
    this.showcaseOn = false;
    if (this.showcase) this.showcase.root.visible = false;
  }

  private portrait(id: CharId, expr: Expr): string {
    const key = `${id}:${expr}`;
    let url = this.portraits.get(key);
    if (!url) this.portraits.set(key, url = renderPortrait(this.stage.renderer, id, expr, PORTRAIT));
    return url;
  }

  private resize(): void {
    this.stage.resize(window.innerWidth, window.innerHeight, Math.min(window.devicePixelRatio, 2));
  }

  /** Covers the screen while a maze is built. */
  private async wipe(swap: () => void): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const pause = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
    this.wipeEl.classList.add('on');
    await pause(350);
    try {
      swap();
      await pause(60);
    } finally {
      this.wipeEl.classList.remove('on');
      this.last = performance.now();
      this.busy = false;
      if (this.away || this.lost) this.stepAway();
      this.lost = false;
    }
  }

  // --------------------------------------------------------------------------------------- for tests

  get quality(): Quality { return this.save.settings.quality; }
  openStage(mode: StartRequest['mode'], stage: number, chars: CharId[], theme: ThemeId = 'pastel_bakery'): Promise<void> {
    return this.start({ mode, stage, chars, theme });
  }
}

