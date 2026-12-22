// SPDX-License-Identifier: AGPL-3.0-or-later
// Plays the whole game in headless Chrome and takes pictures on the way.
//
//   node tools/play.mjs <script.json | -> <outdir> [--size 1280x720] [--built]
//
// The script is a list of steps, run in order:
//   {"eval": "js"}            run in the page; `game` is the Game, `S` its current SimState
//   {"key": "Enter"}          press a key (KeyboardEvent.code); {"key": "ArrowUp", "hold": 400} holds it
//   {"wait": 800}             milliseconds
//   {"shot": "name"}          picture <outdir>/name.png
//   {"bot": 5000}             let the simulation's own bot steer for so long
//   {"until": "js", "max": 9000}  wait for a condition
//   {"fps": 2000}             measure frames per second, draw calls and triangles
// --built tests dist-web instead of the sources. Prints console errors; exit code 1 if there were any.
import { createServer, preview } from 'vite';
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); if (i < 0) return null; const v = args[i + 1]; args.splice(i, n === '--built' ? 1 : 2); return n === '--built' ? true : v; };
const [width, height] = (flag('--size') ?? '1280x720').split('x').map(Number);
const built = flag('--built');
const [file, out] = args;
const steps = JSON.parse(fs.readFileSync(file === '-' ? 0 : file, 'utf8'));
fs.mkdirSync(out, { recursive: true });

const cacheDir = path.join(root, 'node_modules/.vite-play-' + process.pid);
const common = { root, logLevel: 'error', configFile: path.join(root, 'vite.config.ts'), cacheDir };
const server = built
  ? await preview({ ...common, preview: { host: '127.0.0.1', port: 0 } })
  : await createServer({ ...common, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
if (!built) await server.listen();
const { port } = server.httpServer.address();
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable',
  headless: true,
  args: ['--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--hide-scrollbars'],
});
let errors = 0;
try {
  const p = await browser.newPage();
  await p.setViewport({ width, height, deviceScaleFactor: 1 });
  p.on('console', (m) => { if (m.type() === 'error') errors++; if (['error', 'warn'].includes(m.type())) console.log(`[${m.type()}] ${m.text()}`); });
  p.on('pageerror', (e) => { errors++; console.log('[pageerror]', e.stack || e.message || e); });
  p.on('requestfailed', (r) => { console.log('[requestfailed]', r.url(), r.failure()?.errorText); });
  p.on('response', (r) => { if (r.status() >= 400) console.log('[http]', r.status(), r.url()); });
  // a real gamepad on this machine must not play along
  await p.evaluateOnNewDocument(() => { navigator.getGamepads = () => []; });
  const started = Date.now();
  await p.goto(`http://127.0.0.1:${port}/index.html?debug`, { waitUntil: 'load', timeout: 30000 });
  await p.waitForFunction('window.game && window.game.world && !document.getElementById("boot")', { timeout: 25000 });
  console.log('booted in', Date.now() - started, 'ms');
  const run = (js) => p.evaluate(`(async()=>{const game=window.game; const S=game.world?.sim.state; return (${js});})()`);
  for (const s of steps) {
    if (s.eval) console.log('eval', JSON.stringify(await run(s.eval)));
    else if (s.key) { await p.keyboard.down(s.key); await new Promise((r) => setTimeout(r, s.hold ?? 60)); await p.keyboard.up(s.key); await new Promise((r) => setTimeout(r, s.after ?? 120)); }
    else if (s.wait) await new Promise((r) => setTimeout(r, s.wait));
    else if (s.bot !== undefined) await p.evaluate((on) => { window.game.autopilot = on; }, true).then(() => new Promise((r) => setTimeout(r, s.bot))).then(() => p.evaluate(() => { window.game.autopilot = false; }));
    else if (s.until) await p.waitForFunction(`(()=>{const game=window.game; const S=game.world?.sim.state; return (${s.until});})()`, { timeout: s.max ?? 10000 }).catch(() => { errors++; console.log('[timeout]', s.until); });
    else if (s.fps) console.log('fps', JSON.stringify(await p.evaluate(async (ms) => {
      const { stage } = window.game; const { info } = stage.renderer; const auto = info.autoReset; info.autoReset = false; info.reset();
      const times = []; let last = performance.now(); const t0 = last; let n = 0;
      await new Promise((done) => { const f = (now) => { times.push(now - last); last = now; n++; if (now - t0 > ms) done(); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
      const r = { fps: +(1000 * n / (last - t0)).toFixed(1), worst: +Math.max(...times.slice(2)).toFixed(1), calls: Math.round(info.render.calls / n), triangles: Math.round(info.render.triangles / n), geometries: info.memory.geometries, textures: info.memory.textures };
      info.autoReset = auto; return r;
    }, s.fps)));
    if (s.shot) { await p.screenshot({ path: path.join(out, `${s.shot}.png`) }); console.log('shot', s.shot, JSON.stringify(await run(`({state:game.state,busy:game.busy,wipe:document.getElementById('wipe').className})`))); }
  }
} finally {
  await browser.close();
  await (built ? new Promise((r) => { server.httpServer.close(r); server.httpServer.closeAllConnections?.(); }) : server.close());
  fs.rmSync(cacheDir, { recursive: true, force: true });
}
console.log(errors ? `${errors} error(s)` : 'no errors');
process.exit(errors ? 1 : 0);
