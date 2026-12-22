// SPDX-License-Identifier: AGPL-3.0-or-later
/** Everything the menus draw themselves: icons, sweets, gloomies, worlds and the logo, as SVG text. */
import type { GloomyKind, ThemeId, TreatKind } from '../core/types';

const INK = 'stroke="var(--ink)" stroke-linejoin="round" stroke-linecap="round"';
const line = (w: number): string => `${INK} stroke-width="${w}"`;
const L = line(2.2);
const SHINE = 'fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".9"';

function star(cx: number, cy: number, R: number, r: number, n = 5): string {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const q = i % 2 ? r : R;
    d += `${i ? 'L' : 'M'}${(cx + q * Math.cos(a)).toFixed(1)} ${(cy + q * Math.sin(a)).toFixed(1)}`;
  }
  return d + 'Z';
}

const HEART = 'M16 27.5C6.5 21 3.5 16.4 3.5 11.8 3.5 7.9 6.4 5 9.9 5c2.6 0 4.8 1.4 6.1 3.7C17.3 6.4 19.5 5 22.1 5c3.5 0 6.4 2.9 6.4 6.8 0 4.6-3 9.2-12.5 15.7z';

function gear(): string {
  let teeth = '';
  for (let i = 0; i < 8; i++) teeth += `<rect x="13" y="2.6" width="6" height="7" rx="2" transform="rotate(${i * 45} 16 16)" fill="#b9c6ff" ${L}/>`;
  return `${teeth}<circle cx="16" cy="16" r="9.4" fill="#b9c6ff" ${L}/><circle cx="16" cy="16" r="9" fill="#b9c6ff"/><circle cx="16" cy="16" r="3.8" fill="#fff" ${L}/>`;
}

