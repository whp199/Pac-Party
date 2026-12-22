// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Preview of the menus: ui.html?screen=<name>&theme=<id>&players=1|2&save=none|some&real=1
 *
 * screen: title, chars, stages, worlds, help, first, settings, credits, hud, cozy, pause, results, over, endless, art
 * state:  for hud: start, cake, ready, speech, combo, banner (with &text=)
 * `window.press('right ok', player)` presses menu buttons.
 */
import { THEMES } from '../src/core/themes';
import {
  CHAR_IDS, THEME_IDS, type CharId, type Expr, type FriendState, type PlayerState, type SimState, type StageResult, type ThemeId,
} from '../src/core/types';
import { TOUR } from '../src/sim/stages';
import * as art from '../src/ui/art';
import { Input } from '../src/ui/input';
import { freshSave } from '../src/ui/save';
import { Ui, type HudInfo, type ResultsInfo } from '../src/ui/ui';

/** tools/shot.mjs waits for this. */
const page = window as unknown as { __ready: boolean };
page.__ready = false;

const q = new URLSearchParams(location.search);
const screen = q.get('screen') ?? 'title';
const theme = (THEME_IDS.find((t) => t === q.get('theme')) ?? 'pastel_bakery') satisfies ThemeId;
const two = q.get('players') === '2';
const root = document.getElementById('ui')!;
document.body.className = theme;

const HAIR: Record<CharId, [string, string, string]> = {
  gemma: ['#8fd4f5', '#fff3dc', '#2f7fd0'], neon: ['#1c2250', '#141833', '#e060e0'], mini: ['#143a38', '#1a1c22', '#1fae5a'], dipsy: ['#32262a', '#2a56b8', '#9a8f80'],
  kimi: ['#d5d9e6', '#23242c', '#8d93a5'], chonk: ['#f58a2c', '#f0a23a', '#e08a10'], inky: ['#17131f', '#b6abd0', '#8f4fe0'], claude: ['#d97757', '#f3dcc4', '#7a4630'],
};
const drawn = new Map<string, string>();
function portrait(id: CharId, expr: Expr): string {
  const key = id + expr;
  const got = drawn.get(key);
  if (got) return got;
  const [hair, body, eye] = HAIR[id];
  const shut = expr === 'happy' || expr === 'hug' || expr === 'blink';
  const eyes = expr === 'dizzy'
    ? '<path d="M36 50l10 10m0-10l-10 10M74 50l10 10m0-10l-10 10" stroke="#2a1c3a" stroke-width="3.500" stroke-linecap="round"/>'
    : shut ? '<path d="M34 58c3-7 11-7 14 0M72 58c3-7 11-7 14 0" fill="none" stroke="#2a1c3a" stroke-width="3.500" stroke-linecap="round"/>'
      : `<g><ellipse cx="41" cy="56" rx="7" ry="9" fill="${eye}" stroke="#2a1c3a" stroke-width="2.500"/><ellipse cx="79" cy="56" rx="7" ry="9" fill="${eye}" stroke="#2a1c3a" stroke-width="2.500"/><circle cx="43" cy="52" r="2.800" fill="#fff"/><circle cx="81" cy="52" r="2.800" fill="#fff"/></g>`;
  const mouth = shut || expr === 'sparkle' ? '<path d="M53 67c0 11 14 11 14 0z" fill="#d8485a" stroke="#2a1c3a" stroke-width="2.200"/>' : '<path d="M54 69c4 4 8 4 12 0" fill="none" stroke="#2a1c3a" stroke-width="2.500" stroke-linecap="round"/>';
  const ears = id === 'chonk' ? `<path d="M22 34L20 6l24 14zM98 34l2-28-24 14z" fill="${hair}" stroke="#2a1c3a" stroke-width="3"/>` : id === 'dipsy' ? `<circle cx="28" cy="18" r="13" fill="${hair}" stroke="#2a1c3a" stroke-width="3"/><circle cx="92" cy="18" r="13" fill="${hair}" stroke="#2a1c3a" stroke-width="3"/>` : '';
  const split = id === 'mini' ? '<path d="M60 14c26 0 44 18 44 44 0 6-2 14-4 18-3-22-10-34-40-38z" fill="#f2f5f8"/>' : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">${ears}<ellipse cx="44" cy="108" rx="9" ry="6" fill="${body}" stroke="#2a1c3a" stroke-width="3"/><ellipse cx="76" cy="108" rx="9" ry="6" fill="${body}" stroke="#2a1c3a" stroke-width="3"/><circle cx="60" cy="60" r="47" fill="#ffe4d4" stroke="#2a1c3a" stroke-width="3"/><path d="M15 74c26 12 64 12 90 0-6 20-23 33-45 33S21 94 15 74z" fill="${body}"/><path d="M60 13c28 0 47 18 47 45 0 8-2 16-5 20-3-14-8-26-12-34-4 6-9 3-12-4-4 8-10 7-14 0-5 7-14 8-18 0-4 8-12 8-16 2-4 10-9 22-12 36-3-4-5-12-5-20 0-27 19-45 47-45z" fill="${hair}" stroke="#2a1c3a" stroke-width="3" stroke-linejoin="round"/>${split}<path d="M34 28c8-7 18-9 28-8" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".6"/>${eyes}${mouth}<ellipse cx="30" cy="68" rx="6" ry="3.500" fill="#ff9aa8" opacity=".7"/><ellipse cx="90" cy="68" rx="6" ry="3.500" fill="#ff9aa8" opacity=".7"/></svg>`;
  const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  drawn.set(key, url);
  return url;
}

