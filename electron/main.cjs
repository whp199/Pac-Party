// SPDX-License-Identifier: AGPL-3.0-or-later
// Desktop shell: one window that shows the built game from a private app:// address.
const { app, BrowserWindow, protocol, net, shell, session, ipcMain, powerSaveBlocker } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const WEB = path.join(__dirname, '..', 'dist-web');
const ORIGIN = 'app://game';

// A real origin (unlike file://) lets the game fetch its music and keep its saved games.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Laptops with two graphics cards should use the fast one.
app.commandLine.appendSwitch('force_high_performance_gpu');
// Chromium refuses WebGL on drivers it does not trust and on computers without a graphics card. The game shows
// nothing but its own files, so it may try them: slow is better than an error message.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 800,
    minHeight: 500,
    useContentSize: true,
    backgroundColor: '#ffc4d4',
    title: 'Chibi Pac-Party',
    icon: process.platform === 'linux' ? path.join(__dirname, 'icon.png') : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: true,
      spellcheck: false,
    },
  });
  win.removeMenu();
  win.once('ready-to-show', () => win.show());
  win.on('page-title-updated', (e) => e.preventDefault());
  for (const [event, on] of [['enter-full-screen', true], ['leave-full-screen', false]]) win.on(event, () => win.webContents.send('fullscreen', on));
  win.on('closed', () => { win = null; });

  // Nothing but the game is ever shown in this window; links to the outside open in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`${ORIGIN}/`)) e.preventDefault(); });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12' && !app.isPackaged) win.webContents.toggleDevTools();
  });
  void win.loadURL(`${ORIGIN}/index.html`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    protocol.handle('app', (request) => {
      const { host, pathname } = new URL(request.url);
      const file = path.normalize(path.join(WEB, decodeURIComponent(pathname)));
      if (host !== 'game' || !file.startsWith(WEB + path.sep)) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });
    session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'fullscreen' || permission === 'pointerLock'));
    ipcMain.on('fullscreen', (e, on) => { if (win && e.sender === win.webContents) win.setFullScreen(on === true); });
    // a gamepad does not count as activity, and Cozy Party is there to be watched
    let blocker = null;
    ipcMain.on('awake', (e, on) => {
      if (!win || e.sender !== win.webContents || on === (blocker !== null)) return;
      if (on) blocker = powerSaveBlocker.start('prevent-display-sleep');
      else { powerSaveBlocker.stop(blocker); blocker = null; }
    });
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}