const ICONS = {
  heart: `<path d="${HEART}" fill="#ff5f95" ${L}/><path d="M8 12c0-1.900 1-3 2.600-3.300" ${SHINE}/>`,
  heartEmpty: `<path d="${HEART}" fill="rgba(255,255,255,.35)" ${L}/>`,
  star: `<path d="${star(16, 17, 13.4, 7)}" fill="#ffd23f" ${L}/><path d="M12.400 13.500l1.900-3.600" ${SHINE}/>`,
  starEmpty: `<path d="${star(16, 17, 13.4, 7)}" fill="rgba(255,255,255,.35)" ${L}/>`,
  lock: `<path d="M10 14v-4a6 6 0 0112 0v4" fill="none" ${line(5.6)}/><path d="M10 14v-4a6 6 0 0112 0v4" fill="none" stroke="#dfe5f7" stroke-width="2"/><rect x="5.500" y="13.500" width="21" height="14" rx="4.500" fill="#ffd23f" ${L}/><circle cx="16" cy="19" r="2.200" fill="var(--ink)"/><path d="M16 19.500v3.500" ${line(2.4)}/>`,
  /** GitHub's own mark, as its guidelines ask for a link to a project there. */
  github: `<path transform="translate(4 4) scale(1.5)" fill="var(--ink)" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>`,
  tour: `<path d="M5 27c5 1.500 8-1 11-1s6 2.500 11 1" fill="none" ${line(2.4)} stroke-dasharray=".1 4.200"/><path d="M11 24V5" ${line(3)}/><path d="M11.500 5.500c5-3 8 3 14 0-1.500 3.500-1.500 6 0 9-6 3-9-3-14 0z" fill="#ffd23f" ${L}/>`,
  endless: `<path d="M16 16c-3-4.500-5-6-7.500-6a6 6 0 000 12c2.500 0 4.500-1.500 7.500-6s5-6 7.500-6a6 6 0 010 12c-2.500 0-4.500-1.500-7.500-6z" fill="none" ${line(7.4)}/><path d="M16 16c-3-4.500-5-6-7.500-6a6 6 0 000 12c2.500 0 4.500-1.500 7.500-6s5-6 7.500-6a6 6 0 010 12c-2.500 0-4.500-1.500-7.500-6z" fill="none" stroke="#7cc8f2" stroke-width="3.200"/>`,
  cozy: `<path d="M23 14h2.500a4 4 0 010 8H22" fill="none" ${line(5)}/><path d="M23 14h2.500a4 4 0 010 8H22" fill="none" stroke="#fff" stroke-width="1.400"/><path d="M5 12h18v7.500a7 7 0 01-7 7h-4a7 7 0 01-7-7z" fill="#fff" ${L}/><path d="M6.200 15.500h15.600" stroke="#c98a5a" stroke-width="3"/><path d="M10 8.500c-1.500-2 1.500-3 0-5M16.500 8.500c-1.500-2 1.500-3 0-5" fill="none" ${line(2)}/>`,
  help: `<circle cx="16" cy="16" r="12.800" fill="#8fe0c0" ${L}/><path d="M12 12.600c.3-5 8.300-4.800 8.200.2 0 3-4 3-4 6.200" fill="none" ${line(3)}/><circle cx="16.200" cy="23" r="1.900" fill="var(--ink)"/>`,
  settings: gear(),
  credits: `<path d="M7 4.500h15l4 4v19H7z" fill="#fff" ${L}/><path d="M16.500 22c-4-2.700-5.200-4.600-5.200-6.400 0-3 4-3.400 5.200-.8 1.200-2.600 5.200-2.200 5.200.8 0 1.800-1.200 3.700-5.200 6.400z" fill="#ff7db8" ${line(1.6)}/>`,
  quit: `<path d="M7 28V6.500a3 3 0 013-3h12a3 3 0 013 3V28z" fill="#ffb98a" ${L}/><path d="M4 28h24" ${line(2.6)}/><circle cx="20.500" cy="16.500" r="1.900" fill="var(--ink)"/>`,
  play: `<path d="M9 6.500c0-2 2-3 3.700-2L26 13.800c1.600 1 1.600 3.300 0 4.300L12.700 27.500c-1.700 1-3.700 0-3.700-2z" fill="#8fe0a8" ${L}/>`,
  again: `<path d="M25.500 16a9.500 9.500 0 11-3-6.900" fill="none" ${line(6.6)}/><path d="M25.500 16a9.500 9.500 0 11-3-6.900" fill="none" stroke="#ffd23f" stroke-width="2.600" stroke-linecap="round"/><path d="M26.500 3.500v8.500h-8.500z" fill="#ffd23f" ${line(2)}/>`,
  home: `<path d="M5.500 15.500V27h21V15.500" fill="#fff" ${L}/><path d="M3 16L16 4.500 29 16c-1.600 2.700-4.300 2.700-5.800.4-1.500 2.600-4.300 2.600-7.200 0-2.900 2.600-5.700 2.600-7.200 0C7.300 18.700 4.600 18.700 3 16z" fill="#ff9cc8" ${L}/><path d="M13 27v-4.500a3 3 0 016 0V27" fill="#ffcf8a" ${line(2)}/>`,
  next: `<path d="M4 11.500h11V5l13 11-13 11v-6.500H4z" fill="#8fe0a8" ${L}/>`,
  sound: `<path d="M4 12h5.500l7-6v20l-7-6H4z" fill="#7cc8f2" ${L}/><path d="M21 11.500c2.500 2.500 2.500 6.500 0 9M25 8c4.500 4.500 4.500 11.500 0 16" fill="none" ${line(2.6)}/>`,
  mute: `<path d="M4 12h5.500l7-6v20l-7-6H4z" fill="#dfe5f7" ${L}/><path d="M21.500 12.500l7 7M28.500 12.500l-7 7" ${line(2.8)}/>`,
  music: `<path d="M12 23.500V7l14-3v16.500" fill="none" ${line(3)}/><path d="M12 11l14-3" ${line(3)}/><ellipse cx="8.500" cy="24" rx="4.600" ry="3.700" fill="#ff7db8" ${L}/><ellipse cx="22.500" cy="21" rx="4.600" ry="3.700" fill="#ff7db8" ${L}/>`,
  bell: `<path d="M16 4c5.500 0 7.500 4 7.500 9 0 4.500 1.500 6 3 8.500h-21c1.500-2.500 3-4 3-8.500 0-5 2-9 7.500-9z" fill="#ffd23f" ${L}/><path d="M12.800 24.500a3.300 3.300 0 006.400 0" fill="#ffd23f" ${L}/>`,
  picture: `<rect x="3.500" y="5.500" width="25" height="21" rx="4" fill="#cfeeff" ${L}/><path d="M5 23l7-8 5 5 3.500-3.500L27 23v1.500a2 2 0 01-2 2H7a2 2 0 01-2-2z" fill="#8fe0a8" ${line(1.8)}/><circle cx="21.500" cy="11.500" r="2.400" fill="#ffd23f" ${line(1.6)}/>`,
  camera: `<path d="M10.500 9l2-3.500h7l2 3.500H26a3 3 0 013 3v11.500a3 3 0 01-3 3H6a3 3 0 01-3-3V12a3 3 0 013-3z" fill="#c9b6ff" ${L}/><circle cx="16" cy="17.200" r="5.400" fill="#fff" ${L}/><circle cx="16" cy="17.200" r="2.200" fill="var(--ink)"/>`,
  shake: `<rect x="9.500" y="9.500" width="13" height="13" rx="4" transform="rotate(-10 16 16)" fill="#ffb98a" ${L}/><path d="M4.500 11.500c-1.500 3 1 5-.5 8.500M27.500 11.500c1.500 3-1 5 .5 8.500" fill="none" ${line(2.4)}/>`,
  flash: `<path d="M18 3L6.500 18H15l-2 11L25.500 13H17z" fill="#ffd23f" ${L}/>`,
  screen: `<rect x="3.500" y="5" width="25" height="17.500" rx="3.500" fill="#b9c6ff" ${L}/><path d="M9 14.500v-4h4.500M23 13v4h-4.500" fill="none" ${line(2.4)}/><path d="M11 27.500h10" ${line(3)}/>`,
  time: `<circle cx="16" cy="17" r="11.500" fill="#fff" ${L}/><path d="M16 10.500V17l4.500 3" fill="none" ${line(2.6)}/><path d="M12.500 3h7" ${line(3)}/>`,
  hug: `<g transform="translate(-3.500 -1) scale(.82)"><path d="${HEART}" fill="#7cc8f2" ${line(2.6)}/></g><g transform="translate(9.500 6.500) scale(.78)"><path d="${HEART}" fill="#ff7db8" ${line(2.7)}/></g>`,
  combo: `<circle cx="6.500" cy="21.500" r="4" fill="#ffd95a" ${line(2)}/><circle cx="14.500" cy="17" r="5" fill="#ffd95a" ${line(2)}/><circle cx="24" cy="11" r="6" fill="#ffd95a" ${line(2)}/><path d="M21.500 9.500c.4-1.200 1.200-1.900 2.400-2M12.500 15.700c.3-.8.900-1.300 1.700-1.400" ${SHINE} stroke-width="1.800"/>`,
  crown: `<path d="M4.500 24.500L3 10l7 5 6-9.500L22 15l7-5-1.500 14.500z" fill="#ffd23f" ${L}/><circle cx="16" cy="20" r="2" fill="#ff5f95" ${line(1.4)}/>`,
  up: `<path d="M16 26V7M7.500 14.500L16 6l8.500 8.500" fill="none" ${line(4.4)}/>`,
} as const;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName): string {
  return `<svg class="ic" viewBox="0 0 32 32" aria-hidden="true">${ICONS[name]}</svg>`;
}

