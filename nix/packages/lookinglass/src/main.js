const { app, BrowserWindow, dialog, ipcMain, nativeImage, net, session, shell, Menu, Tray } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const nodeNet = require('node:net');
const { spawn } = require('node:child_process');
const http = require('node:http');
const https = require('node:https');
const { parseApps, classify, isLocalUrl, isLoginUrl, withOrigin, toLocal, isFallback } = require('./apps');
const config = require('./config');
const urbit = require('./urbit');
const unchained = require('./unchained');
const service = require('./service');

const listFile = process.env.LOOKINGLASS_APPS || path.join(urbit.dirs().root, 'deskns.md');
// First-run contents of the list.
const seedFile = path.join(__dirname, '../urbitapps.md');
// One persistent session for every window and probe: log in once.
const PARTITION = 'persist:lookinglass';
const TIMEOUT_MS = 5000;
const SOVBUS = process.env.LOOKINGLASS_SOVBUS || 'sovbus';
// Port that Jumpstart and Boot start ships on.
const LAUNCH_PORT = urbit.parsePort(process.env.LOOKINGLASS_HTTP_PORT || '') || 8080;

app.setName('lookinglass');

// Scrollbars stay hidden, in lookinglass and in the Urbit apps it opens.
const HIDE_SCROLLBARS = '* { scrollbar-width: none !important; } *::-webkit-scrollbar { display: none !important; }';

const HELP = `lookinglass - desktop wrapper for Urbit's localhost web apps

Usage:
  lookinglass                        Open the main window (Attach, Jumpstart or Boot)
  lookinglass <app>...               Open these apps in their own windows
  lookinglass --unchained <app>...   Open unchained apps on their own, in the background
  lookinglass --unchained            Stop the unchained session's ship and exit lookinglass
  lookinglass --service              Serve the dashboard at http://localhost:9956/ instead of opening windows
  lookinglass --check                Print the status of every app and exit
  lookinglass --help, -h             Show this help

Unchained apps:
  First right-click an app in the main window and choose "Unchain". Then
  "lookinglass --unchained <app>" opens only that app and returns your terminal;
  lookinglass keeps running in the system tray. If no ship is running or you are
  not logged in, the main window opens first and closes once you are.

Service:
  "lookinglass --service" has no windows: it hosts the same dashboard as a web page, with
  the apps embedded beside a sidebar. It refuses to start if port 9956 is taken, and no
  ship may be started on that port meanwhile. Stop it with "Stop Dashboard" or Ctrl+C.

Files, in ~/.lookinglass:
  deskns.md             your app list
  unchained/<app>.md    one per unchained app
  logs/                 ship logs, and lookinglass.log for background launches`;

const args = process.argv.slice(app.isPackaged ? 1 : 2).filter((a) => !a.startsWith('-'));
const checkOnly = process.argv.includes('--check');
const unchainedMode = process.argv.includes('--unchained');
const serviceMode = process.argv.includes('--service');
const ROOT = urbit.dirs().root;
const windows = new Map(); // app name -> BrowserWindow
let dashboard = null; // the web server while running as a service
let launcher = null;

// The chosen port is remembered for `lookinglass <name>` and --check.
const portFile = () => path.join(app.getPath('userData'), 'port');
let currentPort = null;

function getPort() {
  if (currentPort) return currentPort;
  try { currentPort = urbit.parsePort(fs.readFileSync(portFile(), 'utf8')); } catch { /* first run */ }
  return currentPort || LAUNCH_PORT;
}

// A ship at another address (https://...) instead of a local port; remembered too.
const remoteFile = () => path.join(app.getPath('userData'), 'remote');
let currentRemote;

function getRemote() {
  if (currentRemote === undefined) {
    try { currentRemote = urbit.parseOrigin(fs.readFileSync(remoteFile(), 'utf8')); } catch { currentRemote = null; }
  }
  return currentRemote;
}

