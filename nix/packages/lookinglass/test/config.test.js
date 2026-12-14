const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const c = require('../src/config');
const { parseApps } = require('../src/apps');

const SEED = `|------|------|
| URL  | Name |
|------|------|
| http://localhost:8080/docs     | docs   |
| http://localhost:8080/apps/groups | groups |
|------|------|
`;

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-'));
  const seed = path.join(dir, 'seed.md');
  fs.writeFileSync(seed, SEED, { mode: 0o444 });
  const file = path.join(dir, 'new/deskns.md');
  c.ensureConfig(file, seed);
  return { file, seed };
}
const names = (file) => parseApps(fs.readFileSync(file, 'utf8')).map((a) => a.name);

test('creates a writable copy once and never overwrites it', () => {
  const { file, seed } = setup();
  assert.strictEqual(fs.readFileSync(file, 'utf8'), SEED);
  fs.writeFileSync(file, 'edited');
  c.ensureConfig(file, seed);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'edited');
});

test('adds a row inside the table', () => {
  const { file } = setup();
  c.addApp(file, { name: 'viz', url: 'http://localhost:8080/apps/graph-viz' });
  assert.deepStrictEqual(names(file), ['docs', 'groups', 'viz']);
  assert.ok(fs.readFileSync(file, 'utf8').endsWith('| viz |\n|------|------|\n'));
});

test('refuses duplicate names', () => {
  const { file } = setup();
  assert.throws(() => c.addApp(file, { name: 'docs', url: 'http://localhost:8080/x' }), /already/);
});

test('deleting comments the row out, whatever port is in use, and allows re-adding', () => {
  const { file } = setup();
  c.removeApp(file, { name: 'docs', url: 'http://localhost:1777/docs' });
  assert.deepStrictEqual(names(file), ['groups']);
  assert.match(fs.readFileSync(file, 'utf8'), /^<!-- \| http:\/\/localhost:8080\/docs .*\| -->$/m);
  c.addApp(file, { name: 'docs', url: 'http://localhost:8080/docs' });
  assert.deepStrictEqual(names(file), ['groups', 'docs']);
});

test('validates names and paths', () => {
  assert.ok(c.isAppName('graph-viz2'));
  for (const bad of ['', 'a b', 'a_b', 'a|b', '<x>']) assert.ok(!c.isAppName(bad), bad);
  assert.strictEqual(c.appUrl('/apps/graph-viz', 1777), 'http://localhost:1777/apps/graph-viz');
  assert.strictEqual(c.appUrl(' apps/x ', 80), 'http://localhost/apps/x');
  assert.strictEqual(c.appUrl('/+/hawk-s3', 8080), 'http://localhost:8080/+/hawk-s3');
  assert.strictEqual(c.appUrl('@evil.com/x', 8080), 'http://localhost:8080/@evil.com/x');
  for (const bad of ['', '/', 'http://evil.com', '/a b', '/a|b', '/a-->']) assert.strictEqual(c.appUrl(bad, 8080), null, bad);
});

test('colors: light by default, round-trips dark, rejects other values', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-colors-'));
  const file = path.join(dir, 'sub', 'colors.md');
  assert.strictEqual(c.readColors(file), 'light');
  c.writeColors(file, 'dark');
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'dark\n');
  assert.strictEqual(c.readColors(file), 'dark');
  fs.writeFileSync(file, 'Dark \n');
  assert.strictEqual(c.readColors(file), 'dark');
  fs.writeFileSync(file, 'purple');
  assert.strictEqual(c.readColors(file), 'light');
  assert.throws(() => c.writeColors(file, 'purple'));
  fs.rmSync(dir, { recursive: true });
});