/** An arrow for key caps; Fredoka has none. */
export const arrow = (turn: number): string => `<svg class="arrow" viewBox="0 0 32 32" aria-hidden="true"><g transform="rotate(${turn} 16 16)">${ICONS.up}</g></svg>`;

/** A paper lace edge for the title card, `rows` scallops long. */
export function lace(rows: number): string {
  let bumps = '';
  let holes = '';
  for (let i = 0; i < rows; i++) {
    bumps += `A18 18 0 0 1 6 ${(i + 1) * 36}`;
    holes += `<circle cx="11" cy="${i * 36 + 18}" r="3.600"/><circle cx="3" cy="${i * 36 + 1}" r="2"/><circle cx="4" cy="${i * 36 + 10}" r="1.600"/><circle cx="4" cy="${i * 36 + 26}" r="1.600"/>`;
  }
  return `<svg class="lace" viewBox="0 0 28 ${rows * 36}" aria-hidden="true"><path d="M-4 0H6${bumps}H-4z" class="lace-paper"/><g class="lace-holes">${holes}</g></svg>`;
}

// ------------------------------------------------------------------------------------------- sweets

const T = line(3);
const sprinkles = (points: readonly (readonly [number, number, number])[]): string => {
  const colors = ['#ffe45c', '#5ecbff', '#8fe0a8', '#fff', '#ff5f95'];
  return points.map(([x, y, a], i) => `<path d="M-2 0h4" transform="translate(${x} ${y}) rotate(${a})" stroke="${colors[i % colors.length]}" stroke-width="2.800" stroke-linecap="round"/>`).join('');
};
const berry = (x: number, y: number, s = 1): string => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 11C-6 7-9 2-8-2-7-6 7-6 8-2 9 2 6 7 0 11z" fill="#ff4d6a" ${T}/><path d="M-6-4l3.500-3L0-5l2.500-2L6-4 0-1.500z" fill="#5cc46a" ${line(2)}/><path d="M-3.500 2v.1M3 1.500v.1M0 5.500v.1" stroke="#ffe08a" stroke-width="2" stroke-linecap="round"/></g>`;
const donut = (icing: string, dough: string): string => `<ellipse cx="32" cy="34" rx="25" ry="23" fill="${dough}" ${T}/><path d="M8.500 31C9 18 19 10.500 32 10.500S55 18 55.500 31c.2 5-3.500 6-5.500 3.500-2 6-7 6.500-9.500 2.500-1.500 5.500-9 6-11 .5-2 5-8.500 4.500-10-1-2.500 3.500-10.500 1.500-11-5.500z" fill="${icing}" ${line(2.4)}/><ellipse cx="32" cy="29" rx="7.500" ry="5.500" fill="#fff6ee" ${T}/>${sprinkles([[17, 24, 40], [24, 17, -20], [36, 16, 60], [45, 22, 10], [47, 31, 80], [20, 32, 100], [41, 33, 30]])}`;
const macaron = (y: number, c: string, w = 19): string => `<path d="M${32 - w} ${y}c0-7 7-10 ${w}-10s${w} 3 ${w} 10z" fill="${c}" ${line(2.6)}/><rect x="${33 - w}" y="${y}" width="${2 * w - 2}" height="5" rx="2.500" fill="#fff6ee" ${line(2.2)}/><path d="M${32 - w} ${y + 5}h${2 * w}c0 5-6 6.500-${w} 6.500S${32 - w} ${y + 10} ${32 - w} ${y + 5}z" fill="${c}" ${line(2.6)}/>`;
const candle = (x: number, y: number): string => `<rect x="${x - 2.5}" y="${y}" width="5" height="11" rx="2" fill="#7cc8f2" ${line(2.2)}/><path d="M${x} ${y - 9}c4 4 3.500 8 0 8s-4-4 0-8z" fill="#ffb02e" ${line(2)}/>`;

