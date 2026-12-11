// Everything that touches ships. No Electron imports, so plain node can test it.
const fs = require('node:fs');
const http = require('node:http');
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

// Ships started by lookinglass: { "<pier>": port }, kept in <root>/running.json.
const runningFile = (root) => path.join(root, 'running.json');

function readRunning(root) {
  try {
    const data = JSON.parse(fs.readFileSync(runningFile(root), 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch { return {}; }
}

function recordRunning(root, pier, port) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  fs.writeFileSync(runningFile(root), `${JSON.stringify({ ...readRunning(root), [pier]: port })}\n`);
}

// Recorded ships that still answer on their port as that ship; the rest are forgotten.
async function runningShips(root, probe = probeUrbit) {
  const recorded = readRunning(root);
  const alive = {};
  const found = (await Promise.all(Object.entries(recorded).map(async ([pier, port]) => {
    const ship = parsePort(port) && (await probe(port, 1500));
    if (ship !== `~${pier}`) return null;
    alive[pier] = port;
    return { name: ship, pier, port };
  }))).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  if (Object.keys(alive).length !== Object.keys(recorded).length) {
    try { fs.writeFileSync(runningFile(root), `${JSON.stringify(alive)}\n`); } catch { /* read-only: harmless */ }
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

// -t: sovbus refuses to start without a terminal otherwise.
const jumpstartArgs = (port, name, keyFile) =>
  ['--http-port', String(port), '-t', '-w', name, '-k', keyFile];

const bootArgs = (port, pier) =>
  ['--http-port', String(port), '--ames-port', '34343', '--loom', '33', '--snap-time', '25', '-t', pier];

// Electron leaks its sockets and lock files to children; close them so a
// long-running ship doesn't hold them after lookinglass exits.
const CLOSE_FDS = 'for f in /proc/self/fd/*; do n=${f##*/}; if [ "$n" -gt 2 ]; then exec {n}>&-; fi; done 2>/dev/null; exec "$0" "$@"';

// Detached, so the ship keeps running after lookinglass is closed.
function launch(binary, args, cwd, logFile) {
  const log = fs.openSync(logFile, 'w', 0o600);
  const child = spawn('bash', ['-c', CLOSE_FDS, binary, ...args], { cwd, detached: true, stdio: ['ignore', log, log] });
  fs.closeSync(log);
  child.unref();
  return child;
}

function tail(file, lines = 12) {
  try { return fs.readFileSync(file, 'utf8').trimEnd().split('\n').slice(-lines).join('\n'); } catch { return ''; }
}

module.exports = {
  dirs, ensureDirs, isPlanetName, parsePort, recordRunning, runningShips, probeUrbit, portInUse, findListenerPid,
  shutdown, listPiers, installKey, jumpstartArgs, bootArgs, launch, tail,
};
