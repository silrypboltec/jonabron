// `lookinglass --service`: serves the dashboard (dist/) and the same calls the Electron
// window makes over IPC, as HTTP on localhost. No Electron imports, so it can be tested.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');

const SERVICE_PORT = 9956;
const MAX_BODY = 256 * 1024;
const BACKLOG = 256 * 1024; // terminal output kept for a stream that connects late

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.json': 'application/json', '.map': 'application/json',
};

// Set around every API call; holds the browser's cookie so probes see the user's login.
const requestContext = new AsyncLocalStorage();

// Only pages served from here may call the API: a website in the same browser cannot
// (wrong Origin, or a rebound DNS name that shows up as another Host).
function allowedRequest(headers, port) {
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!hosts.includes(headers.host)) return false;
  return !headers.origin || hosts.some((h) => headers.origin === `http://${h}`);
}

// Only the ship's own login cookies are passed on, and never to a remote ship.
const shipCookie = (header) => String(header || '').split(/;\s*/).filter((c) => c.startsWith('urbauth-')).join('; ');

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Request too large.')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createService({ port = SERVICE_PORT, dist, handlers }) {
  const streams = new Set();
  let backlog = [];
  let backlogSize = 0;

  const send = (res, status, body, type = 'text/plain; charset=utf-8') => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  };

  async function api(req, res, channel) {
    if (!/^application\/(json|octet-stream)/.test(req.headers['content-type'] || '')) {
      return send(res, 415, 'Unsupported Media Type');
    }
    const fn = handlers.get(channel);
    if (!fn) return send(res, 404, JSON.stringify({ error: `Unknown call ${channel}.` }), 'application/json');
    let result;
    try {
      const { args = [] } = JSON.parse((await readBody(req)) || '{}');
      result = await requestContext.run({ cookie: req.headers.cookie || '' }, () => fn(...(Array.isArray(args) ? args : [])));
    } catch (err) {
      result = { error: err.message };
    }
    send(res, 200, JSON.stringify(result ?? {}), 'application/json');
  }

  function openStream(req, res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(': open\n\n');
    for (const chunk of backlog) res.write(`data: ${chunk.toString('base64')}\n\n`);
    streams.add(res);
    req.on('close', () => streams.delete(res));
  }

  function file(req, res, pathname) {
    const rel = path.normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    const full = path.join(dist, rel);
    if (!full.startsWith(dist + path.sep)) return send(res, 403, 'Forbidden');
    fs.readFile(full, (err, data) => {
      if (err) return send(res, 404, 'Not found');
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "frame-ancestors 'none'", // nobody else may frame the dashboard
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!allowedRequest(req.headers, port)) return send(res, 403, 'Forbidden');
      const { pathname } = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && pathname === '/api/term/stream') return openStream(req, res);
      if (req.method === 'POST' && pathname.startsWith('/api/')) return await api(req, res, decodeURIComponent(pathname.slice(5)));
      if (req.method === 'GET' || req.method === 'HEAD') return file(req, res, pathname);
      send(res, 405, 'Method Not Allowed');
    } catch (err) {
      send(res, 500, err.message);
    }
  });

  return {
    server,
    listen: () => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); });
    }),
    close: () => { server.closeAllConnections(); server.close(); },
    // Terminal output goes to every open stream and is kept for one that connects late.
    publish(data) {
      const buf = Buffer.from(data);
      backlog.push(buf);
      backlogSize += buf.length;
      while (backlogSize > BACKLOG && backlog.length > 1) backlogSize -= backlog.shift().length;
      for (const res of streams) res.write(`data: ${buf.toString('base64')}\n\n`);
    },
    resetBacklog() { backlog = []; backlogSize = 0; },
  };
}

module.exports = { SERVICE_PORT, createService, requestContext, allowedRequest, shipCookie };