const TREATS: Record<TreatKind, string> = {
  shortcake: `<path d="M8 34l40-8 8 7v20a3 3 0 01-3 3H11a3 3 0 01-3-3z" fill="#ffdf9e" ${T}/><path d="M8 41.500h48v6H8z" fill="#fff"/><path d="M12 47c1-5 5-5 6 0M23 47c1-5 5-5 6 0M34 47c1-5 5-5 6 0M45 47c1-5 5-5 6 0" fill="#ff5f7a" stroke="#ff5f7a"/><path d="M8 34C10 24 30 22 46 24c6 .8 10 4 10 9 0 4-4 5-5.500 1.500-1.500 5-6.500 5-8 .5-1.500 6-7.500 6-9 .5-1.500 5-7.500 5-8.500 0-1.500 4-6.500 4.500-7.500 0C15.500 39.500 7 39.500 8 34z" fill="#fff" ${line(2.6)}/>${berry(31, 16, 1.15)}`,
  donut_pink: donut('#ff8fc4', '#f3b566'),
  donut_choco: donut('#7a4a3a', '#f0b26a'),
  cupcake: `<path d="M14 38h36l-5 18a3 3 0 01-3 2H22a3 3 0 01-3-2z" fill="#8fd8f5" ${T}/><path d="M24 40l2.500 16M32 40v16M40 40l-2.500 16" ${line(2)}/><path d="M9 38c-1-7 5-9 8-9-2-6 4-10 8-9 0-5 4-9 9-12 1 5 6 6 6 11 5-1 9 4 7 9 5 0 9 4 8 10-4 4-42 4-46 0z" fill="#ffb3d6" ${T}/><path d="M18 30c8 4 20 4 28-1M25 20.500c5 2.500 10 2.500 15-.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="34" cy="8.500" r="5" fill="#ff4d6a" ${line(2.4)}/>`,
  matcha_roll: `<path d="M24 14h20c9 0 14 9 14 20s-5 20-14 20H24z" fill="#8cc152" ${T}/><circle cx="25" cy="34" r="20" fill="#b5dc7a" ${T}/><path d="M25 34c0-3 5-3 5 1.500 0 5.500-11 6-11-2C19 24 36 23 36 35c0 13-22 12.500-24 0" fill="none" stroke="#fff" stroke-width="4.500" stroke-linecap="round"/><path d="M46 22c3 3 4.500 7 4.500 12" fill="none" stroke="#fff" stroke-width="2.600" stroke-linecap="round" opacity=".7"/>`,
  macaron_tower: `${macaron(47, '#c9a6ff', 21)}${macaron(31, '#8fe0c0', 18)}${macaron(15, '#ff9cc8', 15)}`,
  berry_tart: `<path d="M6 33h52l-6 17c-1 3-3 5-6 5H18c-3 0-5-2-6-5z" fill="#f0b26a" ${T}/><path d="M18 36l3 18M28 36l1 18M37 36l-1 18M46 36l-3 18" ${line(2)}/><path d="M6 33c0-5 8-7 26-7s26 2 26 7-8 6-26 6-26-1-26-6z" fill="#a03a78" ${T}/><g fill="#7a5ad6" ${line(2.4)}><circle cx="20" cy="26" r="7"/><circle cx="44" cy="26" r="7"/><circle cx="32" cy="24" r="8"/><circle cx="26" cy="14.500" r="6.500"/><circle cx="38" cy="14.500" r="6.500"/></g><path d="M29.500 20.500l1-.8M23.500 11.500l1-.8M35.500 11.500l1-.8M17.500 23l1-.8M41.500 23l1-.8" stroke="#fff" stroke-width="2.400" stroke-linecap="round"/>`,
  cinnamon_roll: `<circle cx="32" cy="33" r="24" fill="#e8a860" ${T}/><path d="M32 33c0-4 7-4 7 2 0 7-15 8-15-3 0-13 24-13 24 3 0 18-33 17-33-3" fill="none" stroke="#9a5a2c" stroke-width="4" stroke-linecap="round"/><path d="M12 25C16 14 26 10 34 10.500 45 11 53 18 54 27c-3 3-6 1-7-2-2 5-8 4-9-1-2 6-9 5-10-.5-2 5-7 5-8 .5-2 4-7 4.500-8 1z" fill="#fffaf2" ${line(2.2)} opacity=".96"/>`,
  giant_cake: `<path d="M7 40h50v14a3 3 0 01-3 3H10a3 3 0 01-3-3z" fill="#ffc6df" ${T}/><path d="M16 24h32v16H16z" fill="#fff" ${T}/><path d="M7 40c2-5 48-5 50 0 1 6-5 6-6 2-1.500 6-8 6-9.500 0-1.500 6-8 6-9.500 0-1.500 6-8 6-9.500 0-1.500 6-8 6-9.500 0C12 46 6 46 7 40z" fill="#fff" ${line(2.4)}/><path d="M16 24c2-4 30-4 32 0 1 5-5 5-6 1.500-1.500 5-6.500 5-8 0-1.500 5-6.500 5-8 0-1.500 5-10 4-10-1.500z" fill="#ff8fc4" ${line(2.4)}/>${candle(32, 11)}${berry(19, 18.500, 0.55)}${berry(45, 18.500, 0.55)}`,
};

