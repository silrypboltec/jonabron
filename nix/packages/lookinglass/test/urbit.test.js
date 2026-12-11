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
    ['--http-port', '8080', '-w', '~nolrus-binzod', '-k', '/k/a.key']);
  assert.deepStrictEqual(u.bootArgs(8080, '/s/zod'),
    ['--http-port', '8080', '--ames-port', '34343', '--loom', '33', '--snap-time', '25', '/s/zod']);
  assert.deepStrictEqual(u.bootArgs(8081, '/s/zod', 40000).slice(0, 4), ['--http-port', '8081', '--ames-port', '40000']);
});

test('launches in the given directory without extra file descriptors', async () => {
  const dir = tmp();
  const log = path.join(dir, 'log');
  const child = u.launch('bash', ['-c', 'pwd; echo "$1"; ls /proc/$$/fd | tr "\\n" " "', 'x', 'a b'], dir, log);
  child.ref(); // launch() unrefs; wait for it here
  await new Promise((r) => child.on('exit', r));
  assert.deepStrictEqual(u.tail(log).split('\n').map((l) => l.trim()), [fs.realpathSync(dir), 'a b', '0 1 2']);
});

test('running ships: a silent ship is hidden, not forgotten; a dead one is forgotten', async () => {
  const root = tmp();
  const dead = require('node:child_process').spawnSync('true').pid; // exited, so not alive
  u.recordRunning(root, 'zod', 8081, 40000, 1000, process.pid);
  u.recordRunning(root, 'nec', 8082, 34344, 2000, process.pid); // booting: not answering yet
  u.recordRunning(root, 'bud', 8083, 34345, 3000, dead);
  const probe = async (port) => ({ 8081: '~zod' }[port] || null);
  assert.deepEqual(await u.runningShips(root, probe),
    [{ name: '~zod', pier: 'zod', port: 8081, ames: 40000, started: 1000 }]);
  const kept = Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'running.json'), 'utf8'))).sort();
  assert.deepEqual(kept, ['nec', 'zod']);
  // once nec answers it shows up, with the name the ship reports
  const later = await u.runningShips(root, async (port) => ({ 8081: '~zod', 8082: '~nec' }[port] || null));
  assert.deepEqual(later.map((x) => x.name), ['~nec', '~zod']);
});

test('running ships: a record made while probing is not lost', async () => {
  const root = tmp();
  const dead = require('node:child_process').spawnSync('true').pid;
  u.recordRunning(root, 'old', 8081, 1, 1, dead);
  await u.runningShips(root, async () => { u.recordRunning(root, 'fresh', 8082, 2, 2, process.pid); return null; });
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'running.json'), 'utf8'))), ['fresh']);
});

test('running.json from older versions (port only) still reads and is kept', async () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'running.json'), '{"zod":8081}');
  assert.deepEqual(await u.runningShips(root, async () => null), []);
  assert.ok(fs.readFileSync(path.join(root, 'running.json'), 'utf8').includes('zod'));
  const [ship] = await u.runningShips(root, async () => '~zod');
  assert.deepEqual(ship, { name: '~zod', pier: 'zod', port: 8081, ames: undefined, started: undefined });
});

const hasPty = require('node:child_process').spawnSync('script', ['-qec', 'true', '/dev/null']).status === 0;

test('a ship launched with a terminal can be talked to over its socket', { skip: !hasPty && 'no pty' }, async () => {
  const home = tmp();
  const d = u.ensureDirs(u.dirs(home));
  const log = path.join(d.logs, 'x.log');
  u.launchTerminal('bash', ['-c', 'echo ready; read x; echo got:$x'], d, 'x', log);
  const sock = u.termSocket(d.root, 'x');
  for (let i = 0; i < 100 && !fs.existsSync(sock); i++) await new Promise((r) => setTimeout(r, 50));
  const conn = require('node:net').connect(sock);
  let out = '';
  conn.on('data', (c) => { out += c; });
  await new Promise((r) => conn.once('connect', r));
  for (let i = 0; i < 100 && !out.includes('ready'); i++) await new Promise((r) => setTimeout(r, 50));
  conn.write('ping\r');
  for (let i = 0; i < 100 && !out.includes('got:ping'); i++) await new Promise((r) => setTimeout(r, 50));
  conn.destroy();
  assert.match(out, /got:ping/);
  for (let i = 0; i < 100 && fs.existsSync(sock); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(!fs.existsSync(sock), 'socket is removed when the ship exits');
  assert.match(u.tail(log), /got:ping/);
});
