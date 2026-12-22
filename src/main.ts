// SPDX-License-Identifier: AGPL-3.0-or-later
import { Game } from './game';

const boot = document.getElementById('boot')!;

function fail(message: string): void {
  boot.classList.remove('gone');
  boot.querySelector('i')?.remove();
  boot.querySelector('p')!.textContent = message;
}

async function start(): Promise<void> {
  // letters drawn into textures need the font before the first word pops up
  await Promise.race([
    Promise.all(['600 32px Fredoka', '700 32px Fredoka'].map((f) => document.fonts.load(f, 'YUM! +500'))),
    new Promise((r) => setTimeout(r, 1500)),
  ]).catch(() => undefined);
  const game = new Game(document.getElementById('view') as HTMLCanvasElement, document.getElementById('ui')!, document.getElementById('wipe')!);
  if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { game });
  await game.begin();
  boot.classList.add('gone');
  setTimeout(() => boot.remove(), 600);
}

start().catch((e: unknown) => {
  console.error(e);
  fail(e instanceof Error && /webgl/i.test(e.message)
    ? 'The party needs 3D graphics (WebGL 2), and this computer did not offer any.\nUpdating the graphics driver usually helps.'
    : 'Something fell off the cake stand while starting.\n' + (e instanceof Error ? e.message : String(e)));
});