export function treat(kind: TreatKind): string {
  return `<svg class="treat" viewBox="0 0 64 64" aria-hidden="true">${TREATS[kind]}</svg>`;
}

export const pearl = (): string => `<svg class="pearl" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="11" fill="#ffd34d" ${line(2.4)}/><path d="M8.800 19.500a8 8 0 0013 4.200" fill="none" stroke="#f0a020" stroke-width="3" stroke-linecap="round"/><ellipse cx="12.500" cy="11.800" rx="3.400" ry="2.500" fill="#fff" transform="rotate(-30 12.500 11.800)"/></svg>`;

// ----------------------------------------------------------------------------------------- gloomies

const GLOOMY: Record<GloomyKind, { color: string; shade: string; body: string; extra: string }> = {
  oomi: {
    color: '#ff5d6c', shade: '#d93a52',
    body: 'M32 13c14 0 22 9.500 22 23 0 12-4 19-10 19-4 0-4-3-7-3s-3 3-5 3-2-3-5-3-3 3-7 3c-6 0-10-7-10-19 0-13.500 8-23 22-23z',
    extra: '<path d="M50 9c4-1 5 3 2 4M56 14c4 0 4 4 1 4" fill="none" stroke="#ff5d6c" stroke-width="3" stroke-linecap="round"/>',
  },
  loopy: {
    color: '#ff8fd0', shade: '#e561ae',
    body: 'M32 13c14 0 22 9.500 22 23 0 13-6 19-22 19s-22-6-22-19c0-13.500 8-23 22-23z',
    extra: '<path d="M32 21c0-1.500 2.500-1.500 2.500.8 0 2.800-6 2.800-6-1 0-5.300 9.500-5 9.500.5" fill="none" stroke="#b8347f" stroke-width="2.200" stroke-linecap="round"/>',
  },
  laggy: {
    color: '#4fd8e8', shade: '#25a9bd',
    body: 'M32 15c13 0 21 9 21 21.500C53 49 47 55 32 55s-21-6-21-18.500C11 24 19 15 32 15z',
    extra: '<circle cx="32" cy="5.500" r="4" fill="none" stroke="#dff" stroke-width="2.400"/><path d="M32 1.500a4 4 0 014 4" fill="none" stroke="#1790a6" stroke-width="2.600" stroke-linecap="round"/>',
  },
  slop: {
    color: '#ffb04a', shade: '#e5862a',
    body: 'M32 14c13 0 20 10 21 22 .6 8 5 11 4 16-1 5-7 5-9 1-2 5-8 5-9.500 0-2 5-9 5-11 0-2 5-8 4.500-9.500 0-2.500 4-9 3-9-2s4-8 3.500-15C11 24 19 14 32 14z',
    extra: '',
  },
};

export function gloomy(kind: GloomyKind, shy = false): string {
  const g = GLOOMY[kind];
  const color = shy ? '#b9a8ff' : g.color;
  const shade = shy ? '#8f7be0' : g.shade;
  const face = shy
    ? `<path d="M19 33c2-3.500 6-3.500 8 0M37 33c2-3.500 6-3.500 8 0" fill="none" ${line(3)}/><path d="M27 42c1.500-2 3-2 5 0s3.500 2 5 0" fill="none" ${line(2.4)}/><ellipse cx="17.500" cy="39.500" rx="4.500" ry="2.800" fill="#ff7db8"/><ellipse cx="46.500" cy="39.500" rx="4.500" ry="2.800" fill="#ff7db8"/>`
    : `<circle cx="23" cy="34" r="6.500" fill="#fff" ${line(2.2)}/><circle cx="41" cy="34" r="6.500" fill="#fff" ${line(2.2)}/><path d="M16 33c1-6 11-6.500 13.500-1zM48 33c-1-6-11-6.500-13.500-1z" fill="${shade}" ${line(2.2)}/><circle cx="24.500" cy="36" r="2.500" fill="var(--ink)"/><circle cx="39.500" cy="36" r="2.500" fill="var(--ink)"/><path d="M27 46.500c2.500-3.500 7.500-3.500 10 0" fill="none" ${line(2.6)}/>`;
  return `<svg class="gloomy" viewBox="0 0 64 64" aria-hidden="true"><path d="M15 24L10.500 9.500 25 15zM49 24l4.500-14.500L39 15z" fill="${shade}" ${T}/><path d="${g.body}" fill="${color}" ${T}/><path d="M17 27c2-5 5.500-7.500 10-8.500" ${SHINE} stroke-width="3" opacity=".7"/>${face}${shy ? '' : g.extra}</svg>`;
}

// ------------------------------------------------------------------------------------------- worlds

let ids = 0;

/** Icing: a filled shape from the top edge down to a row of soft drips of different length. */
export function icing(w: number, base: number, depths: readonly number[]): string {
  const step = w / depths.length;
  const f = (n: number): string => n.toFixed(1);
  let d = `M0 0H${w}V${base}`;
  for (let i = depths.length - 1; i >= 0; i--) {
    const x = i * step;
    const mid = x + step / 2;
    const y = base + depths[i]!;
    d += `C${f(x + step * 0.86)} ${base} ${f(mid + step * 0.38)} ${f(y)} ${f(mid)} ${f(y)}S${f(x + step * 0.14)} ${base} ${f(x)} ${base}`;
  }
  return d + 'Z';
}

