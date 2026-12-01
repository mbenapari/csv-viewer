/* Bridge between the page and the desktop shell. The page checks for window.plainCsv; in a browser it is absent. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('plainCsv', {
  /** Called with {name, data: Uint8Array} when a file is opened from the menu, Finder/Explorer or the Dock. */
  onOpenFile: (fn) => ipcRenderer.on('open-file', (e, f) => fn(f)),
  /** Called when File > Save CSV is chosen. */
  onSaveRequest: (fn) => ipcRenderer.on('menu-save', () => fn()),
  /** Called before the window closes; fn returns a promise that resolves once the backup is written. */
  onFlush: (fn) => ipcRenderer.on('flush', async () => {
    try { await fn(); } finally { ipcRenderer.send('flushed'); }
  }),
  /** Shows a native Save dialog and writes text there. Resolves to {saved, name?, error?}. */
  save: (text, name) => ipcRenderer.invoke('save', { text, name }),
  /** The page has restored its last session and can receive files. */
  ready: () => ipcRenderer.send('ready'),
});
