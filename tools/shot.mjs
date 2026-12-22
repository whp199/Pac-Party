// SPDX-License-Identifier: AGPL-3.0-or-later
// Screenshots of a page in headless Chrome with WebGL, and its console errors.
//
//   node tools/shot.mjs <page> <out.png> [--size 1280x720] [--wait 1500] [--eval "js"] [--frames N --every MS]
//
// <page> is a path under the project ("dev/chibi.html?id=gemma") served by a private Vite server on a
// free port, or a full http URL. The page may set `window.__ready = true` when it has drawn; the tool
// waits for that (up to 20 s) if the page declares `window.__ready = false` first. --eval runs after
// that, and its result is printed. With --frames the files are named out-0.png, out-1.png ...
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const pos = [];
const opt = { size: '1280x720', wait: '600', eval: '', frames: '1', every: '400' };
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i];
  else pos.push(args[i]);
}
const [page, out] = pos;
if (!page || !out) { console.error('usage: node tools/shot.mjs <page> <out.png> [--size WxH] [--wait ms] [--eval js]'); process.exit(2); }
const [width, height] = opt.size.split('x').map(Number);

let server = null;
let url = page;
if (!/^https?:/.test(page)) {
  server = await createServer({ root, logLevel: 'error', configFile: path.join(root, 'vite.config.ts'), server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, cacheDir: path.join(root, 'node_modules/.vite-shot-' + process.pid) });
  await server.listen();
  url = `http://127.0.0.1:${server.httpServer.address().port}/${page.replace(/^\//, '')}`;
}
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable',
  headless: true,
  args: ['--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--hide-scrollbars'],
});
let failed = false;
try {
  const p = await browser.newPage();
  await p.setViewport({ width, height, deviceScaleFactor: 1 });
  p.on('console', (m) => { if (['error', 'warn', 'log'].includes(m.type())) console.log(`[${m.type()}] ${m.text()}`); });
  p.on('pageerror', (e) => { failed = true; console.log('[pageerror]', e.stack || e.message || e); });
  p.on('requestfailed', (r) => console.log('[requestfailed]', r.url(), r.failure()?.errorText));
  await p.goto(url, { waitUntil: 'load', timeout: 30000 });
  await p.waitForFunction('window.__ready === undefined || window.__ready === true', { timeout: 20000 }).catch(() => { failed = true; console.log('[timeout] window.__ready never became true'); });
  await new Promise((r) => setTimeout(r, Number(opt.wait)));
  if (opt.eval) console.log('[eval]', JSON.stringify(await p.evaluate(opt.eval)));
  const n = Number(opt.frames);
  for (let i = 0; i < n; i++) {
    if (i) await new Promise((r) => setTimeout(r, Number(opt.every)));
    const file = n > 1 ? out.replace(/\.png$/, `-${i}.png`) : out;
    await p.screenshot({ path: file });
    console.log('wrote', file);
  }
} finally {
  await browser.close();
  await server?.close();
  if (server) (await import('node:fs')).rmSync(path.join(root, 'node_modules/.vite-shot-' + process.pid), { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
