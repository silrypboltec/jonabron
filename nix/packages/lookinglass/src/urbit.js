// Everything that touches ships. No Electron imports, so plain node can test it.
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const dirs = (home = os.homedir()) => {
  const root = path.join(home, '.lookinglass');
  return {
    root,
    keys: path.join(root, 'keys'),
    ships: path.join(root, 'ships'),
    logs: path.join(root, 'logs'),
  };
};

function ensureDirs(d = dirs()) {
  for (const dir of [d.root, d.keys, d.ships, d.logs]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return d;
}

// ~ + two three-letter syllables, dash, two more: ~nolrus-binzod
const isPlanetName = (name) => /^~[a-z]{6}-[a-z]{6}$/.test(name);

function parsePort(text) {
  const t = String(text).trim();
  const port = /^\d+$/.test(t) ? Number(t) : 0;
  return port >= 1 && port <= 65535 ? port : null;
}

// Resolves to the ship name if an Urbit answers on the port, else null.
function probeUrbit(port, timeout = 4000) {
  return new Promise((resolve) => {
    const req = http.get({ host: 'localhost', port, path: '/~/host', timeout, agent: false }, (res) => {
      let body = '';
      res.on('data', (c) => { if (body.length < 200) body += c; });
      res.on('end', () => {
        const isUrbit = /^urbit\//.test(res.headers.server || '');
        resolve(isUrbit && body.trim().startsWith('~') ? body.trim() : null);
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

const portInUse = (port) => new Promise((resolve) => {
  const socket = net.connect({ host: 'localhost', port });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

// ---- Ships at another address (hosted, on the LAN, ...) ----

// "urbit.example.com" or "https://urbit.example.com/" -> "https://urbit.example.com"; null if unusable.
function parseOrigin(text) {
  let t = String(text).trim();
  if (!t) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = `https://${t}`;
  try {
    const u = new URL(t);
    if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password) return null;
    return u.origin;
  } catch { return null; }
}

// Behind a proxy the Server header may be rewritten, so go by the answer alone: a bare @p.
const SHIP_NAME = /^~[a-z]+(?:-{1,2}[a-z]+)*$/;

// Resolves { ship } if an Urbit answers at the origin, else { error } saying why.
function probeRemote(origin, timeout = 8000) {
  const client = origin.startsWith('https:') ? https : http;
  return new Promise((resolve) => {
    const req = client.get(`${origin}/~/host`, { timeout, agent: false }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) {
        res.resume();
        return resolve({ error: `${origin} redirects to ${res.headers.location || 'another address'}. Use that address instead.` });
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 200) body += c; });
      res.on('end', () => {
        const text = body.trim();
        resolve(res.statusCode === 200 && SHIP_NAME.test(text)
          ? { ship: text }
          : { error: `${origin} does not look like an Urbit ship (HTTP ${res.statusCode}).` });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', (err) => resolve({ error: `Cannot reach ${origin}: ${err.message}` }));
  });
}

// Remembered addresses: [{ origin, ship }] in <root>/remotes.json.
const remotesFile = (root) => path.join(root, 'remotes.json');

function readRemotes(root) {
  try {
    const list = JSON.parse(fs.readFileSync(remotesFile(root), 'utf8'));
    return Array.isArray(list) ? list.filter((r) => r && parseOrigin(r.origin) === r.origin) : [];
  } catch { return []; }
}

function writeRemotes(root, list) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  fs.writeFileSync(remotesFile(root), `${JSON.stringify(list, null, 1)}\n`);
}

function addRemote(root, { origin, ship }) {
  writeRemotes(root, [...readRemotes(root).filter((r) => r.origin !== origin), { origin, ship }]);
}

const removeRemote = (root, origin) => writeRemotes(root, readRemotes(root).filter((r) => r.origin !== origin));

// Linux only: port -> listening socket inode -> process holding that socket.
function findListenerPid(port) {
  const hex = port.toString(16).toUpperCase().padStart(4, '0');
  const sockets = new Set();
  for (const table of ['/proc/net/tcp', '/proc/net/tcp6']) {
    let text = '';
    try { text = fs.readFileSync(table, 'utf8'); } catch { continue; }
    for (const line of text.split('\n').slice(1)) {
      const f = line.trim().split(/\s+/);
      if (f[3] === '0A' && f[1].endsWith(`:${hex}`)) sockets.add(`socket:[${f[9]}]`);
    }
  }
  if (!sockets.size) return null;
  for (const pid of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
    try {
      for (const fd of fs.readdirSync(`/proc/${pid}/fd`)) {
        if (sockets.has(fs.readlinkSync(`/proc/${pid}/fd/${fd}`))) return Number(pid);
      }
    } catch { /* other users' processes, or already gone */ }
  }
  return null;
}

const isAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// SIGTERM to the process that owns the HTTP port makes the ship save and exit.
// (The pid in .vere.lock is the worker, which ignores it.)
async function shutdown(port, timeout = 60000) {
  const pid = findListenerPid(port);
  if (!pid) throw new Error(`No process of yours is listening on port ${port}.`);
  const argv0 = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[0];
  if (!/sovbus|vere|urbit/.test(path.basename(argv0))) {
    throw new Error(`The process on port ${port} (${path.basename(argv0)}) is not an Urbit; leaving it alone.`);
  }
  process.kill(pid, 'SIGTERM');
  for (const end = Date.now() + timeout; Date.now() < end; await sleep(500)) {
    if (!isAlive(pid)) return;
  }
  throw new Error(`The ship (pid ${pid}) is still running after ${timeout / 1000}s.`);
}

function listPiers(shipsDir = dirs().ships) {
  let names = [];
  try { names = fs.readdirSync(shipsDir); } catch { return []; }
  return names.filter((n) => fs.existsSync(path.join(shipsDir, n, '.urb'))).sort();
}

// Ships started by lookinglass: { "<pier>": { port, ames, started, pid } }, kept in <root>/running.json.
// (Older files stored just the port.)
const runningFile = (root) => path.join(root, 'running.json');

function readRunning(root) {
  try {
    const data = JSON.parse(fs.readFileSync(runningFile(root), 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).map(([pier, v]) => [pier, v && typeof v === 'object' ? v : { port: v }]));
  } catch { return {}; }
}

// pid is the ship's terminal host: while it lives the ship is still booting or running.
function recordRunning(root, pier, port, ames = DEFAULT_AMES_PORT, started = Date.now(), pid) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const entry = { port, ames, started, pid };
  fs.writeFileSync(runningFile(root), `${JSON.stringify({ ...readRunning(root), [pier]: entry })}\n`);
}

// Recorded ships that answer on their port right now. A ship that is silent
// (still booting, or busy) is only left out of the list for now; it is forgotten
// only once its process is gone.
async function runningShips(root, probe = probeUrbit) {
  const recorded = readRunning(root);
  const dead = [];
  const found = (await Promise.all(Object.entries(recorded).map(async ([pier, entry]) => {
    const { port, ames, started, pid } = entry;
    const ship = parsePort(port) && (await probe(port, 3000));
    if (ship) return { name: ship, pier, port, ames, started };
    if (pid && !isAlive(pid)) dead.push([pier, pid]);
    return null;
  }))).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  if (dead.length) {
    // Re-read: a ship may have been recorded while we were probing.
    const now = readRunning(root);
    for (const [pier, pid] of dead) if (now[pier]?.pid === pid) delete now[pier];
    try { fs.writeFileSync(runningFile(root), `${JSON.stringify(now)}\n`); } catch { /* read-only: harmless */ }
  }
  return found;
}

function installKey(source, d = dirs()) {
  if (path.extname(source) !== '.key') throw new Error('The key file must end in .key');
  ensureDirs(d);
  const dest = path.join(d.keys, path.basename(source));
  if (path.resolve(source) !== dest) fs.copyFileSync(source, dest);
  fs.chmodSync(dest, 0o600);
  return dest;
}

// Ships run on a pseudo-terminal (see launchTerminal), so no -t.
const DEFAULT_AMES_PORT = 34343;

const jumpstartArgs = (port, name, keyFile, ames = DEFAULT_AMES_PORT) =>
  ['--http-port', String(port), '--ames-port', String(ames), '-w', name, '-k', keyFile];

const bootArgs = (port, pier, ames = DEFAULT_AMES_PORT) =>
  ['--http-port', String(port), '--ames-port', String(ames), '--loom', '33', '--snap-time', '25', pier];

// Electron leaks its sockets and lock files to children; close them so a
// long-running ship doesn't hold them after lookinglass exits.
const CLOSE_FDS = 'for f in /proc/self/fd/*; do n=${f##*/}; if [ "$n" -gt 2 ]; then exec {n}>&-; fi; done 2>/dev/null; exec "$0" "$@"';

// Detached, so the ship keeps running after lookinglass is closed.
function launch(binary, args, cwd, logFile, env) {
  const log = fs.openSync(logFile, 'w', 0o600);
  const child = spawn('bash', ['-c', CLOSE_FDS, binary, ...args], {
    cwd, detached: true, stdio: ['ignore', log, log], ...(env && { env: { ...process.env, ...env } }),
  });
  fs.closeSync(log);
  child.unref();
  return child;
}

// Where a ship's terminal can be reached (see launchTerminal).
const termSocket = (root, pier) => path.join(root, 'term', `${pier}.sock`);

// Like launch, but the ship gets a terminal that lookinglass can connect to
// (and reconnect to after a restart). Its output still goes to logFile.
function launchTerminal(binary, args, d, pier, logFile) {
  const sock = termSocket(d.root, pier);
  fs.mkdirSync(path.dirname(sock), { recursive: true, mode: 0o700 });
  const hostLog = path.join(d.logs, `${pier}.host.log`);
  const host = [path.join(__dirname, 'ptyhost.js'), sock, logFile, d.ships, binary, ...args];
  return launch(process.execPath, host, d.ships, hostLog, { ELECTRON_RUN_AS_NODE: '1' });
}

// The log holds terminal escape codes once the ship is up; show it as plain text.
const plain = (text) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[()][0-9A-Za-z]|\r/g, '');

function tail(file, lines = 12) {
  try { return plain(fs.readFileSync(file, 'utf8')).trimEnd().split('\n').slice(-lines).join('\n'); } catch { return ''; }
}

module.exports = {
  dirs, ensureDirs, isPlanetName, parsePort, parseOrigin, probeRemote, readRemotes, addRemote, removeRemote, termSocket, launchTerminal, DEFAULT_AMES_PORT, recordRunning, runningShips, probeUrbit, portInUse, findListenerPid,
  shutdown, listPiers, installKey, jumpstartArgs, bootArgs, launch, tail,
};
