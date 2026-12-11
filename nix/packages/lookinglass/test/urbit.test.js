const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const u = require('../src/urbit');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lg-'));
const serve = (headers, body) => new Promise((resolve) => {
  const s = http.createServer((_q, res) => { res.writeHead(200, headers); res.end(body); });
  s.listen(0, '127.0.0.1', () => resolve(s));
});

test('validates planet names', () => {
  assert.ok(u.isPlanetName('~nolrus-binzod'));
  for (const bad of ['nolrus-binzod', '~nolrus', '~nolrus-binzo', '~Nolrus-binzod', '~nolrus-binzod; rm', '']) {
    assert.ok(!u.isPlanetName(bad), bad);
  }
});

test('validates ports', () => {
  assert.strictEqual(u.parsePort(' 8080 '), 8080);
  for (const bad of ['', '0', '65536', '80a', '-1', '8.5']) assert.strictEqual(u.parsePort(bad), null, bad);
});

test('detects urbit by server header and ship name', async () => {
  const urbit = await serve({ Server: 'urbit/vere-5.0' }, '~zod');
  const other = await serve({ Server: 'nginx' }, '~zod');
  assert.strictEqual(await u.probeUrbit(urbit.address().port), '~zod');
  assert.strictEqual(await u.probeUrbit(other.address().port), null);
  const port = other.address().port;
  urbit.close(); other.close();
  assert.strictEqual(await u.probeUrbit(port), null);
});

test('finds the process listening on a port, and refuses to stop non-urbit ones', async () => {
  const s = await serve({}, '');
  const { port } = s.address();
  assert.strictEqual(u.findListenerPid(port), process.pid);
  await assert.rejects(u.shutdown(port), /not an Urbit/);
  s.close();
});

test('lists only directories that are piers', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'zod/.urb'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'junk'));
  fs.writeFileSync(path.join(dir, 'file'), '');
  assert.deepStrictEqual(u.listPiers(dir), ['zod']);
  assert.deepStrictEqual(u.listPiers(path.join(dir, 'nope')), []);
});

test('copies key files privately', () => {
  const home = tmp();
  const src = path.join(tmp(), 'a.key');
  fs.writeFileSync(src, 'secret', { mode: 0o644 });
  const dest = u.installKey(src, u.dirs(home));
  assert.strictEqual(dest, path.join(home, '.lookinglass/keys/a.key'));
  assert.strictEqual(fs.statSync(dest).mode & 0o777, 0o600);
  assert.strictEqual(u.installKey(dest, u.dirs(home)), dest);
  assert.throws(() => u.installKey(__filename, u.dirs(home)), /\.key/);
});

test('builds sovbus arguments', () => {
  assert.deepStrictEqual(u.jumpstartArgs(8080, '~nolrus-binzod', '/k/a.key'),
    ['--http-port', '8080', '-t', '-w', '~nolrus-binzod', '-k', '/k/a.key']);
  assert.deepStrictEqual(u.bootArgs(8080, '/s/zod'),
    ['--http-port', '8080', '--ames-port', '34343', '--loom', '33', '--snap-time', '25', '-t', '/s/zod']);
});

test('launches in the given directory without extra file descriptors', async () => {
  const dir = tmp();
  const log = path.join(dir, 'log');
  const child = u.launch('bash', ['-c', 'pwd; echo "$1"; ls /proc/$$/fd | tr "\\n" " "', 'x', 'a b'], dir, log);
  child.ref(); // launch() unrefs; wait for it here
  await new Promise((r) => child.on('exit', r));
  assert.deepStrictEqual(u.tail(log).split('\n').map((l) => l.trim()), [fs.realpathSync(dir), 'a b', '0 1 2']);
});

test('running ships: only recorded ships still answering as themselves', async () => {
  const root = tmp();
  u.recordRunning(root, 'zod', 8081);
  u.recordRunning(root, 'nec', 8082);
  u.recordRunning(root, 'bud', 8083);
  const probe = async (port) => ({ 8081: '~zod', 8083: '~other' }[port] || null);
  assert.deepEqual(await u.runningShips(root, probe), [{ name: '~zod', pier: 'zod', port: 8081 }]);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'running.json'), 'utf8'))), ['zod']);
});
