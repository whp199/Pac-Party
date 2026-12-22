// SPDX-License-Identifier: AGPL-3.0-or-later
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  quit: () => window.close(),
  awake: (on) => ipcRenderer.send('awake', on === true),
  setFullscreen: (on) => ipcRenderer.send('fullscreen', on === true),
  onFullscreen: (tell) => { ipcRenderer.on('fullscreen', (_e, on) => tell(on === true)); },
});
