// Claude Token Usage Monitor: the window. The logs are read in a thread (reader.js); the page (page/) only shows what it is given.
// The one thing it ever asks the internet for is Anthropic's public price page, each time it is opened; nothing is sent anywhere.
'use strict';
const { app, BrowserWindow, ipcMain, net, session, Menu, nativeTheme } = require('electron');
const { Worker } = require('worker_threads');
const fs = require('fs');
const os = require('os');
const path = require('path');
const prices = require('./prices.js');

const TEST = process.env.CLAUDE_USAGE_SELFTEST || '';           // the program's own check: no window shown, a report instead
const HOME = path.join(os.homedir(), '.cache', 'claude-usage');
fs.mkdirSync(HOME, { recursive: true });
app.setPath('userData', path.join(HOME, TEST ? 'window-test' : 'window'));
app.setAppUserModelId('ClaudeTokenUsageMonitor');
nativeTheme.themeSource = 'dark';
Menu.setApplicationMenu(null);
const EVERY = 30000;
const file = (n) => path.join(HOME, n);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const writeJson = (f, j) => { try { fs.writeFileSync(`${f}.new`, JSON.stringify(j)); fs.renameSync(`${f}.new`, f); } catch { /* the next time */ } };

let win = null, reader = null, last = null, book = prices.openBook(readJson(file('prices.json'))), priceNote = '';
const tell = (m) => { if (win && !win.isDestroyed()) win.webContents.send('news', m); };
const priceState = () => ({ kind: 'prices', checked: book.checked, changed: book.changed, note: priceNote, known: Object.keys(book.models).length });

function startReader() {
  reader = new Worker(path.join(__dirname, 'reader.js'), { workerData: { cache: file('logs.json'), book } });
  reader.on('message', (m) => { if (m.kind === 'data') last = m; if (m.kind !== 'saved') tell(m); });
  reader.on('error', (e) => { tell({ kind: 'error', text: e.message }); reader = null; });
}
const look = (all) => { if (!reader) startReader(); reader.postMessage({ look: 1, all }); };

async function checkPrices() {
  try {
    const r = await net.fetch(process.env.CLAUDE_USAGE_PRICES && TEST ? process.env.CLAUDE_USAGE_PRICES : prices.PAGE, { signal: AbortSignal.timeout(30000), credentials: 'omit' });
    if (!r.ok) throw new Error(`the page answered ${r.status}`);
    const { book: b, news } = prices.merge(book, prices.readPage(await r.text()));
    book = b; priceNote = '';
    writeJson(file('prices.json'), book);
    if (news && reader) reader.postMessage({ book });
  } catch (e) { priceNote = String((e && e.message) || e); }       // no internet, or the page changed: the prices it has stay
  tell(priceState());
}

function open() {
  const was = readJson(file('window.json')) || {};
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 980, minHeight: 640, ...(TEST ? {} : was.bounds || {}), show: false, backgroundColor: '#0c0e13', title: 'Claude Token Usage Monitor', icon: path.join(__dirname, 'icon.ico'),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0c0e13', symbolColor: '#9aa3b5', height: 38 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, devTools: !app.isPackaged, backgroundThrottling: !TEST, offscreen: !!TEST },
  });
  if (was.max && !TEST) win.maximize();
  const own = process.env.CLAUDE_USAGE_EXE;                        // the one file he starts: what a pinned button opens
  if (own && fs.existsSync(own)) win.setAppDetails({ appId: 'ClaudeTokenUsageMonitor', appIconPath: own, appIconIndex: 0, relaunchCommand: `"${own}"`, relaunchDisplayName: 'Claude Token Usage Monitor' });
  win.once('ready-to-show', () => { if (!TEST) win.show(); });
  win.on('close', () => { if (!TEST) writeJson(file('window.json'), { bounds: win.getNormalBounds(), max: win.isMaximized() }); });
  win.on('focus', () => look());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'page', 'index.html'));
}

if (!TEST && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(async () => {
    // the page itself reaches nothing but its own files
    session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !!d.webContentsId && !/^(file|devtools|data):/.test(d.url) }));
    session.defaultSession.setPermissionRequestHandler((w, p, cb) => cb(false));
    ipcMain.on('ready', () => { tell(priceState()); if (last) tell(last); else look(true); });
    ipcMain.on('refresh', () => look(true));
    open();
    checkPrices();                                                 // at the start only
    setInterval(() => { if (win && !win.isMinimized()) look(); }, EVERY);
    if (TEST) require('./selftest.js')({ app, win, file: TEST, state: () => ({ last, book, priceNote }) });
  });
  app.on('window-all-closed', () => {
    if (!reader || TEST) { app.quit(); return; }
    reader.on('message', (m) => { if (m.kind === 'saved') app.quit(); });   // what it read is kept for the next start
    reader.postMessage({ save: 1 });
    setTimeout(() => app.quit(), 5000);
  });
}