// Where the ship in use answers: apps are opened, probed and logged into here.
const getOrigin = () => getRemote() || `http://localhost:${getPort()}`;

// Switching ships closes the windows of the old one.
function switchTo(change) {
  const before = getOrigin();
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  change();
  if (getOrigin() !== before) for (const win of windows.values()) win.close();
}

function setPort(port) {
  switchTo(() => {
    currentPort = port;
    currentRemote = null;
    fs.writeFileSync(portFile(), String(port));
    fs.rmSync(remoteFile(), { force: true });
  });
}

function setRemote(origin) {
  switchTo(() => {
    currentRemote = origin;
    fs.writeFileSync(remoteFile(), origin);
  });
}

// The name of the ship at the current address, or null.
const probeShip = async () => (getRemote() ? (await urbit.probeRemote(getRemote(), 5000)).ship || null : urbit.probeUrbit(getPort()));

function loadApps() {
  config.ensureConfig(listFile, seedFile);
  return withOrigin(parseApps(fs.readFileSync(listFile, 'utf8')), getOrigin());
}

const stealthFile = () => path.join(app.getPath('userData'), 'stealth');
const isStealth = () => fs.existsSync(stealthFile());

// Service mode: the user logs in with their browser, not with Electron's session, so
// probes carry the browser's ship cookies (never to a remote ship or another host).
function probeWithCookie(url, cookie, first = url, hops = 0) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https:') ? https : http;
    const sameHost = new URL(url).origin === new URL(first).origin;
    const request = lib.get(url, { headers: sameHost && cookie ? { cookie } : {}, timeout: TIMEOUT_MS }, (res) => {
      res.resume();
      const code = res.statusCode;
      if (code >= 300 && code < 400 && res.headers.location) {
        const next = new URL(res.headers.location, url).href;
        if (isLoginUrl(next)) return resolve({ state: 'login', code });
        if (isFallback(first, next)) return resolve({ state: 'missing', code });
        if (hops >= 5) return resolve({ state: 'error', code });
        return resolve(probeWithCookie(next, cookie, first, hops + 1));
      }
      resolve({ state: classify(code), code });
    });
    request.on('timeout', () => { request.destroy(); resolve({ state: 'offline' }); });
    request.on('error', () => resolve({ state: 'offline' }));
  });
}

function probe(url) {
  const web = service.requestContext.getStore();
  if (web) return probeWithCookie(url, getRemote() ? '' : service.shipCookie(web.cookie));
  return new Promise((resolve) => {
    const request = net.request({
      url,
      session: session.fromPartition(PARTITION),
      useSessionCookies: true,
      redirect: 'manual',
    });
    let hops = 0;
    let settled = false;
    const done = (state, code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ state, code });
      request.abort();
    };
    const timer = setTimeout(() => done('offline'), TIMEOUT_MS);
    request.on('redirect', (status, _method, redirectUrl) => {
      if (isLoginUrl(redirectUrl)) done('login', status);
      else if (isFallback(url, redirectUrl)) done('missing', status);
      else if (++hops > 5) done('error', status);
      else request.followRedirect();
    });
    request.on('response', (res) => done(classify(res.statusCode), res.statusCode));
    request.on('error', () => done('offline'));
    request.end();
  });
}

const checkAll = (apps) => Promise.all(apps.map(async (a) => ({ ...a, ...(await probe(a.url)) })));

const webPreferences = { partition: PARTITION, contextIsolation: true, sandbox: true };

// Local links stay in the wrapper; everything else goes to the system browser.
function handleLinks(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isLocalUrl(url) || (getRemote() && new URL(url).origin === getRemote())) {
      return { action: 'allow', overrideBrowserWindowOptions: { webPreferences, autoHideMenuBar: false } };
    }
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

const loginWindow = () => [...windows].find(([k]) => typeof k === 'symbol')?.[1];

// Stealth: the launcher is hidden while any app window is open.
const hideIfStealth = () => { if (isStealth()) launcher?.hide(); };

