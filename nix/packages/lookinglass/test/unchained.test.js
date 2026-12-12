const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const u = require('../src/unchained');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lg-'));

test('writes a file containing just the URL', () => {
  const root = tmp();
  const file = u.unchain(root, { name: 'groups', url: 'http://localhost:8080/apps/groups' });
  assert.strictEqual(file, path.join(root, 'unchained/groups.md'));
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'http://localhost:8080/apps/groups\n');
  assert.strictEqual(u.readUnchained(root, 'groups'), 'http://localhost:8080/apps/groups');
  assert.deepStrictEqual(u.listUnchained(root), ['groups']);
});

test('rejects unsafe names and non-local URLs', () => {
  const root = tmp();
  assert.throws(() => u.unchain(root, { name: '../x', url: 'http://localhost/a' }), /name/);
  assert.strictEqual(u.readUnchained(root, '../../etc/passwd'), null);
  assert.strictEqual(u.readUnchained(root, 'absent'), null);
  fs.mkdirSync(path.join(root, 'unchained'));
  fs.writeFileSync(path.join(root, 'unchained/far.md'), 'https://example.com/\n');
  assert.strictEqual(u.readUnchained(root, 'far'), null);
});

const fakes = (running) => {
  const stopped = [];
  return { stopped, probeUrbit: async () => running, shutdown: async (port) => stopped.push(port) };
};

test('shackle does nothing without an unchained session', async () => {
  const f = fakes('~zod');
  assert.strictEqual(await u.shackle(tmp(), f), false);
  assert.deepStrictEqual(f.stopped, []);
});

test('shackle stops the recorded ship and removes the marker', async () => {
  const root = tmp();
  u.markSession(root, { port: 1777, ship: '~zod' });
  assert.ok(fs.existsSync(path.join(root, 'GLASS_IS_UNCHAINED')));
  const f = fakes('~zod');
  assert.strictEqual(await u.shackle(root, f), true);
  assert.deepStrictEqual(f.stopped, [1777]);
  assert.strictEqual(u.readSession(root), null);
});

test('shackle never stops a different ship that now has the port', async () => {
  const root = tmp();
  u.markSession(root, { port: 8080, ship: '~zod' });
  const f = fakes('~bus');
  assert.strictEqual(await u.shackle(root, f), true);
  assert.deepStrictEqual(f.stopped, []);
});

test('shackle keeps the marker if the ship will not stop', async () => {
  const root = tmp();
  u.markSession(root, { port: 8080, ship: '~zod' });
  await assert.rejects(u.shackle(root, { probeUrbit: async () => '~zod', shutdown: async () => { throw new Error('stuck'); } }), /stuck/);
  assert.ok(u.readSession(root));
});

test('shackle never stops a remote ship, even if a local one has the same name', async () => {
  const root = tmp();
  u.markSession(root, { remote: 'https://urbit.example.com', ship: '~zod' });
  const f = fakes('~zod');
  assert.strictEqual(await u.shackle(root, f), true);
  assert.deepStrictEqual(f.stopped, []);
  assert.strictEqual(u.readSession(root), null);
});
