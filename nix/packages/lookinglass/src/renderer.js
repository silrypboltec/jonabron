const LABELS = { up: 'running', login: 'login required', missing: 'not found', error: 'server error', offline: 'offline' };
const grid = document.getElementById('grid');
const summary = document.getElementById('summary');
const $ = (id) => document.getElementById(id);
let view = 'menu';

function show(name) {
  view = name;
  for (const s of document.querySelectorAll('section')) s.hidden = s.id !== name;
  fail('');
  $('note').textContent = '';
  if (name === 'apps') { summary.textContent = 'Checking…'; shown = []; render(); refresh(); }
  if (name === 'boot') listPiers();
  if (name === 'attach') listRunning();
}

const fail = (message) => { document.querySelector(`#${view} .err`)?.replaceChildren(message); };

async function refresh() {
  if (view !== 'apps') return;
  const { apps = [], file, port, ship, error } = await window.lookinglass.check();
  shown = apps;
  render();
  const count = (s) => apps.filter((a) => a.state === s).length;
  summary.textContent = error
    ? `Cannot read app list: ${error}`
    : `${ship || 'No Urbit'} on port ${port} — ${apps.length} apps from ${file} — ${count('up')} running, ${count('login')} need login`
      + (count('login') ? ' (press Authenticate to log in)' : '');
}

let shown = [];
function render() {
  const query = $('search').value.trim().toLowerCase();
  grid.replaceChildren(...shown.filter((a) => a.name.toLowerCase().includes(query)).map((a) => {
    const button = document.createElement('button');
    button.className = `app ${a.state}`;
    button.title = a.url;
    const name = document.createElement('b');
    name.textContent = a.name;
    const status = document.createElement('small');
    status.textContent = LABELS[a.state] + (a.code ? ` (${a.code})` : '');
    button.append(name, status);
    button.onclick = () => window.lookinglass.open(a.name);
    button.oncontextmenu = (e) => {
      e.preventDefault();
      target = a;
      Object.assign($('context').style, { left: `${e.clientX}px`, top: `${e.clientY}px` });
      $('context').hidden = false;
    };
    return button;
  }));
}

let target = null;
async function listPiers() {
  const { piers = [], dir, error } = await window.lookinglass.piers();
  $('piers').replaceChildren(...piers.map((name) => {
    const row = document.createElement('div');
    row.className = 'pier';
    const port = document.createElement('input');
    Object.assign(port, {
      placeholder: '8080', inputMode: 'numeric', maxLength: 5, ariaLabel: `HTTP port for ${name}`,
      title: 'HTTP port (1-65535); empty uses the default',
    });
    port.oninput = () => { port.value = port.value.replace(/\D/g, ''); }; // digits only
    const button = document.createElement('button');
    button.textContent = name;
    button.onclick = async () => {
      fail('');
      const n = Number(port.value);
      if (port.value && (n < 1 || n > 65535)) {
        fail('Enter a port number between 1 and 65535.');
        return port.select();
      }
      started(await window.lookinglass.boot(name, port.value));
    };
    row.append(button, port);
    return row;
  }));
  if (error) fail(error);
  else if (!piers.length) fail(`No piers in ${dir}. Use Jumpstart to create one.`);
}

// Ships that lookinglass started and that are still running.
async function listRunning() {
  const { ships = [] } = await window.lookinglass.running();
  if (view !== 'attach') return;
  $('running').replaceChildren(...ships.map(({ name, port }) => {
    const button = document.createElement('button');
    button.textContent = `${name} — port ${port}`;
    button.onclick = async () => {
      fail('');
      const { error } = await window.lookinglass.attach(String(port));
      if (error) fail(error); else show('apps');
    };
    return button;
  }));
}

let polling = false;
async function started(result) {
  if (result.error) return fail(result.error);
  show('starting');
  $('starting-title').textContent = 'Starting ship…';
  $('output').textContent = '';
  if (polling) return;
  polling = true;
  for (;;) {
    const p = await window.lookinglass.progress();
    if (p.ship) { show('apps'); break; }
    $('output').textContent = p.output || '';
    if (p.error) {
      $('starting-title').textContent = 'Ship did not start';
      document.querySelector('#starting .err').textContent = p.log ? `${p.error} Full log: ${p.log}` : p.error;
      break;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  polling = false;
}

for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => show(b.dataset.view);

$('attach-form').onsubmit = async (e) => {
  e.preventDefault();
  fail('');
  const { error } = await window.lookinglass.attach($('port').value);
  if (!error) return show('apps');
  fail(error);
  $('port').select();
};

$('jumpstart-form').onsubmit = async (e) => {
  e.preventDefault();
  fail('');
  started(await window.lookinglass.jumpstart($('planet').value.trim(), $('key').files[0]));
};

$('search').oninput = render;

const toggleAdd = (open) => {
  $('add-form').hidden = !open;
  $('add-form').reset();
  fail('');
  if (open) $('add-name').focus();
};
$('add').onclick = () => toggleAdd($('add-form').hidden);
$('add-cancel').onclick = () => toggleAdd(false);
$('add-form').onsubmit = async (e) => {
  e.preventDefault();
  fail('');
  const { error } = await window.lookinglass.add($('add-name').value.trim(), $('add-url').value);
  if (error) return fail(error);
  toggleAdd(false);
  refresh();
};

$('delete').onclick = async () => {
  const { error } = await window.lookinglass.remove(target.name, target.url);
  if (error) return fail(error);
  shown = shown.filter((a) => a !== target);
  render();
  refresh();
};
// Any click or Escape dismisses the right-click menu.
document.addEventListener('click', () => { $('context').hidden = true; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('context').hidden = true; });

$('unchain').onclick = async () => {
  fail('');
  const { command, error } = await window.lookinglass.unchain(target.name, target.url);
  if (error) return fail(error);
  $('note').textContent = `Unchained. Launch it with: ${command}`;
};

// Says why the window opened when `--unchained` needs a ship or a login first.
async function showWaiting() {
  const { names } = await window.lookinglass.pending();
  $('waiting').hidden = !names.length;
  $('waiting').textContent = `To open ${names.join(', ')}: Attach, Jumpstart or Boot, then log in.`;
}
setInterval(showWaiting, 1500);
showWaiting();

$('stealth').onchange = () => window.lookinglass.setStealth($('stealth').checked);
window.lookinglass.getStealth().then(({ on }) => { $('stealth').checked = on; });

$('refresh').onclick = refresh;
$('authenticate').onclick = () => window.lookinglass.authenticate();
$('shutdown').onclick = async () => {
  $('shutdown').disabled = true;
  const { error, cancelled } = await window.lookinglass.shutdown();
  $('shutdown').disabled = false;
  if (error) fail(error);
  else if (!cancelled) show('menu');
};
window.addEventListener('focus', refresh); // picks up a fresh login or an edited list
setInterval(refresh, 30000);