function openApp({ name, url }, { stealth = true } = {}) {
  const existing = windows.get(name) || (!stealth && loginWindow());
  if (existing) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    if (stealth) hideIfStealth();
    return;
  }
  const win = new BrowserWindow({
    width: 1200, height: 800, title: name, autoHideMenuBar: false, webPreferences,
  });
  // The login window is not an app, so Stealth ignores it.
  const key = stealth ? name : Symbol(name);
  windows.set(key, win);
  win.on('closed', () => {
    windows.delete(key);
    if (stealth && ![...windows.keys()].some((k) => typeof k === 'string')) launcher?.show();
  });
  if (stealth) hideIfStealth();
  win.on('page-title-updated', (e) => {
    e.preventDefault();
    win.setTitle(`${name} — lookinglass`);
  });
  win.loadURL(url).catch(() => {}); // Chromium shows its own error page
}

function openLauncher() {
  if (launcher) {
    launcher.show(); // it may be hidden by Stealth
    return launcher.focus();
  }
  launcher = new BrowserWindow({
    width: 720, height: 820, title: 'lookinglass', autoHideMenuBar: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  const win = launcher;
  win.on('close', () => {
    // Closed by the user while still waiting: give up on the unchained launch.
    if (pending?.ownsLauncher) {
      pending = null;
      loginWindow()?.close();
    }
  });
  win.on('closed', () => { launcher = null; closeTerm(); });
  launcher.loadFile(path.join(__dirname, '../dist/index.html'));
}

// `lookinglass docs hawk` opens those windows; no names opens the launcher.
function openRequested(names) {
  if (!names.length) return openLauncher();
  let apps = [];
  try { apps = loadApps(); } catch { return openLauncher(); }
  const found = apps.filter((a) => names.includes(a.name));
  if (!found.length) return openLauncher();
  found.forEach((a) => openApp(a));
}

// ---- Unchained apps ----
let isUnchained = false; // stay resident (with a tray icon) when windows close
let tray = null;
let pending = null; // { names, ownsLauncher, askedLogin } while waiting for a login

// Logged out, Eyre redirects this to /~/login.
async function isLoggedIn() {
  const { state } = await probe(`${getOrigin()}/apps/landscape`);
  return state !== 'login' && state !== 'offline';
}

function openUnchained(name) {
  const url = unchained.readUnchained(ROOT, name);
  if (url) openApp({ name, url: withOrigin([{ url }], getOrigin())[0].url });
}

function trayIcon() {
  const size = 22;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x - 10.5, y - 10.5);
      if (r <= 10 && r >= 6) pixels.fill(255, (y * size + x) * 4, (y * size + x) * 4 + 4);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: size, height: size });
}

function updateTray() {
  if (!isUnchained) return;
  try {
    if (!tray) {
      tray = new Tray(trayIcon());
      tray.setToolTip('lookinglass (unchained)');
      tray.on('click', openLauncher);
    }
    tray.setContextMenu(Menu.buildFromTemplate([
      ...unchained.listUnchained(ROOT).map((name) => ({ label: name, click: () => openUnchained(name) })),
      { type: 'separator' },
      { label: 'Open lookinglass', click: openLauncher },
      { label: 'Quit (ship keeps running)', click: () => app.quit() },
      { label: 'Shackle (stop ship and exit)', click: shackleFromTray },
    ]));
  } catch (err) {
    console.error(`No tray icon: ${err.message}`);
  }
}

async function shackleFromTray() {
  try {
    await unchained.shackle(ROOT, urbit);
    app.quit();
  } catch (err) {
    dialog.showErrorBox('lookinglass', err.message);
  }
}

function leaveUnchained() {
  unchained.clearSession(ROOT);
  isUnchained = false;
  tray?.destroy();
  tray = null;
}

