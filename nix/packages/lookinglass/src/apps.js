// Pure helpers: no Electron imports, so they are testable with plain node.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function isLocalUrl(text) {
  try {
    const u = new URL(text);
    return /^https?:$/.test(u.protocol) && LOCAL_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

// Reads "| URL | Name |" rows; headers and separator lines fail the URL check.
function parseApps(markdown) {
  const apps = [];
  for (const line of markdown.replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    const [url, name] = line.trim().split('|').slice(1).map((c) => c.trim());
    if (name && isLocalUrl(url)) apps.push({ name, url });
  }
  return apps;
}

const isLoginUrl = (url) => new URL(url).pathname.startsWith('/~/login');

// The list is written for one port; point it at whichever ship is in use.
const withPort = (apps, port) => apps.map((a) => {
  const u = new URL(a.url);
  u.port = String(port);
  return { ...a, url: u.href };
});

// Logged in, Eyre sends unknown paths to Landscape instead of returning 404.
function isFallback(requested, redirect) {
  const from = new URL(requested).pathname;
  return new URL(redirect).pathname === '/apps/landscape/'
    && from !== '/' && !from.startsWith('/apps/landscape');
}

function classify(status, redirectUrl) {
  if (redirectUrl && isLoginUrl(redirectUrl)) return 'login';
  if (status === 401 || status === 403) return 'login';
  if (status === 404) return 'missing';
  if (status >= 200 && status < 400) return 'up';
  return 'error';
}

module.exports = { parseApps, classify, isLocalUrl, isLoginUrl, withPort, isFallback };