/** &real=1: the stickers of the real models. Slower, and needs WebGL. */
async function stickers(): Promise<(id: CharId, expr: Expr) => string> {
  const [{ WebGLRenderer }, { renderPortrait }] = await Promise.all([import('three'), import('../src/render/chibi/index')]);
  const renderer = new WebGLRenderer({ antialias: true });
  return (id, expr) => {
    const key = id + expr;
    const url = drawn.get(key) ?? renderPortrait(renderer, id, expr, 256);
    drawn.set(key, url);
    return url;
  };
}
const faces = q.get('real') ? await stickers() : portrait;

const save = freshSave();
if (q.get('save') !== 'none') {
  TOUR.slice(0, 6).forEach((s, i) => { save.stars[s.id] = [true, i % 2 === 0, i < 3]; save.best[s.id] = 21450 + i * 3170; });
  save.endlessBest = { score: 128650, mazes: 9, char: 'claude' };
  save.lastChars = two ? ['gemma', 'claude'] : ['claude'];
  save.hugs.claude = 42;
  save.hugs.gemma = 7;
  save.seenHelp = true;
}

const log: string[] = [];
const input = new Input(window);
const ui = new Ui(root, {
  start: (r) => { log.push(`start ${JSON.stringify(r)}`); },
  resume: () => { log.push('resume'); },
  restart: () => { log.push('restart'); },
  next: () => { log.push('next'); },
  quitToTitle: () => { log.push('quitToTitle'); ui.title(); },
  portrait: faces,
  showcase: (ids) => { log.push(`showcase ${ids.join()}`); },
  settings: (s) => { log.push(`settings ${JSON.stringify(s)}`); },
  sfx: (n) => { log.push(`sfx ${n}`); },
  canQuit: true,
  quit: () => { log.push('quit'); },
}, save, input);
input.onNav = (a, p) => ui.nav(a, p);
const press = (keys: string, player = 0): void => { for (const k of keys.split(' ')) ui.nav(k, player); };
Object.assign(window, { ui, input, press, log, save });

const chars: CharId[] = two ? ['gemma', 'claude'] : ['claude'];
const others = CHAR_IDS.filter((c) => !chars.includes(c)).slice(0, 6);
const info: HudInfo = { mode: 'tour', title: 'Frosting Lane', subtitle: `${THEMES[theme].name}, stage 1`, theme: THEMES[theme], chars, friends: others, best: 21450 };
const result: StageResult = { score: 34820, time: 143, hugs: 7, gloomyHugs: 5, bestCombo: 86, partySize: 5, heartsLost: 0, hearts: 3, stars: [true, true, q.get('stars') === '3'] };

function fakeState(kind: string): SimState {
  const lines: CharId[][] = two ? [others.slice(0, 2), others.slice(2, 3)] : [kind === 'start' ? [] : others.slice(0, 3)];
  const players = chars.map((char, index): PlayerState => ({
    index, char, x: 0, y: 0, px: 0, py: 0, dir: 1, moving: true, speed: 5, status: 'run', safe: 0, party: lines[index]!,
    sugar: kind === 'ready' ? 1 : kind === 'start' ? 0 : 0.62, abilityLeft: 0, abilityTotal: 0, sinceBite: 0,
  }));
  const friends = others.map((char): FriendState => ({ char, x: 0, y: 0, px: 0, py: 0, dir: 0, moving: true, status: lines.flat().includes(char) ? 'follow' : 'wander', owner: -1, slot: 0, timer: 0 }));
  const { maze, tuning } = TOUR[0]!;
  return {
    cfg: { mode: 'tour', theme, maze, tuning, players: chars.map((char) => ({ char })), seed: 1, hearts: 3, score: 0 },
    phase: 'play', phaseLeft: 0, time: 20, tick: 0, score: kind === 'start' ? 0 : 12340, hearts: kind === 'start' ? 3 : 2, heartsLost: 0,
    combo: kind === 'combo' || kind === 'cake' ? 38 : 0, comboLeft: 1.1, bestCombo: 0, hugs: 0, gloomyHugs: 0,
    pellets: maze.pellets, pelletsVersion: 0, pelletsLeft: kind === 'start' ? 160 : 62, pelletsTotal: 160,
    cakeLeft: kind === 'cake' ? 4.6 : 0, cakeTotal: 7, cakeHugs: 0, worldSpeed: 1, players, friends, gloomies: [], treats: [], props: [], hug: null,
  };
}