// Opens the pending apps if a ship is up and logged in; otherwise returns what is missing.
async function tryPending() {
  const remote = getRemote();
  const ship = await probeShip();
  if (!ship) return 'ship';
  if (!(await isLoggedIn())) return 'login';
  if (!pending) return null;
  const { names, ownsLauncher } = pending;
  pending = null;
  isUnchained = true;
  unchained.markSession(ROOT, remote ? { remote, ship } : { port: getPort(), ship });
  loginWindow()?.close();
  names.forEach(openUnchained);
  updateTray();
  if (ownsLauncher) launcher?.close();
  return null;
}

async function launchUnchained(names) {
  if (pending) {
    pending.names = [...new Set([...pending.names, ...names])];
    return openLauncher();
  }
  // A launcher that is already open belongs to the user; don't close it later.
  const job = { names, ownsLauncher: !launcher, askedLogin: false };
  pending = job;
  let missing = await tryPending();
  while (pending === job && missing) {
    if (!launcher) openLauncher();
    if (missing === 'login' && !job.askedLogin) {
      job.askedLogin = true;
      openLogin();
    }
    await new Promise((r) => setTimeout(r, 1500));
    if (pending === job) missing = await tryPending();
  }
}

const openLogin = () => openApp({ name: 'login', url: `${getOrigin()}/~/login` }, { stealth: false });

// Errors travel as { error } so the page can show the message as written.
// Each call is reachable from the Electron window (IPC) and, in service mode, from the web page (HTTP).
const handlers = new Map();
const handle = (channel, fn) => {
  const wrapped = async (...a) => {
    try { return await fn(...a); } catch (err) { return { error: err.message }; }
  };
  handlers.set(channel, wrapped);
  ipcMain.handle(channel, (_e, ...a) => wrapped(...a));
};
const viaWeb = () => !!service.requestContext.getStore();

let starting = null; // { child, log, port, error } while a ship is booting

async function startShip(args, name, port, ames = urbit.DEFAULT_AMES_PORT) {
  if (starting && !starting.error) throw new Error('A ship is already starting.');
  if (dashboard && port === service.SERVICE_PORT) {
    throw new Error(`Port ${port} is used by the lookinglass dashboard. Pick another port for the ship.`);
  }
  if (await urbit.portInUse(port)) {
    throw new Error(`Port ${port} is already in use. Use Attach, or shut that ship down first.`);
  }
  const d = urbit.ensureDirs();
  const log = path.join(d.logs, `${name}.log`);
  const job = { log, port, error: null };
  starting = job;
  job.child = urbit.launchTerminal(SOVBUS, args, d, name, log);
  urbit.recordRunning(d.root, name, port, ames, Date.now(), job.child.pid);
  job.child.on('error', (err) => { job.error = `Could not run sovbus: ${err.message}`; });
  job.child.on('exit', (code, signal) => { job.error = `sovbus exited (${signal || `code ${code}`}).`; });
  return { ok: true };
}

handle('ship:attach', async (text) => {
  const port = urbit.parsePort(text);
  if (!port) throw new Error('Enter a port number between 1 and 65535.');
  const ship = await urbit.probeUrbit(port);
  if (!ship) throw new Error(`No Urbit is running on port ${port}. Try another port.`);
  setPort(port);
  return { ship };
});

handle('ship:attachRemote', async (text) => {
  const origin = urbit.parseOrigin(text);
  if (!origin) throw new Error('Enter an address such as https://urbit.example.com.');
  if (isLocalUrl(origin)) throw new Error('That is this machine: use the port field for ships running here.');
  const { ship, error } = await urbit.probeRemote(origin);
  if (error) throw new Error(error);
  setRemote(origin);
  urbit.addRemote(ROOT, { origin, ship });
  return { ship };
});

handle('ship:remotes', () => ({ remotes: urbit.readRemotes(ROOT) }));
handle('ship:forgetRemote', (origin) => { urbit.removeRemote(ROOT, origin); return { ok: true }; });