const DRIPS = [10, 5, 14, 4, 8, 12, 3, 9];
const drip = (x: number, y: number, w: number, fill: string): string => `<path d="${icing(w, 7, DRIPS.slice(0, Math.max(3, Math.round(w / 13))))}" transform="translate(${x} ${y})" fill="${fill}"/>`;

/** One repeat of the icing along the top of a panel, as a CSS mask. */
export const DRIP_TILE = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 40"><path d="${icing(240, 14, [20, 8, 14, 5, 24, 10, 6, 17, 7])}"/></svg>`)}")`;

function bakery(id: string): string {
  const block = (x: number, y: number, w: number, hh: number, side: string, top: string): string => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="6" fill="${side}" ${line(2.4)}/>${drip(x + 1.2, y + 1.2, w - 2.4, top)}`;
  return `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="#8f6ad0"/><stop offset=".55" stop-color="#e59ade"/><stop offset="1" stop-color="#ffc4d4"/></linearGradient><rect width="280" height="150" fill="url(#${id})"/>
    <g fill="#ffe3f0" opacity=".8"><path d="M20 38c4-12 18-12 22-3 10-4 18 2 16 10H14c-1-4 2-7 6-7z"/><path d="M212 26c4-10 16-10 20-2 9-3 15 2 14 8h-38c-1-3 1-6 4-6z"/></g>
    <path d="M0 104h280v46H0z" fill="#fdeee0"/><path d="M0 104h40l-22 46H0zM80 104h40l-6 46H66zM160 104h40l14 46h-48zM240 104h40v46h-18z" fill="#f6b9cf"/>
    ${block(-10, 66, 84, 44, '#f58fbb', '#fff3f7')}${block(206, 60, 90, 50, '#7cc8f2', '#fff')}${block(92, 74, 58, 32, '#7cc8f2', '#fff')}
    <g transform="translate(146 62) scale(1.150)">${TREATS.shortcake}</g>
    <g fill="#ffd34d" ${line(1.8)}><circle cx="28" cy="130" r="5.500"/><circle cx="52" cy="130" r="5.500"/><circle cx="76" cy="130" r="5.500"/><circle cx="100" cy="130" r="5.500"/><circle cx="124" cy="130" r="5.500"/></g>`;
}

function arcade(id: string): string {
  let city = '';
  let x = 0;
  [26, 18, 30, 22, 34, 20, 28, 24, 32, 20, 26].forEach((w, i) => {
    const top = 46 + ((i * 37) % 34);
    city += `<rect x="${x}" y="${top}" width="${w}" height="70" fill="${i % 2 ? '#1a1450' : '#221a66'}"/>`;
    for (let k = 0; k < 4; k++) city += `<rect x="${x + 5 + ((k * 7) % (w - 9))}" y="${top + 8 + k * 9}" width="3.500" height="4" fill="${(i + k) % 3 ? '#ffe45c' : '#48f6ff'}" opacity=".8"/>`;
    x += w;
  });
  const rail = (d: string, c: string): string => `<path d="${d}" fill="none" stroke="${c}" stroke-width="9" opacity=".25" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${c}" stroke-width="3.600" stroke-linecap="round" stroke-linejoin="round"/>`;
  return `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="#05051a"/><stop offset=".6" stop-color="#1b1052"/><stop offset="1" stop-color="#5a22a4"/></linearGradient><rect width="280" height="150" fill="url(#${id})"/>
    <g fill="#fff"><circle cx="30" cy="20" r="1.300"/><circle cx="88" cy="12" r="1"/><circle cx="142" cy="26" r="1.400"/><circle cx="198" cy="14" r="1.100"/><circle cx="252" cy="30" r="1.300"/><circle cx="60" cy="34" r=".9"/></g>${city}
    <path d="M0 104h280v46H0z" fill="#0d1130"/><path d="M0 104h40l-22 46H0zM80 104h40l-6 46H66zM160 104h40l14 46h-48zM240 104h40v46h-18z" fill="#171e54"/>
    ${rail('M-6 82h84v26H-6', '#34e4ff')}${rail('M286 76h-78v34h78', '#ff48cc')}${rail('M106 104V88h54v16', '#ff48cc')}
    <g fill="#ffe45c"><circle cx="28" cy="130" r="5.500"/><circle cx="52" cy="130" r="5.500"/><circle cx="76" cy="130" r="5.500"/><circle cx="100" cy="130" r="5.500"/></g>
    <g transform="translate(140 86) scale(.950)">${TREATS.donut_choco}</g>`;
}

