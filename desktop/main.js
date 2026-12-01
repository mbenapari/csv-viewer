/* Desktop shell for Plain CSV (Electron). The UI is the same index.html the browser version uses;
   this file adds native Open/Save dialogs, opening .csv files from Finder/Explorer, and a menu. */
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const PAGES = new Set(['/index.html', '/csv-core.js']);
const isMac = process.platform === 'darwin';

/* Serve the app from app://plain-csv/ rather than file://, so it gets a proper origin for IndexedDB
   (the backup that survives restarts). Only the two app files are reachable. */
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win = null;
let rendererReady = false;
let quitting = false;
let lastDir = null;          // folder of the last file opened, used as the Save dialog's starting folder
const queued = [];           // files to open once the page has restored its last session

function fileArg(argv) {
  return argv.slice(app.isPackaged ? 1 : 2).find((a) => !a.startsWith('-') && /\.(csv|tsv|txt)$/i.test(a));
}

async function openPath(p) {
  if (!p) return;
  let data;
  try { data = await fs.readFile(p); }
  catch (err) { dialog.showErrorBox('Could not open file', p + '\n\n' + err.message); return; }
  lastDir = path.dirname(p);
  app.addRecentDocument(p);
  const file = { name: path.basename(p), data };
  if (win && rendererReady) {
    win.webContents.send('open-file', file);
    if (win.isMinimized()) win.restore();
    win.focus();
  } else {
    queued.push(file);
    if (!win && app.isReady()) createWindow();
  }
}

async function showOpenDialog() {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    defaultPath: lastDir || undefined,
    filters: [{ name: 'CSV and text', extensions: ['csv', 'tsv', 'txt'] }, { name: 'All files', extensions: ['*'] }],
  });
  if (!r.canceled && r.filePaths[0]) openPath(r.filePaths[0]);
}

function createWindow() {
  rendererReady = false;
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 640, minHeight: 400,
    title: 'Plain CSV',
    backgroundColor: '#f7f7f5',
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL('app://plain-csv/index.html');

  // The page is the whole app: never navigate away (e.g. a file dropped outside the drop zone) or open popups.
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://plain-csv/')) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  let flushed = false;
  // The page only blocks closing when its backup has failed and there are unsaved edits (same as the browser).
  // Electron would cancel silently, so ask.
  win.webContents.on('will-prevent-unload', (e) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Close Anyway', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'You have unsaved edits that could not be backed up.',
      detail: 'Use Save CSV first to keep them.',
    });
    if (choice === 0) e.preventDefault();
    else { quitting = false; flushed = false; }
  });

  // Before closing, let the page write its pending backup so the last few edits aren't lost.
  const w = win;
  let flushing = false;
  w.on('close', (e) => {
    if (flushed || !rendererReady) return;
    e.preventDefault();
    if (flushing) return;
    flushing = true;
    let timer = null;
    const onFlushed = (ev) => { if (ev.sender === w.webContents) done(); };
    const done = () => {
      clearTimeout(timer); ipcMain.removeListener('flushed', onFlushed);
      flushing = false; flushed = true;
      if (!w.isDestroyed()) w.close();
    };
    ipcMain.on('flushed', onFlushed);
    w.webContents.send('flush');
    timer = setTimeout(done, 3000);
  });
  w.on('closed', () => {
    win = null; rendererReady = false;
    if (quitting || !isMac) app.quit();
  });
}

function buildMenu() {
  const send = (ch) => () => { if (win) win.webContents.send(ch); };
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: showOpenDialog },
        ...(isMac ? [{ role: 'recentDocuments', submenu: [{ role: 'clearRecentDocuments' }] }] : []),
        { type: 'separator' },
        { label: 'Save CSV…', accelerator: 'CmdOrCtrl+S', click: send('menu-save') },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    // On macOS, Cmd+Z/C/X/V/A only reach the page through Edit menu items. Keys the page handles itself
    // (grid undo, select all) are cancelled there, so the menu item only acts in text fields and cells being edited.
    ...(isMac ? [{ label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }] : []),
    {
      label: 'View',
      submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'toggleDevTools' }])],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.on('ready', (e) => {
  if (!win || e.sender !== win.webContents) return;
  rendererReady = true;
  while (queued.length) win.webContents.send('open-file', queued.shift());
});

ipcMain.handle('save', async (e, { text, name }) => {
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(lastDir || app.getPath('documents'), name),
    filters: [{ name: 'CSV', extensions: ['csv'] }, { name: 'All files', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePath) return { saved: false };
  try {
    await fs.writeFile(r.filePath, text, 'utf8');
  } catch (err) {
    return { saved: false, error: err.message };
  }
  lastDir = path.dirname(r.filePath);
  app.addRecentDocument(r.filePath);
  return { saved: true, name: path.basename(r.filePath) };
});

// macOS: double-clicking a .csv in Finder or dropping it on the Dock icon. Can fire before the app is ready.
app.on('open-file', (e, p) => { e.preventDefault(); openPath(p); });

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Windows/Linux: opening a .csv while the app is running starts a second instance; hand the file to this one.
  app.on('second-instance', (e, argv) => {
    const p = fileArg(argv);
    if (p) openPath(p);
    else if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(() => {
    protocol.handle('app', (req) => {
      const { host, pathname } = new URL(req.url);
      if (host !== 'plain-csv' || !PAGES.has(pathname)) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(path.join(ROOT, pathname)).toString());
    });
    buildMenu();
    createWindow();
    openPath(fileArg(process.argv));
  });

  app.on('before-quit', () => { quitting = true; });
  app.on('activate', () => { if (!win) createWindow(); });
  app.on('window-all-closed', () => { if (!isMac || quitting) app.quit(); });
}
