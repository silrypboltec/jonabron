// The user's editable app list (~/.lookinglass/deskns.md).
const fs = require('node:fs');
const path = require('node:path');
const { parseApps } = require('./apps');

function ensureConfig(file, seed) {
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  // Not copyFile: the seed is read-only in the Nix store.
  fs.writeFileSync(file, fs.readFileSync(seed), { flag: 'wx' });
}

// Write then rename, so a crash cannot leave a half-written list.
function save(file, text) {
  const target = fs.realpathSync(file); // keep a symlinked config a symlink
  fs.writeFileSync(`${target}.tmp`, text);
  fs.renameSync(`${target}.tmp`, target);
}

const isAppName = (name) => /^[A-Za-z0-9-]+$/.test(name);

// "/apps/graph-viz" -> "http://localhost:<port>/apps/graph-viz", or null.
function appUrl(input, port) {
  const text = input.trim().replace(/^\/+/, '');
  if (!text || /[\s|<>]|:\/\//.test(text)) return null;
  return new URL(`http://localhost:${port}/${text}`).href;
}

function addApp(file, { name, url }) {
  const text = fs.readFileSync(file, 'utf8');
  if (parseApps(text).some((a) => a.name === name)) throw new Error(`An app named ${name} already exists.`);
  const lines = text.replace(/\n+$/, '').split('\n');
  // Keep the table's closing border, if there is one, below the new row.
  const at = /^\|[-|: ]+\|$/.test(lines.at(-1).trim()) ? lines.length - 1 : lines.length;
  lines.splice(at, 0, `| ${url} | ${name} |`);
  save(file, `${lines.join('\n')}\n`);
}

// Matches on name and path: the port in the file may differ from the one in use.
function removeApp(file, { name, url }) {
  const wanted = new URL(url).pathname;
  const lines = fs.readFileSync(file, 'utf8').split('\n').map((line) => {
    const [row] = parseApps(line);
    return row && row.name === name && new URL(row.url).pathname === wanted ? `<!-- ${line} -->` : line;
  });
  save(file, lines.join('\n'));
}

// Colour mode (~/.lookinglass/colors.md): "dark" or "light"; anything else, or no file, is light.
function readColors(file) {
  try { return fs.readFileSync(file, 'utf8').trim().toLowerCase() === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
}

function writeColors(file, mode) {
  if (mode !== 'dark' && mode !== 'light') throw new Error('Colors must be "dark" or "light".');
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${mode}\n`);
  return mode;
}

module.exports = { readColors, writeColors, ensureConfig, isAppName, appUrl, addApp, removeApp };
