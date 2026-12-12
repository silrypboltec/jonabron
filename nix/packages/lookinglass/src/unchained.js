// "Unchained" apps: launchable on their own with `lookinglass --unchained <app>`.
const fs = require('node:fs');
const path = require('node:path');
const { isLocalUrl } = require('./apps');
const { isAppName } = require('./config');

const appFile = (root, name) => path.join(root, 'unchained', `${name}.md`);

function unchain(root, { name, url }) {
  if (!isAppName(name)) throw new Error('Only apps whose name is letters, numbers and dashes can be unchained.');
  const file = appFile(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${url}\n`);
  return file;
}

function readUnchained(root, name) {
  if (!isAppName(name)) return null;
  try {
    const url = fs.readFileSync(appFile(root, name), 'utf8').trim();
    return isLocalUrl(url) ? url : null;
  } catch {
    return null;
  }
}

function listUnchained(root) {
  let files = [];
  try { files = fs.readdirSync(path.join(root, 'unchained')); } catch { return []; }
  return files.filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3))
    .filter((name) => readUnchained(root, name)).sort();
}

// The marker exists while a session is unchained, and says which ship it uses.
const marker = (root) => path.join(root, 'GLASS_IS_UNCHAINED');

function markSession(root, session) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  fs.writeFileSync(marker(root), `${JSON.stringify(session)}\n`);
}

function readSession(root) {
  try { return JSON.parse(fs.readFileSync(marker(root), 'utf8')); } catch { return null; }
}

const clearSession = (root) => fs.rmSync(marker(root), { force: true });

// Ends the session. Returns false if there was none.
async function shackle(root, { probeUrbit, shutdown }) {
  const session = readSession(root);
  if (!session) return false;
  // After a reboot another ship may own the port; leave that one alone.
  // A remote ship is not ours to stop.
  if (!session.remote && await probeUrbit(session.port) === session.ship) await shutdown(session.port);
  clearSession(root);
  return true;
}

module.exports = { unchain, readUnchained, listUnchained, markSession, readSession, clearSession, shackle };
