// Holds a ship's terminal so that it outlives lookinglass.
//   ELECTRON_RUN_AS_NODE=1 electron ptyhost.js <socket> <log> <cwd> <binary> [args...]
// Runs the binary on a pseudo-terminal (via util-linux `script`), keeps the last
// output, and relays bytes between that terminal and whoever connects to the
// unix socket: a new client first gets the saved output. Exits with the ship.
const fs = require('node:fs');
const net = require('node:net');
const { spawn } = require('node:child_process');

const COLS = 90;
const ROWS = 30;
const KEEP = 256 * 1024;

const [sock, logFile, cwd, binary, ...args] = process.argv.slice(2);
const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const command = `stty cols ${COLS} rows ${ROWS}; exec ${[binary, ...args].map(quote).join(' ')}`;

const log = fs.openSync(logFile, 'w', 0o600);
// SHELL: `script -c` runs the command with it, and the line above is POSIX sh.
const env = { ...process.env, SHELL: '/bin/sh', TERM: 'xterm-256color' };
const child = spawn('script', ['-qefc', command, '/dev/null'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });

let saved = Buffer.alloc(0);
const clients = new Set();

function output(data) {
  fs.writeSync(log, data);
  saved = Buffer.concat([saved, data]).subarray(-KEEP);
  for (const c of clients) c.write(data);
}

child.stdout.on('data', output);
child.stderr.on('data', output);
child.stdin.on('error', () => {});
child.on('error', (err) => output(Buffer.from(`\r\ncould not start script: ${err.message}\r\n`)));

const server = net.createServer((c) => {
  clients.add(c);
  c.write(saved);
  c.on('data', (d) => child.stdin.write(d));
  c.on('close', () => clients.delete(c));
  c.on('error', () => clients.delete(c));
});
fs.rmSync(sock, { force: true });
server.listen(sock, () => fs.chmodSync(sock, 0o600));

child.on('exit', (code, signal) => {
  output(Buffer.from(`\r\n[ship exited (${signal || `code ${code}`})]\r\n`));
  setTimeout(() => {
    fs.rmSync(sock, { force: true });
    process.exit(0);
  }, 500);
});