// Remote ships are left running; this just lets go of the windows and the unchained session.
handle('ship:detach', () => {
  leaveUnchained();
  for (const win of windows.values()) win.close();
  return { ok: true };
});

// Writes an uploaded key to a private temporary file (installKey copies it from there).
function webKeyFile({ filename, content }) {
  const base = path.basename(String(filename || ''));
  if (path.extname(base) !== '.key' || typeof content !== 'string' || content.length > 64 * 1024) {
    throw new Error('Choose a .key file.');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lookinglass-key-'));
  const file = path.join(dir, base);
  fs.writeFileSync(file, content, { mode: 0o600 });
  return file;
}

handle('ship:jumpstart', async (name, keySource, text, amesText) => {
  if (!urbit.isPlanetName(name)) throw new Error('Planet name must look like ~nolrus-binzod.');
  if (viaWeb()) { // the page sends the key's text; a path is only ever trusted from Electron
    if (!keySource || typeof keySource !== 'object') throw new Error('Choose a .key file.');
    keySource = webKeyFile(keySource);
  }
  if (!keySource) throw new Error('Choose a .key file.');
  const port = text ? urbit.parsePort(text) : LAUNCH_PORT;
  const ames = amesText ? urbit.parsePort(amesText) : urbit.DEFAULT_AMES_PORT;
  if (!port || !ames) throw new Error('Enter a port number between 1 and 65535.');
  const d = urbit.ensureDirs();
  if (fs.existsSync(path.join(d.ships, name.slice(1)))) {
    throw new Error(`${name} already has a pier. Use Boot instead.`);
  }
  const key = urbit.installKey(keySource, d);
  return startShip(urbit.jumpstartArgs(port, name, key, ames), name.slice(1), port, ames);
});

handle('ship:boot', (name, text, amesText) => {
  const port = text ? urbit.parsePort(text) : LAUNCH_PORT;
  const ames = amesText ? urbit.parsePort(amesText) : urbit.DEFAULT_AMES_PORT;
  if (!port || !ames) throw new Error('Enter a port number between 1 and 65535.');
  const d = urbit.ensureDirs();
  if (!urbit.listPiers(d.ships).includes(name)) throw new Error(`No pier named ${name}.`);
  return startShip(urbit.bootArgs(port, path.join(d.ships, name), ames), name, port, ames);
});

handle('ship:running', async () => ({ ships: await urbit.runningShips(ROOT) }));

handle('ship:piers', () => ({ dir: urbit.ensureDirs().ships, piers: urbit.listPiers() }));

handle('ship:progress', async () => {
  if (!starting) return { error: 'Nothing is starting.' };
  const output = urbit.tail(starting.log);
  if (starting.error) return { error: starting.error, output, log: starting.log };
  const ship = await urbit.probeUrbit(starting.port, 1500);
  if (!ship) return { output, log: starting.log };
  setPort(starting.port);
  starting = null;
  return { ship };
});

handle('ship:authenticate', openLogin);

// ---- A ship's terminal, embedded in the launcher (see ptyhost.js) ----
let term = null; // socket to the open terminal

function closeTerm() {
  term?.destroy();
  term = null;
}

const sendTerm = (data) => {
  launcher?.webContents.send('term:data', data);
  dashboard?.publish(data);
};

handle('term:open', (ship) => {
  const pier = String(ship).replace(/^~/, '');
  if (!urbit.listPiers().includes(pier)) throw new Error(`No pier named ${pier}.`);
  closeTerm();
  dashboard?.resetBacklog();
  return new Promise((resolve) => {
    const conn = nodeNet.connect(urbit.termSocket(ROOT, pier));
    conn.once('connect', () => { term = conn; resolve({ ok: true }); });
    conn.once('error', () => resolve({
      error: `${ship} has no embedded terminal: it was started headless or outside lookinglass. Shut it down and Boot it again from lookinglass.`,
    }));
    conn.on('data', sendTerm);
    conn.on('close', () => {
      if (term !== conn) return;
      term = null;
      sendTerm(Buffer.from('\r\n[terminal closed]\r\n'));
    });
  });
});
handle('term:close', closeTerm);
ipcMain.on('term:input', (_e, data) => term?.write(data));
handlers.set('term:input', (data) => { term?.write(typeof data === 'string' ? data : ''); });

handle('apps:unchain', (name, url) => {
  unchained.unchain(ROOT, { name, url: toLocal(url, getPort()) }); // stored in localhost form
  updateTray();
  return { command: `lookinglass --unchained ${name}` };
});

handle('unchained:pending', () => ({ names: pending?.names || [] }));

handle('ship:shutdown', async () => {
  if (getRemote()) throw new Error('A remote ship is not shut down from here. Use Detach.');
  const port = getPort();
  const ship = await urbit.probeUrbit(port);
  if (!ship) throw new Error(`No Urbit is running on port ${port}.`);
  if (!viaWeb()) { // the web page asks for confirmation itself
    const { response } = await dialog.showMessageBox(launcher, {
      type: 'warning',
      buttons: ['Cancel', 'Shutdown'],
      defaultId: 0,
      cancelId: 0,
      message: `Shut down ${ship} on port ${port}?`,
    });
    if (response !== 1) return { cancelled: true };
  }
  await urbit.shutdown(port);
  leaveUnchained();
  for (const win of windows.values()) win.close();
  return { ship };
});

handle('apps:add', async (name, input) => {
  if (!config.isAppName(name)) throw new Error('Name may only contain letters, numbers and dashes.');
  const url = config.appUrl(input, getPort()); // the list holds localhost URLs
  if (!url) throw new Error('Enter a path such as /apps/graph-viz.');
  if (loadApps().some((a) => a.name === name)) throw new Error(`An app named ${name} already exists.`);
  const { state, code } = await probe(withOrigin([{ url }], getOrigin())[0].url);
  if (state === 'login') throw new Error('Press Authenticate and log in first: until then Urbit cannot say whether a page exists.');
  if (state === 'offline') throw new Error(`Nothing is answering at ${getRemote() || `port ${getPort()}`}.`);
  if (state !== 'up') throw new Error(`${url} does not exist or is broken (HTTP ${code}).`);
  config.addApp(listFile, { name, url });
  return { ok: true };
});

handle('apps:remove', (name, url) => {
  config.removeApp(listFile, { name, url });
  return { ok: true };
});

const colorsFile = () => path.join(ROOT, 'colors.md');
handle('colors:get', () => ({ mode: config.readColors(colorsFile()) }));
handle('colors:set', (mode) => ({ mode: config.writeColors(colorsFile(), mode) }));

handle('stealth:get', () => ({ on: isStealth() }));
handle('stealth:set', (on) => {
  if (on) {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(stealthFile(), '');
  } else fs.rmSync(stealthFile(), { force: true });
  return { on };
});

async function checkApps() {
  try {
    const [ship, apps] = await Promise.all([probeShip(), checkAll(loadApps())]);
    return { file: listFile, port: getPort(), origin: getOrigin(), remote: !!getRemote(), ship, apps };
  } catch (err) {
    return { file: listFile, apps: [], error: err.message };
  }
}
handlers.set('apps:check', checkApps);
ipcMain.handle('apps:check', () => checkApps());
ipcMain.handle('apps:open', (_e, name) => {
  const found = loadApps().find((a) => a.name === name);
  if (found) openApp(found);
});

// Service mode only: stop serving the dashboard (ships keep running).
handle('service:stop', () => {
  if (!dashboard) throw new Error('Not running as a service.');
  setTimeout(() => { dashboard.close(); app.quit(); }, 200); // lets this reply go out first
  return { ok: true };
});

// Re-run as a detached process, so closing the terminal or pressing Ctrl+C
// there does not take lookinglass and its tray icon with it.
function runInBackground() {
  const { logs } = urbit.ensureDirs();
  const log = fs.openSync(path.join(logs, 'lookinglass.log'), 'a', 0o600);
  spawn(process.execPath, process.argv.slice(1), {
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, LOOKINGLASS_BACKGROUND: '1' },
  }).unref();
  fs.closeSync(log);
  app.exit(0);
}

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(HELP);
  app.exit(0);
} else if (checkOnly) {
  app.whenReady().then(async () => {
    try {
      for (const a of await checkAll(loadApps())) {
        console.log(`${a.state.padEnd(8)} ${String(a.code ?? '-').padEnd(4)} ${a.name.padEnd(12)} ${a.url}`);
      }
      app.exit(0);
    } catch (err) {
      console.error(err.message);
      app.exit(1);
    }
  });
} else if (unchainedMode && !args.length) {
  shackleFromCli();
} else if (unchainedMode && args.some((n) => !unchained.readUnchained(ROOT, n))) {
  const unknown = args.filter((n) => !unchained.readUnchained(ROOT, n));
  console.error(`Not unchained: ${unknown.join(', ')}. Right-click the app in lookinglass and choose Unchain.`);
  app.exit(1);
} else if (unchainedMode && !process.env.LOOKINGLASS_BACKGROUND) {
  runInBackground();
} else if (serviceMode) {
  runService();
} else if (!app.requestSingleInstanceLock({ args, unchained: unchainedMode })) {
  app.quit();
} else {
  const run = (data) => (data.unchained ? launchUnchained(data.args) : openRequested(data.args));
  app.on('second-instance', (_e, _argv, _cwd, data) => (data.quit ? app.quit() : data.service ? null : run(data)));
  app.on('web-contents-created', (_e, contents) => {
    handleLinks(contents);
    contents.on('dom-ready', () => contents.insertCSS(HIDE_SCROLLBARS));
  });
  // No menu bar in any window (its shortcuts keep working), so Alt does nothing.
  app.on('browser-window-created', (_e, win) => win.setMenuBarVisibility(false));
  app.on('window-all-closed', () => { if (!isUnchained) app.quit(); });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'lookinglass', submenu: [
        { label: 'Show launcher', accelerator: 'CmdOrCtrl+L', click: openLauncher },
        { role: 'quit' },
      ] },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]));
    run({ args, unchained: unchainedMode });
  });
}

