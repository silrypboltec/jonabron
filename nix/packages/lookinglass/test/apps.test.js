const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/apps');
const { parseApps, classify, withPort, isFallback } = A;

const table = `
|-------------------------------|-------|
| URL                           | Name  |
|-------------------------------|-------|
| http://localhost:8080/docs    | docs  |
| http://localhost:8080/+/s3    | s3    |
| https://example.com/          | far   |
| file:///etc/passwd            | bad   |
|-------------------------------|-------|
`;

test('parses only localhost http rows', () => {
  assert.deepStrictEqual(parseApps(table), [
    { name: 'docs', url: 'http://localhost:8080/docs' },
    { name: 's3', url: 'http://localhost:8080/+/s3' },
  ]);
});

test('classifies responses', () => {
  assert.strictEqual(classify(200), 'up');
  assert.strictEqual(classify(307, 'http://localhost:8080/~/login?redirect=/x'), 'login');
  assert.strictEqual(classify(404), 'missing');
  assert.strictEqual(classify(403), 'login');
  assert.strictEqual(classify(500), 'error');
});

test('moves app URLs to another port', () => {
  assert.deepStrictEqual(withPort(parseApps(table), 1777).map((a) => a.url),
    ['http://localhost:1777/docs', 'http://localhost:1777/+/s3']);
});

test('ignores commented-out rows', () => {
  const md = '<!-- | http://localhost:8080/a | a | -->\n<!--\n| http://localhost:8080/b | b |\n-->\n| http://localhost:8080/c | c |';
  assert.deepStrictEqual(parseApps(md).map((a) => a.name), ['c']);
});

test('treats a redirect to the Landscape fallback as missing', () => {
  assert.ok(isFallback('http://localhost:8080/nope', 'http://localhost:8080/apps/landscape/'));
  assert.ok(!isFallback('http://localhost:8080/apps/landscape', 'http://localhost:8080/apps/landscape/'));
  assert.ok(!isFallback('http://localhost:8080/', 'http://localhost:8080/apps/landscape/'));
  assert.ok(!isFallback('http://localhost:8080/docs', 'http://localhost:8080/docs/public'));
});

test('points the app list at another origin', () => {
  const apps = [{ name: 'docs', url: 'http://localhost:8080/apps/docs?x=1' }];
  assert.equal(A.withOrigin(apps, 'https://urbit.example.com')[0].url, 'https://urbit.example.com/apps/docs?x=1');
  assert.equal(A.withOrigin(apps, 'http://192.168.1.5:9000')[0].url, 'http://192.168.1.5:9000/apps/docs?x=1');
  assert.equal(A.withOrigin(apps, 'http://localhost:8081')[0].url, 'http://localhost:8081/apps/docs?x=1');
  assert.equal(A.withPort(apps, 8082)[0].url, 'http://localhost:8082/apps/docs?x=1');
  assert.equal(A.toLocal('https://urbit.example.com/apps/docs?x=1', 8080), 'http://localhost:8080/apps/docs?x=1');
});
