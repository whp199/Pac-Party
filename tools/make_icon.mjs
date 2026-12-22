// SPDX-License-Identifier: AGPL-3.0-or-later
// Draws the app icon with the game's own chibi (dev/icon.html) and writes every file that needs it:
// build/icon.png, build/icon.ico, electron/icon.png and public/icon.png.
//
//   node tools/make_icon.mjs [character]
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const id = process.argv[2] ?? 'chonk';
const cacheDir = path.join(root, 'node_modules/.vite-icon-' + process.pid);
const server = await createServer({ root, logLevel: 'error', configFile: path.join(root, 'vite.config.ts'), cacheDir, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
await server.listen();
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable', headless: true, args: ['--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const ICO = [16, 20, 24, 32, 40, 48, 64, 128, 256];
let pics;
try {
  const p = await browser.newPage();
  await p.goto(`http://127.0.0.1:${server.httpServer.address().port}/dev/icon.html?id=${encodeURIComponent(id)}`);
  await p.waitForFunction('window.__ready === true', { timeout: 20000 });
  pics = await p.evaluate(async (sizes) => {
    const out = {};
    const big = new Image(); big.src = window.__png; await big.decode();
    for (const n of sizes) {
      // halving step by step keeps thin outlines
      let from = big; let size = 1024;
      while (size / 2 >= n) {
        size /= 2;
        const c = Object.assign(document.createElement('canvas'), { width: size, height: size });
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, size, size); from = c;
      }
      const c = Object.assign(document.createElement('canvas'), { width: n, height: n });
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(from, 0, 0, n, n);
      let bin = ''; for (const b of g.getImageData(0, 0, n, n).data) bin += String.fromCharCode(b);
      out[n] = { png: c.toDataURL('image/png').split(',')[1], rgba: btoa(bin) };
    }
    return out;
  }, [...ICO, 512]);
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(cacheDir, { recursive: true, force: true });
}

/** 32-bit bitmap as icons want it: header with double height, rows bottom up in BGRA, then an empty mask. */
function bitmap(n) {
  const rgba = Buffer.from(pics[n].rgba, 'base64');
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0); head.writeInt32LE(n, 4); head.writeInt32LE(n * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14);
  const px = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const from = (y * n + x) * 4, to = ((n - 1 - y) * n + x) * 4;
    px[to] = rgba[from + 2]; px[to + 1] = rgba[from + 1]; px[to + 2] = rgba[from]; px[to + 3] = rgba[from + 3];
  }
  return Buffer.concat([head, px, Buffer.alloc(Math.ceil(n / 32) * 4 * n)]);
}
const images = ICO.map((n) => (n === 256 ? Buffer.from(pics[n].png, 'base64') : bitmap(n)));
const dir = Buffer.alloc(6 + 16 * ICO.length);
dir.writeUInt16LE(1, 2); dir.writeUInt16LE(ICO.length, 4);
let at = dir.length;
ICO.forEach((n, i) => {
  const e = 6 + 16 * i;
  dir[e] = dir[e + 1] = n % 256;
  dir.writeUInt16LE(1, e + 4); dir.writeUInt16LE(32, e + 6); dir.writeUInt32LE(images[i].length, e + 8); dir.writeUInt32LE(at, e + 12);
  at += images[i].length;
});
const write = (file, data) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), data); console.log(file, data.length); };
write('build/icon.ico', Buffer.concat([dir, ...images]));
write('build/icon.png', Buffer.from(pics[512].png, 'base64'));
write('electron/icon.png', Buffer.from(pics[256].png, 'base64'));
write('public/icon.png', Buffer.from(pics[128].png, 'base64'));
