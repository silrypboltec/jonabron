const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const s = require('../src/service');

const PORT = 39956; // not the real service port: tests may run beside a dashboard
const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'lg-dist-'));
fs.writeFileSync(path.join(dist, 'index.html'), '<p>hi</p>');
fs.writeFileSync(path.join(os.tmpdir(), 'lg-secret.txt'), 'secret');

const handlers = new Map([
  ['echo', async (...a) => ({ a, cookie: s.requestContext.getStore().cookie })],
  ['boom', async () => { throw new Error('nope'); }],
]);

function request(method, url, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, method, path: url, headers: { host: `localhost:${PORT}`, ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const post = (channel, args, headers) => request('POST', `/api/${channel}`, {
  headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ args }),
});

test('serves files, calls and the terminal stream', async (t) => {
  const svc = s.createService({ port: PORT, dist, handlers });
  await svc.listen();
  t.after(() => svc.close());

  const page = await request('GET', '/');
  assert.strictEqual(page.status, 200);
  assert.match(page.headers['content-type'], /text\/html/);
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);

  const up2 = await request('GET', '/..%2Flg-secret.txt');
  assert.ok(up2.status >= 400 && !up2.text.includes('secret'));
  const up = await request('GET', '/%2e%2e/lg-secret.txt');
  assert.ok(up.status >= 400 && !up.text.includes('secret'));
  assert.strictEqual((await request('GET', '/missing.js')).status, 404);

  const echo = JSON.parse((await post('echo', [1, 'x'], { cookie: 'urbauth-~zod=1' })).text);
  assert.deepStrictEqual(echo, { a: [1, 'x'], cookie: 'urbauth-~zod=1' });
  assert.deepStrictEqual(JSON.parse((await post('boom', [])).text), { error: 'nope' });
  assert.strictEqual((await post('nothing', [])).status, 404);

  // Output sent before a stream connects is replayed to it, then new output follows.
  svc.publish(Buffer.from('early'));
  const got = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: PORT, path: '/api/term/stream', headers: { host: `localhost:${PORT}` } }, (res) => {
      let text = '';
      res.on('data', (c) => {
        text += c;
        if (text.includes(Buffer.from('later').toString('base64'))) { res.destroy(); resolve(text); }
        else if (text.includes(Buffer.from('early').toString('base64'))) svc.publish(Buffer.from('later'));
      });
    });
  });
  assert.match(got, new RegExp(`data: ${Buffer.from('early').toString('base64')}`));
});

test('refuses other websites and other hosts', async (t) => {
  const svc = s.createService({ port: PORT, dist, handlers });
  await svc.listen();
  t.after(() => svc.close());

  assert.strictEqual((await post('echo', [], { origin: 'https://evil.example' })).status, 403);
  assert.strictEqual((await post('echo', [], { host: 'evil.example:9956' })).status, 403);
  assert.strictEqual((await request('GET', '/', { headers: { host: 'evil.example' } })).status, 403);
  assert.strictEqual((await post('echo', [], { origin: `http://localhost:${PORT}` })).status, 200);
  // A plain form post (what any page can send without a preflight) is not accepted.
  const form = await request('POST', '/api/echo', { headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.strictEqual(form.status, 415);
});

test('refuses to listen on a port that is taken', async () => {
  const blocker = http.createServer().listen(PORT, '127.0.0.1');
  await new Promise((r) => blocker.once('listening', r));
  const svc = s.createService({ port: PORT, dist, handlers });
  await assert.rejects(svc.listen(), { code: 'EADDRINUSE' });
  blocker.close();
});

test('passes only the ship login cookies', () => {
  assert.strictEqual(s.shipCookie('a=1; urbauth-~zod=0v1; b=2; urbauth-~bus=0v2'), 'urbauth-~zod=0v1; urbauth-~bus=0v2');
  assert.strictEqual(s.shipCookie(undefined), '');
});