// `lookinglass --service`: no windows, just the dashboard on a local port.
async function runService() {
  const port = service.SERVICE_PORT;
  const fail = (message) => { console.error(message); app.exit(1); };
  if (await urbit.portInUse(port)) return fail(`Port ${port} is already in use. Free it, then run lookinglass --service again.`);
  if (!app.requestSingleInstanceLock({ args: [], unchained: false, service: true })) {
    return fail('lookinglass is already running. Quit it, then run lookinglass --service again.');
  }
  app.on('second-instance', () => console.error('lookinglass is running as a service; use the dashboard.'));
  dashboard = service.createService({ port, dist: path.join(__dirname, '../dist'), handlers });
  try {
    await dashboard.listen();
  } catch (err) {
    dashboard = null;
    return fail(err.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Free it, then run lookinglass --service again.`
      : `Cannot serve the dashboard: ${err.message}`);
  }
  console.log(`lookinglass dashboard: http://localhost:${port}/  (Stop Dashboard or Ctrl+C to stop)`);
}

// `lookinglass --unchained` on its own: stop the ship and any running lookinglass.
async function shackleFromCli() {
  try {
    if (!(await unchained.shackle(ROOT, urbit))) {
      console.log('Nothing is unchained.');
      return app.exit(0);
    }
    // If another instance holds the lock, this message tells it to quit.
    app.requestSingleInstanceLock({ quit: true });
    console.log('Shackled again, Lookinglass will now Exit.');
    app.exit(0);
  } catch (err) {
    console.error(err.message);
    app.exit(1);
  }
}