function garden(id: string): string {
  const hedge = (x: number, y: number, w: number, hh: number): string => {
    let bumps = '';
    for (let i = 0; i <= w / 13; i++) bumps += `<circle cx="${x + i * 13}" cy="${y + (i % 2 ? 2 : 0)}" r="9" fill="#4cab74"/>`;
    return `<rect x="${x - 6}" y="${y}" width="${w + 12}" height="${hh}" rx="8" fill="#2a7a58"/>${bumps}<path d="M${x - 2} ${y + 14}q6 7 13 0t13 0 13 0 13 0" fill="none" stroke="#206448" stroke-width="2.400"/>`;
  };
  const lantern = (x: number, y: number): string => `<path d="M${x} 0V${y}" stroke="#16283a" stroke-width="1.600"/><circle cx="${x}" cy="${y + 10}" r="17" fill="#ffae44" opacity=".25"/><rect x="${x - 8}" y="${y}" width="16" height="20" rx="7" fill="#ffd98a" stroke="#16283a" stroke-width="2"/><path d="M${x - 8} ${y + 7}h16M${x - 8} ${y + 13}h16" stroke="#e89a3a" stroke-width="1.600"/>`;
  const petal = (x: number, y: number, a: number): string => `<path d="M0 0c4-4 8-2 9 1-3 3-7 3-9-1z" transform="translate(${x} ${y}) rotate(${a})" fill="#ffc4da"/>`;
  return `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="#0a1430"/><stop offset=".6" stop-color="#25406f"/><stop offset="1" stop-color="#6a88b8"/></linearGradient><rect width="280" height="150" fill="url(#${id})"/>
    <circle cx="206" cy="36" r="32" fill="#fff6d0" opacity=".16"/><circle cx="206" cy="36" r="22" fill="#fff6d0"/><circle cx="199" cy="31" r="4" fill="#efe0a8"/><circle cx="212" cy="43" r="5.500" fill="#efe0a8"/>
    <path d="M0 104h280v46H0z" fill="#6d8286"/><path d="M0 104h40l-22 46H0zM80 104h40l-6 46H66zM160 104h40l14 46h-48zM240 104h40v46h-18z" fill="#5a6f78"/>
    ${hedge(-4, 78, 74, 30)}${hedge(222, 74, 70, 36)}${hedge(104, 86, 40, 20)}${lantern(56, 24)}${lantern(128, 14)}
    <g transform="translate(148 74) scale(1.050)">${TREATS.matcha_roll}</g>
    <g fill="#fff09c" stroke="#16283a" stroke-width="1.600"><circle cx="28" cy="130" r="5.500"/><circle cx="52" cy="130" r="5.500"/><circle cx="76" cy="130" r="5.500"/><circle cx="100" cy="130" r="5.500"/><circle cx="124" cy="130" r="5.500"/></g>
    ${petal(24, 40, 20)}${petal(88, 60, 70)}${petal(160, 52, -20)}${petal(246, 66, 40)}${petal(110, 96, 10)}${petal(236, 128, 60)}`;
}

/** A little picture of a world, for cards. */
export function world(theme: ThemeId): string {
  const id = `sky${++ids}`;
  const draw = { pastel_bakery: bakery, neon_arcade: arcade, tea_garden: garden }[theme];
  return `<svg class="world-pic" viewBox="0 0 280 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${draw(id)}</svg>`;
}

// ---------------------------------------------------------------------------------------------- pad

const SHAPES = {
  A: '<path d="M-5-5L5 5M5-5L-5 5"/>',
  B: '<circle r="5.600"/>',
  X: '<rect x="-5" y="-5" width="10" height="10"/>',
  Y: '<path d="M0-6L6 4.500H-6z"/>',
} as const;

/** The mark of a PlayStation button in the place of A, B, X or Y. */
export const padShape = (name: keyof typeof SHAPES): string => `<svg class="shape" viewBox="-8 -8 16 16" aria-hidden="true">${SHAPES[name]}</svg>`;

export function gamepad(): string {
  const round = (x: number, y: number, t: keyof typeof SHAPES): string => `<circle cx="${x}" cy="${y}" r="10.500" class="pad-${t}" ${line(4)}/><text x="${x}" y="${y + 5}" text-anchor="middle" class="letter">${t}</text><g class="shape" transform="translate(${x} ${y}) scale(.850)">${SHAPES[t]}</g>`;
  return `<svg class="gamepad" viewBox="0 0 240 150" aria-hidden="true">
    <path d="M70 20h100c36 0 50 28 58 66 7 34-2 52-17 52-16 0-24-14-38-30-4-5-9-7-15-7H82c-6 0-11 2-15 7-14 16-22 30-38 30-15 0-24-18-17-52C20 48 34 20 70 20z" fill="#fff" ${line(5)}/>
    <path d="M36 40C48 27 60 27 74 27" fill="none" stroke="#ffe3ee" stroke-width="7" stroke-linecap="round"/>
    <path d="M64 38h14v12h12v14H78v12H64V64H52V50h12z" fill="#ffd23f" ${line(4)}/>
    <circle cx="96" cy="86" r="14" fill="#ffd23f" ${line(4)}/><circle cx="146" cy="86" r="14" fill="#dfe5f7" ${line(4)}/>
    ${round(178, 74, 'A')}${round(198, 56, 'B')}${round(158, 56, 'X')}${round(178, 38, 'Y')}
    <rect x="119" y="42" width="16" height="9" rx="4.500" fill="#c9b6ff" ${line(3.4)}/></svg>`;
}