function play(kind: string): void {
  const s = fakeState(kind);
  let last = performance.now();
  const frame = (now: number): void => {
    ui.update(s, (now - last) / 1000);
    last = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  Object.assign(window, { state: s });
}

const ended = (r: ResultsInfo): void => { ui.hud(info); ui.results(r); };

const go: Record<string, () => void> = {
  title: () => ui.title(THEMES[theme]),
  chars: () => { ui.title(THEMES[theme]); press('ok'); if (two) press('ok', 1); },
  stages: () => { ui.title(THEMES[theme]); press('ok ok'); if (two) press('ok', 1); },
  worlds: () => { ui.title(THEMES[theme]); press('down down ok ok'); setTimeout(() => press('right'), 1000); },
  help: () => { ui.title(THEMES[theme]); press('down down down ok'); },
  settings: () => { ui.title(THEMES[theme]); press('down down down right ok down down down'); },
  first: () => { save.seenHelp = false; ui.title(THEMES[theme]); press('down down ok ok'); setTimeout(() => press('ok'), 1000); },
  credits: () => { ui.title(THEMES[theme]); press('down down down down ok'); },
  hud: () => {
    const kind = q.get('state') ?? 'run';
    ui.hud(info);
    play(kind);
    if (kind === 'speech') {
      ui.speech(chars[0]!, 'They are not mean, just gloomy. Hug time!');
      ui.track('Buttercream Bounce', 'F major', 124);
    }
    if (kind === 'banner') {
      const b = q.get('text') ?? 'ready';
      if (b === 'combo') ui.event({ type: 'comboMilestone', player: 0, combo: 50, points: 500 });
      else if (b === 'hug') ui.event({ type: 'groupHug', player: 0, points: 3000 });
      else if (b === 'cake') ui.event({ type: 'cake', player: 0, x: 0, y: 0, seconds: 7 });
      else if (b === 'go') ui.event({ type: 'go' });
      else ui.event({ type: 'ready' });
    }
  },
  cozy: () => { ui.hud({ ...info, mode: 'cozy', title: THEMES[theme].name, subtitle: THEMES[theme].name }); play('ready'); },
  pause: () => { ui.hud(info); ui.pause(); },
  results: () => ended({ kind: 'clear', mode: 'tour', result, title: 'Frosting Lane', newBest: true, best: 34820, chars, hasNext: true, mazes: 0, line: 'Beautifully done, everyone.' }),
  over: () => ended({ kind: 'over', mode: 'tour', result: { ...result, stars: [false, false, false] }, title: 'Frosting Lane', newBest: false, best: 34820, chars, hasNext: false, mazes: 0, line: 'Good run. I learned a few corners. Another try?' }),
  endless: () => ended({ kind: 'over', mode: 'endless', result, title: 'Endless Party', newBest: true, best: 34820, chars, hasNext: false, mazes: 7, line: 'Good run. I learned a few corners. Another try?' }),
  art: () => {
    const kinds = ['shortcake', 'donut_pink', 'donut_choco', 'cupcake', 'matcha_roll', 'macaron_tower', 'berry_tart', 'cinnamon_roll', 'giant_cake'] as const;
    root.innerHTML = `<div style="background:#f7d9ea;height:100%;--ink:#2a2350">${art.logo()}${kinds.map((k) => art.treat(k)).join('')}${(['oomi', 'loopy', 'laggy', 'slop'] as const).map((k) => art.gloomy(k) + art.gloomy(k, true)).join('')}</div>`;
    root.querySelectorAll('svg').forEach((s) => { s.setAttribute('width', s.classList.contains('logo') ? '900' : '90'); });
  },
};
const poll = (): void => { input.poll(); requestAnimationFrame(poll); };
requestAnimationFrame(poll);
go[screen]!();
await document.fonts.ready;
page.__ready = true;