// --------------------------------------------------------------------------------------------- logo

interface Glyph { c: string; x: number; y: number; turn: number; size: number }

/** Places letters side by side by their widths in Fredoka Bold (per 100 units), each with its own hop. */
function lay(text: string, x: number, y: number, size: number, hops: readonly (readonly [number, number])[]): { glyphs: Glyph[]; end: number } {
  const wide: Record<string, number> = { C: 63.1, h: 56.3, '\u0131': 25.1, b: 55.4, P: 59.5, a: 55.7, c: 50.3, r: 43.2, t: 42.9, y: 57.6, ' ': 37 };
  const glyphs: Glyph[] = [];
  [...text].forEach((c, i) => {
    const w = ((wide[c] ?? 50) * size) / 100;
    const [dy, turn] = hops[i] ?? [0, 0];
    if (c !== ' ') glyphs.push({ c, x: x + w / 2, y: y + dy, turn, size });
    x += w;
  });
  return { glyphs, end: x };
}

const CREAM = icing(660, 44, [26, 10, 34, 8, 22, 40, 12, 28, 6, 36, 14, 24, 8, 38, 12, 30, 10, 26, 42, 9, 24, 14]);

/** "Chibi Pac-Party" as iced biscuits. The c is having the pearl that stands for the hyphen. */
export function logo(): string {
  const n = ++ids;
  const top = lay('Ch\u0131b\u0131', 44, 100, 90, [[0, -7], [-3, 3], [2, -2], [-2, 4], [3, 3]]);
  const big = lay('Pac Party', 28, 226, 128, [[0, -5], [-4, 4], [2, -3], [0, 0], [-3, -4], [3, 4], [-3, -3], [-5, 4], [1, -2]]);
  const text = (g: Glyph): string => `<text x="${g.x.toFixed(1)}" y="${g.y}" font-size="${g.size}" text-anchor="middle" transform="rotate(${g.turn} ${g.x.toFixed(1)} ${g.y - 30})">${g.c}</text>`;
  const small = top.glyphs.map(text).join('');
  const large = big.glyphs.map(text).join('');
  const dots = top.glyphs.filter((g) => g.c === '\u0131');
  const heart = (g: Glyph): string => `<path d="${HEART}" transform="translate(${(g.x - 15).toFixed(1)} ${g.y - 80}) scale(.920)"/>`;
  const hearts = dots.map(heart).join('');
  const bite = big.glyphs[2]!;
  const px = bite.x + 56;
  const py = bite.y - 30;
  const ball = `<circle cx="${px}" cy="${py}" r="17"/>`;
  const shapes = `${small}${large}${hearts}${ball}`;
  return `<svg class="logo" viewBox="8 8 640 280" role="img" aria-label="Chibi Pac-Party">
    <defs>
      <linearGradient id="lp${n}" x2="0" y2="1"><stop stop-color="#ff8cc2"/><stop offset="1" stop-color="#ff5a9f"/></linearGradient>
      <linearGradient id="lb${n}" x2="0" y2="1"><stop stop-color="#8adcff"/><stop offset="1" stop-color="#4bb4f0"/></linearGradient>
      <radialGradient id="lg${n}" cx=".38" cy=".32"><stop stop-color="#fff6c0"/><stop offset=".5" stop-color="#ffd34d"/><stop offset="1" stop-color="#f5a623"/></radialGradient>
      <clipPath id="cs${n}">${small}</clipPath><clipPath id="cl${n}">${large}</clipPath>
    </defs>
    <g class="logo-type">
      <g fill="#2a1c3a" stroke="#2a1c3a" stroke-width="40" stroke-linejoin="round" opacity=".28" transform="translate(0 9)">${shapes}</g>
      <g fill="#fff" stroke="#fff" stroke-width="38" stroke-linejoin="round">${shapes}</g>
      <g fill="#26234f" stroke="#26234f" stroke-width="20" stroke-linejoin="round">${shapes}</g>
      <g fill="url(#lb${n})">${small}</g><g fill="url(#lp${n})">${large}</g>
      <g clip-path="url(#cs${n})"><path d="${CREAM}" transform="translate(20 23) scale(.500 .560)" fill="#2f8fd0" opacity=".55"/><path d="${CREAM}" transform="translate(20 18) scale(.500 .560)" fill="#fffaf4"/></g>
      <g clip-path="url(#cl${n})"><path d="${CREAM}" transform="translate(0 130)" fill="#c92f78" opacity=".55"/><path d="${CREAM}" transform="translate(0 123)" fill="#fffaf4"/></g>
      <g fill="#ff5f95">${hearts}</g>
      <circle cx="${px}" cy="${py}" r="17" fill="url(#lg${n})"/><ellipse cx="${px - 6}" cy="${py - 7}" rx="5" ry="3.600" fill="#fff" transform="rotate(-30 ${px - 6} ${py - 7})"/>
      <g transform="translate(${bite.x - 6} ${bite.y - 47})"><ellipse rx="4.200" ry="6.200" fill="#26234f"/><circle cx="1.300" cy="-2.300" r="1.700" fill="#fff"/></g>
    </g></svg>`;
}
