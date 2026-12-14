import { useCallback, useEffect, useRef, useState, type FormEvent, type Ref } from 'react';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { EvaShell } from '@/components/evangelion/shell';
import { EvaProgress } from '@/components/evangelion/progress';
import { EvaCountdownDigits } from '@/components/evangelion/seven-seg';
import { Select, SelectContent, SelectItem, SelectList, SelectTrigger, SelectValue } from '@ui-sdk/react/select';
import { EvaStatTile, EvaStatusPlate, type EvaStatusTone } from '@/components/evangelion/sync';
import { Button, Center, Err, Field, Footer, Input, Sigil, Title } from './ui';
import logo from './assets/logo.jpg';

/* eslint-disable @typescript-eslint/no-explicit-any */
const lg: any = (window as any).lookinglass;

type View = 'menu' | 'attach' | 'jumpstart' | 'boot' | 'starting' | 'apps' | 'terminal';
type AppInfo = { name: string; url: string; state: string; code?: number };
type Ship = { name: string; pier: string; port: number; ames?: number; started?: number };
type Remote = { origin: string; ship: string };
type Check = {
  apps?: AppInfo[]; file?: string; port?: number; origin?: string; remote?: boolean; ship?: string | null; error?: string;
};
const hostOf = (origin: string) => new URL(origin).host;

const LABELS: Record<string, string> = {
  up: 'running', login: 'login required', missing: 'not found', error: 'server error', offline: 'offline',
};
const TONES: Record<string, EvaStatusTone> = { up: 'ok', login: 'warn', missing: 'alert', error: 'alert', offline: 'neutral' };
const PORT_MESSAGE = 'Enter a port number between 1 and 65535.';

export function App() {
  const [view, setView] = useState<View>('menu');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [canReturn, setCanReturn] = useState(false); // the menu was opened from a ship's app list
  const viewRef = useRef<View>('menu');

  const [waiting, setWaiting] = useState<string[]>([]);
  const [check, setCheck] = useState<Check | null>(null); // null: still checking
  const [ships, setShips] = useState<Ship[]>([]); // ships lookinglass started that are still running
  const [remotes, setRemotes] = useState<Remote[]>([]); // addresses of hosted ships attached before
  const [termShip, setTermShip] = useState('');
  const [stealth, setStealth] = useState(false);
  const [mode, setMode] = useState<'light' | 'dark'>('light'); // saved in ~/.lookinglass/colors.md
  const [shuttingDown, setShuttingDown] = useState(false);
  const [start, setStart] = useState({ title: 'Starting ship…', output: '', error: '' });
  const polling = useRef(false);

  const refresh = useCallback(async () => {
    if (viewRef.current !== 'apps') return;
    const [result, running, saved] = await Promise.all([lg.check(), lg.running(), lg.remotes()]);
    setCheck(result);
    setShips(running.ships || []);
    setRemotes(saved.remotes || []);
  }, []);

  const go = useCallback((next: View) => {
    viewRef.current = next;
    setView(next);
    setError('');
    setNote('');
    if (next === 'apps') { setCheck(null); refresh(); }
  }, [refresh]);

  // Says why the window opened when `--unchained` needs a ship or a login first.
  useEffect(() => {
    const poll = async () => setWaiting((await lg.pending()).names || []);
    poll();
    const id = setInterval(poll, 1500);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    lg.getColors().then((r: { mode?: 'light' | 'dark' }) => r.mode && setMode(r.mode));
    lg.getStealth().then(({ on }: { on: boolean }) => setStealth(on));
    window.addEventListener('focus', refresh); // picks up a fresh login or an edited list
    const id = setInterval(refresh, 30000);
    return () => { window.removeEventListener('focus', refresh); clearInterval(id); };
  }, [refresh]);

  async function started(result: { error?: string }) {
    if (result.error) return setError(result.error);
    go('starting');
    setStart({ title: 'Starting ship…', output: '', error: '' });
    if (polling.current) return;
    polling.current = true;
    for (;;) {
      const p = await lg.progress();
      if (p.ship) { go('apps'); break; }
      if (p.error) {
        setStart({
          title: 'Ship did not start',
          output: p.output || '',
          error: p.log ? `${p.error} Full log: ${p.log}` : p.error,
        });
        break;
      }
      setStart((s) => ({ ...s, output: p.output || '' }));
      await new Promise((r) => setTimeout(r, 2000));
    }
    polling.current = false;
  }

  const toggleMode = () => {
    const next = mode === 'dark' ? 'light' : 'dark';
    setMode(next);
    lg.setColors(next).then((r: { mode?: 'light' | 'dark'; error?: string }) => { if (r.error) setMode(mode); });
  };
  const openMenu = () => { setCanReturn(true); go('menu'); };
  const leave = () => { setCanReturn(false); go('menu'); };

  async function shutdown() {
    setShuttingDown(true);
    const { error: err, cancelled } = await lg.shutdown();
    setShuttingDown(false);
    if (err) setError(err);
    else if (!cancelled) leave();
  }

  return (
    <EvaShell theme="fogbus" mode={mode}>
      {/* The frame: an outline around the very edge of the window, on every screen. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-[200] border-2 border-(--eu-accent)" />
      <main className="flex-1 p-5">
        {view === 'menu' && <Menu go={go} waiting={waiting} canReturn={canReturn} />}
        {view === 'attach' && <Attach go={go} error={error} setError={setError} />}
        {view === 'jumpstart' && <Jumpstart go={go} error={error} setError={setError} started={started} />}
        {view === 'boot' && <Boot go={go} error={error} setError={setError} started={started} />}
        {view === 'starting' && <Starting go={go} start={start} />}
        {view === 'terminal' && <TerminalView go={go} ship={termShip} />}
        {view === 'apps' && (
          <Apps
            go={go} openTerminal={(ship) => { setTermShip(ship); go('terminal'); }} ships={ships} remotes={remotes} check={check} setCheck={setCheck} refresh={refresh} error={error} setError={setError}
            note={note} setNote={setNote} stealth={stealth} setStealth={setStealth}
            shuttingDown={shuttingDown} shutdown={shutdown} openMenu={openMenu} leave={leave}
          />
        )}
      </main>
      <Footer dark={mode === 'dark'} onToggle={toggleMode} />
    </EvaShell>
  );
}

type Nav = { go: (v: View) => void };
type Errors = { error: string; setError: (m: string) => void };
type Started = { started: (r: { error?: string }) => void };

function Menu({ go, waiting, canReturn }: Nav & { waiting: string[]; canReturn: boolean }) {
  return (
    <Center>
      {!lg.service && <Button className="fixed right-5 top-5" onClick={() => window.close()}>Close</Button>}
      <img src={logo} alt="Fogbus Bismut Corporation" width={132} height={132} className="block border-2 border-(--eu-border)" />
      <Title>lookinglass</Title>
      {waiting.length > 0 && (
        <p className="m-0 text-center text-(--eu-muted) font-(family-name:--eva-mono)">
          To open {waiting.join(', ')}: Attach, Jumpstart or Boot, then log in.
        </p>
      )}
      {(['attach', 'jumpstart', 'boot'] as const).map((v) => (
        <Button key={v} variant="primary" className="w-[220px] !p-3.5 !text-base" onClick={() => go(v)}>{v}</Button>
      ))}
      {canReturn && <Button className="w-[220px]" onClick={() => go('apps')}>Back</Button>}
    </Center>
  );
}

function Attach({ go, error, setError }: Nav & Errors) {
  const [port, setPort] = useState('');
  const [address, setAddress] = useState('');
  const [connecting, setConnecting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [ships, setShips] = useState<{ name: string; port: number }[]>([]);
  const [remotes, setRemotes] = useState<Remote[]>([]);

  // Ships that lookinglass started and that are still running, and hosted ships attached before.
  useEffect(() => {
    lg.running().then((r: any) => setShips(r.ships || []));
    lg.remotes().then((r: any) => setRemotes(r.remotes || []));
  }, []);

  async function attach(text: string) {
    setError('');
    const { error: err } = await lg.attach(text);
    if (!err) return go('apps');
    setError(err);
    input.current?.select();
  }

  async function attachRemote(text: string) {
    setError('');
    setConnecting(true);
    const { error: err } = await lg.attachRemote(text);
    setConnecting(false);
    if (err) return setError(err);
    go('apps');
  }

  async function forget(origin: string) {
    await lg.forgetRemote(origin);
    setRemotes((list) => list.filter((r) => r.origin !== origin));
  }

  return (
    <Center>
      <Title>Attach</Title>
      <form className="flex w-80 flex-col gap-2.5" onSubmit={(e: FormEvent) => { e.preventDefault(); attach(port); }}>
        <Field label="Port of your running Urbit" htmlFor="port">
          <Input id="port" ref={input} inputMode="numeric" placeholder="8080" required value={port}
            onChange={(e) => setPort(e.target.value)} />
        </Field>
        <Button variant="primary" type="submit">Attach</Button>
      </form>
      <form className="flex w-80 flex-col gap-2.5"
        onSubmit={(e: FormEvent) => { e.preventDefault(); attachRemote(address); }}>
        <Field label="Or the address of a hosted Urbit" htmlFor="address">
          <Input id="address" type="text" placeholder="https://urbit.example.com" spellCheck={false} required value={address}
            onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <Button variant="primary" type="submit" disabled={connecting}>{connecting ? 'Connecting…' : 'Attach remote'}</Button>
      </form>
      <Button className="w-80" onClick={() => go('menu')}>Back</Button>
      <div className="flex w-80 flex-col gap-2.5">
        {ships.map(({ name, port: p }) => (
          <Button key={name} onClick={() => attach(String(p))}>{name} — port {p}</Button>
        ))}
        {remotes.map(({ origin, ship }) => (
          <div key={origin} className="flex gap-2">
            <Button className="min-w-0 flex-1" title={origin} onClick={() => attachRemote(origin)}>
              <span className="truncate">{ship} — {hostOf(origin)}</span>
            </Button>
            <Button aria-label={`Forget ${origin}`} title="Forget this address" onClick={() => forget(origin)}>×</Button>
          </div>
        ))}
      </div>
      <Err>{error}</Err>
    </Center>
  );
}

function Jumpstart({ go, error, setError, started }: Nav & Errors & Started) {
  const [planet, setPlanet] = useState('');
  const [file, setFile] = useState<File | undefined>();
  const [port, setPort] = useState('');
  const [ames, setAmes] = useState('');
  return (
    <Center>
      <Title>Jumpstart</Title>
      <form
        className="flex w-80 flex-col gap-2.5"
        onSubmit={async (e: FormEvent) => {
          e.preventDefault();
          setError('');
          if (!validPort(port) || !validPort(ames)) return setError(PORT_MESSAGE);
          started(await lg.jumpstart(planet.trim(), file, port, ames));
        }}
      >
        <Field label="Planet name" htmlFor="planet">
          <Input id="planet" placeholder="~nolrus-binzod" pattern="~[a-z]{6}-[a-z]{6}" title="Like ~nolrus-binzod"
            spellCheck={false} required value={planet} onChange={(e) => setPlanet(e.target.value)} />
        </Field>
        <Field label="Key file" htmlFor="key">
          <Input id="key" type="file" accept=".key" required onChange={(e) => setFile(e.target.files?.[0])} />
        </Field>
        <div className="flex gap-2.5">
          <Field label="HTTP port" htmlFor="http-port">
            <PortInput id="http-port" value={port} onChange={setPort} placeholder="8080" label="HTTP port" />
          </Field>
          <Field label="Ames port" htmlFor="ames-port">
            <PortInput id="ames-port" value={ames} onChange={setAmes} placeholder="34343" label="Ames port" />
          </Field>
        </div>
        <Button variant="primary" type="submit">Launch</Button>
        <Button onClick={() => go('menu')}>Back</Button>
      </form>
      <Err>{error}</Err>
    </Center>
  );
}

function PortInput({ value, onChange, label, placeholder, ref, id }: {
  id?: string; value: string; onChange: (v: string) => void; label: string; placeholder: string; ref?: Ref<HTMLInputElement>;
}) {
  return (
    <Input
      ref={ref} id={id} className="!w-[76px]" placeholder={placeholder} inputMode="numeric" maxLength={5} value={value}
      aria-label={label} title={`${label} (1-65535); empty uses the default`}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} // digits only
    />
  );
}

const validPort = (text: string) => !text || (Number(text) >= 1 && Number(text) <= 65535);

function PierRow({ name, setError, started }: { name: string } & Pick<Errors, 'setError'> & Started) {
  const [port, setPort] = useState('');
  const [ames, setAmes] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const amesInput = useRef<HTMLInputElement>(null);
  return (
    <div className="flex gap-2">
      <Button
        className="flex-1"
        onClick={async () => {
          setError('');
          const bad = !validPort(port) ? input : !validPort(ames) ? amesInput : null;
          if (bad) {
            setError(PORT_MESSAGE);
            return bad.current?.select();
          }
          started(await lg.boot(name, port, ames));
        }}
      >
        {name}
      </Button>
      <PortInput ref={input} value={port} onChange={setPort} placeholder="8080" label={`HTTP port for ${name}`} />
      <PortInput ref={amesInput} value={ames} onChange={setAmes} placeholder="34343" label={`Ames port for ${name}`} />
    </div>
  );
}

function Boot({ go, error, setError, started }: Nav & Errors & Started) {
  const [piers, setPiers] = useState<string[]>([]);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    lg.piers().then(({ piers: list = [], dir, error: err }: any) => {
      setPiers(list);
      if (err) setLoadError(err);
      else if (!list.length) setLoadError(`No piers in ${dir}. Use Jumpstart to create one.`);
    });
  }, []);
  return (
    <Center>
      <Title>Boot</Title>
      <div className="flex w-[420px] flex-col gap-2.5">
        {piers.map((name) => <PierRow key={name} name={name} setError={setError} started={started} />)}
      </div>
      <Err>{error || loadError}</Err>
      <Button onClick={() => go('menu')}>Back</Button>
    </Center>
  );
}

function Starting({ go, start }: Nav & { start: { title: string; output: string; error: string } }) {
  return (
    <Center>
      <Title>{start.title}</Title>
      <p className="m-0 text-(--eu-muted) font-(family-name:--eva-mono)">This can take several minutes on first boot.</p>
      {!start.error && <EvaProgress indeterminate aria-label="Starting ship" className="w-80" />}
      <Err>{start.error}</Err>
      <pre className="m-0 max-h-[300px] w-full max-w-[660px] overflow-auto border border-(--eu-border-soft) bg-(--eu-surface) p-2 text-xs whitespace-pre-wrap text-(--eu-ink) font-(family-name:--eva-mono)">
        {start.output}
      </pre>
      <Button onClick={() => go('menu')}>Back to menu</Button>
    </Center>
  );
}

type AppsProps = Nav & Errors & {
  openTerminal: (ship: string) => void; ships: Ship[]; remotes: Remote[]; check: Check | null; setCheck: (f: (c: Check | null) => Check | null) => void; refresh: () => void;
  note: string; setNote: (n: string) => void; stealth: boolean; setStealth: (on: boolean) => void;
  shuttingDown: boolean; shutdown: () => void;
  openMenu: () => void; leave: () => void; // Menu keeps a way back; Detach leaves the ship for good
};

function Apps(p: AppsProps) {
  const { go, openTerminal, ships, remotes, check, setCheck, refresh, error, setError, note, setNote, stealth, setStealth, openMenu, leave } = p;
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [addName, setAddName] = useState('');
  const [addUrl, setAddUrl] = useState('');
  const [ctx, setCtx] = useState<{ x: number; y: number; app: AppInfo } | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const service = !!lg.service; // served as a web page: apps are embedded instead of opened in windows
  const [open, setOpen] = useState<AppInfo | null>(null);
  const [stopped, setStopped] = useState(false);

  // Another ship has other apps: leave the embedded one.
  useEffect(() => { setOpen(null); }, [check?.origin]);

  // Any click or Escape dismisses the right-click menu.
  useEffect(() => {
    const close = () => setCtx(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('click', close);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', key); };
  }, []);

  const toggleAdd = (open: boolean) => {
    setAdding(open);
    setAddName('');
    setAddUrl('');
    setError('');
    if (open) setTimeout(() => nameInput.current?.focus());
  };

  const remote = !!check?.remote;
  const selected = remote ? undefined : ships.find((s) => s.port === check?.port);

  // Local ships and remembered hosted ones, in one list.
  const choices = [
    ...ships.map((s) => ({ value: `local:${s.port}`, label: `${s.name} — port ${s.port}` })),
    ...remotes.map((r) => ({ value: `remote:${r.origin}`, label: `${r.ship} — ${hostOf(r.origin)}` })),
  ];
  const current = remote ? `remote:${check?.origin}` : selected ? `local:${selected.port}` : undefined;

  // Switching ship re-points every app (and closes the open app windows).
  async function switchShip(choice: string) {
    setError('');
    const [kind, ...rest] = choice.split(':');
    const target = rest.join(':');
    const { error: err } = kind === 'remote' ? await lg.attachRemote(target) : await lg.attach(target);
    if (err) return setError(err);
    setCheck(null);
    refresh();
  }

  const apps = check?.apps ?? [];
  const count = (s: string) => apps.filter((a) => a.state === s).length;
  const shown = apps.filter((a) => a.name.toLowerCase().includes(query.trim().toLowerCase()));

  const shipSelect = (
    <>
    {choices.length > 1 && (
      <Select
        items={choices}
        value={choices.some((c) => c.value === current) ? current : undefined}
        onValueChange={(v: string) => switchShip(v)}
        placeholder="Select a ship"
      >
        <SelectTrigger className="eu-select-trigger !w-auto min-w-[220px] gap-3" aria-label="Ship">
          <SelectValue />
          <span aria-hidden>▾</span>
        </SelectTrigger>
        <SelectContent className="eu-select-content">
          <SelectList className="eu-select-list">
            {choices.map((c) => (
              <SelectItem key={c.value} value={c.value} className="eu-select-item">{c.label}</SelectItem>
            ))}
          </SelectList>
        </SelectContent>
      </Select>
    )}
    </>
  );
  const addForm = (
    <>
    {adding && (
      <form
        className="mb-3 flex flex-wrap gap-2"
        onSubmit={async (e: FormEvent) => {
          e.preventDefault();
          setError('');
          const { error: err } = await lg.add(addName.trim(), addUrl);
          if (err) return setError(err);
          toggleAdd(false);
          refresh();
        }}
      >
        <Input ref={nameInput} className="min-w-[150px] flex-1" placeholder="Name" aria-label="Name"
          pattern="[A-Za-z0-9\-]+" title="Letters, numbers and dashes" spellCheck={false} required
          value={addName} onChange={(e) => setAddName(e.target.value)} />
        <Input className="min-w-[150px] flex-1" placeholder="URL, e.g. /apps/graph-viz" aria-label="URL"
          spellCheck={false} required value={addUrl} onChange={(e) => setAddUrl(e.target.value)} />
        <Button variant="primary" type="submit">Add</Button>
        <Button onClick={() => toggleAdd(false)}>Cancel</Button>
      </form>
    )}
    </>
  );
  const ctxMenu = (
    <>
    {ctx && (
      <div className="fixed z-10 flex flex-col gap-1 border-2 border-(--eu-accent) bg-(--eu-surface) p-1"
        style={{ left: ctx.x, top: ctx.y }}>
        <Button
          onClick={async () => {
            const { error: err } = await lg.remove(ctx.app.name, ctx.app.url);
            if (err) return setError(err);
            setCheck((c) => c && { ...c, apps: c.apps?.filter((a) => a !== ctx.app) });
            refresh();
          }}
        >
          Delete
        </Button>
        <Button
          onClick={async () => {
            setError('');
            const { command, error: err } = await lg.unchain(ctx.app.name, ctx.app.url);
            if (err) return setError(err);
            setNote(`Unchained. Launch it with: ${command}`);
          }}
        >
          Unchain
        </Button>
      </div>
    )}
    </>
  );

  const serviceLayout = (
    <section className="fixed inset-[2px] flex flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-(--eu-border-soft) px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm font-(family-name:--eva-mono)">
          <b className="text-base tracking-wide font-(family-name:--eva-telop)">lookinglass</b>
          {shipSelect}
          {!check ? <span className="text-(--eu-muted)">Checking…</span>
            : check.error ? <span className="text-(--eu-muted)">Cannot read app list: {check.error}</span>
            : (
              <>
                {check.ship && !remote ? (
                  <button type="button" className="cursor-pointer text-(--eu-ink) hover:text-(--eu-accent)"
                    title="Open this ship's terminal (run +code there to log in)" onClick={() => openTerminal(selected?.pier ?? check.ship!)}>
                    SHIP <b>{check.ship}</b> ▸
                  </button>
                ) : (
                  <span>SHIP <b>{check.ship ?? 'No Urbit'}</b></span>
                )}
                <span>{remote ? <>HOST <b>{hostOf(check.origin!)}</b></> : <>PORT <b>{check.port}</b></>}</span>
                <span className="text-(--eu-muted)">
                  {apps.length} apps — {count('up')} running, {count('login')} need login
                </span>
              </>
            )}
        </div>
        <div className="flex shrink-0 gap-2">
          <Button onClick={openMenu}>Menu</Button>
          <Button onClick={refresh}>Refresh</Button>
          <Button onClick={() => lg.authenticate()}>Authenticate</Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-72 shrink-0 flex-col gap-2 border-r border-(--eu-border-soft) p-3">
          {selected?.started && <Uptime started={selected.started} />}
          <div className="flex gap-2">
            <Input className="min-w-0 flex-1" type="search" placeholder="Search apps" aria-label="Search apps" spellCheck={false}
              value={query} onChange={(e) => setQuery(e.target.value)} />
            <Button title="Add an app" aria-label="Add an app" onClick={() => toggleAdd(!adding)}>+</Button>
          </div>
          {addForm}
          <Err>{error}</Err>
          <p role="status" className="m-0 text-(--eu-mint) empty:hidden font-(family-name:--eva-mono)">{note}</p>
          <nav className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
            {shown.map((a) => (
              <button
                key={a.name + a.url}
                type="button"
                title={a.url}
                className={`flex shrink-0 cursor-pointer flex-col items-start gap-1.5 border-2 bg-(--eu-surface) p-2.5 text-left text-(--eu-ink) hover:border-(--eu-accent) ${
                  open?.url === a.url ? 'border-(--eu-accent)' : 'border-(--eu-border-soft)'
                } ${a.state === 'missing' || a.state === 'offline' ? 'opacity-55' : ''}`}
                onClick={() => setOpen(a)}
                onContextMenu={(e) => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY, app: a }); }}
              >
                <b className="text-base tracking-wide font-(family-name:--eva-telop)">{a.name}</b>
                <EvaStatusPlate tone={TONES[a.state] ?? 'neutral'} live={false}
                  label={(LABELS[a.state] ?? a.state) + (a.code ? ` (${a.code})` : '')} />
              </button>
            ))}
          </nav>
          <div className="flex shrink-0 flex-wrap gap-2 pt-1">
            {remote ? (
              <Button title="Let go of this ship; it keeps running" onClick={async () => { await lg.detach(); leave(); }}>Detach</Button>
            ) : (
              <Button variant="emergency" disabled={p.shuttingDown} onClick={p.shutdown}>Shutdown</Button>
            )}
            <Button
              title="Stop serving this dashboard; ships keep running"
              onClick={async () => {
                if (!confirm('Stop the dashboard? Your ships keep running.')) return;
                const { error: err } = await lg.stopDashboard();
                if (err) setError(err); else setStopped(true);
              }}
            >
              Stop Dashboard
            </Button>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          {open ? (
            <>
              <div className="flex items-center justify-between gap-3 border-b border-(--eu-border-soft) px-3 py-1 text-xs font-(family-name:--eva-mono)">
                <span className="truncate text-(--eu-muted)">{open.name} — {open.url}</span>
                <a className="shrink-0 underline" href={open.url} target="_blank" rel="noreferrer">Open in new tab</a>
              </div>
              <iframe key={open.url} src={open.url} title={open.name} className="min-h-0 flex-1 border-0 bg-white"
                allow="clipboard-read; clipboard-write; fullscreen" />
            </>
          ) : (
            <p className="m-auto text-(--eu-muted) font-(family-name:--eva-mono)">Select an app on the left.</p>
          )}
        </div>
      </div>
      {ctxMenu}
    </section>
  );

  if (stopped) {
    return (
      <Center>
        <Title>Dashboard stopped</Title>
        <p className="m-0 text-(--eu-muted) font-(family-name:--eva-mono)">Your ships keep running. Run lookinglass --service to serve it again.</p>
      </Center>
    );
  }

  if (service) return serviceLayout;

  return (
    <section className="pb-16">
      <header className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Sigil className="size-10" />
          <Title>lookinglass</Title>
          {shipSelect}
          {selected?.started && <Uptime started={selected.started} />}
        </div>
        <div className="flex gap-2">
          <Button onClick={openMenu}>Menu</Button>
          <Button onClick={refresh}>Refresh</Button>
          <Button onClick={() => lg.authenticate()}>Authenticate</Button>
          <Button onClick={() => window.close()}>Close</Button>
        </div>
      </header>

      {!check ? (
        <p className="m-0 mb-3 text-(--eu-muted) font-(family-name:--eva-mono)">Checking…</p>
      ) : check.error ? (
        <p className="m-0 mb-3 text-(--eu-muted) font-(family-name:--eva-mono)">Cannot read app list: {check.error}</p>
      ) : (
        <div className="mb-3">
          <div className="grid grid-cols-2 gap-2 border border-(--eu-border-soft) bg-(--eu-surface) sm:grid-cols-4">
            {check.ship && remote ? (
              <EvaStatTile label="SHIP" value={check.ship} tone="ok" caption="hosted ship" />
            ) : check.ship ? (
              <button type="button" className="cursor-pointer text-left hover:bg-(--eu-surface-2)"
                title="Open this ship's terminal (run +code there to log in)" onClick={() => openTerminal(selected?.pier ?? check.ship!)}>
                <EvaStatTile label="SHIP" value={check.ship} tone="ok" caption="open terminal ▸" />
              </button>
            ) : (
              <EvaStatTile label="SHIP" value="No Urbit" tone="warn" caption="" />
            )}
            {remote ? (
              <div className="min-w-0 overflow-hidden [&_b]:text-[26px]" title={check.origin}>
                <EvaStatTile label="HOST" value={hostOf(check.origin!)} caption="" />
              </div>
            ) : (
              <EvaStatTile label="PORT" value={check.port} caption="" />
            )}
            <EvaStatTile label="APPS" value={apps.length} caption={`${count('up')} running`} />
            <EvaStatTile label="LOGIN" value={count('login')} tone={count('login') ? 'warn' : 'default'}
              caption={count('login') ? 'press Authenticate' : 'none needed'} />
          </div>
          <p className="m-0 mt-1 text-xs text-(--eu-muted) font-(family-name:--eva-mono)">
            {apps.length} apps from {check.file} — {count('up')} running, {count('login')} need login
            {count('login') ? ' (press Authenticate to log in)' : ''}
          </p>
        </div>
      )}

      <p role="status" className="m-0 mb-2 text-(--eu-mint) empty:hidden font-(family-name:--eva-mono)">{note}</p>

      <div className="mb-3 flex gap-2">
        <Input className="flex-1" type="search" placeholder="Search apps" aria-label="Search apps" spellCheck={false}
          value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button title="Add an app" aria-label="Add an app" onClick={() => toggleAdd(!adding)}>+</Button>
      </div>

      {addForm}

      <Err>{error}</Err>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2.5">
        {shown.map((a) => (
          <button
            key={a.name + a.url}
            type="button"
            title={a.url}
            className={`flex cursor-pointer flex-col items-start gap-2 border-2 border-(--eu-border-soft) bg-(--eu-surface) p-3 text-left text-(--eu-ink) hover:border-(--eu-accent) ${
              a.state === 'missing' || a.state === 'offline' ? 'opacity-55' : ''
            }`}
            onClick={() => lg.open(a.name)}
            onContextMenu={(e) => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY, app: a }); }}
          >
            <b className="text-base tracking-wide font-(family-name:--eva-telop)">{a.name}</b>
            <EvaStatusPlate tone={TONES[a.state] ?? 'neutral'} live={false}
              label={(LABELS[a.state] ?? a.state) + (a.code ? ` (${a.code})` : '')} />
          </button>
        ))}
      </div>

      {ctxMenu}

      <label className="eu-switch-row fixed bottom-5 left-5 !w-auto !gap-3" title="Hide this window while an app is open">
        <span className="eu-field-label">Stealth</span>
        <button
          type="button" role="switch" aria-checked={stealth} aria-label="Stealth" className="eu-switch"
          onClick={() => { setStealth(!stealth); lg.setStealth(!stealth); }}
        >
          <span className="eu-switch-thumb" />
        </button>
      </label>
      {remote ? (
        <Button className="fixed right-5 bottom-5" title="Let go of this ship; it keeps running"
          onClick={async () => { await lg.detach(); leave(); }}>
          Detach
        </Button>
      ) : (
        <Button variant="emergency" className="fixed right-5 bottom-5" disabled={p.shuttingDown} onClick={p.shutdown}>
          Shutdown
        </Button>
      )}
    </section>
  );
}

const two = (n: number) => String(n).padStart(2, '0');

// Time since the ship was booted, in the EVA-UI countdown style. The digits are one
// number then two pairs, so it reads H:MM:SS under 10 hours and D:HH:MM after (capped at 9:23:59).
export function uptimeParts(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 10 * 3600) return { unit: 'H:MM:SS', a: Math.floor(total / 3600), b: Math.floor(total / 60) % 60, c: total % 60 };
  const mins = Math.min(Math.floor(total / 60), 9 * 1440 + 23 * 60 + 59);
  return { unit: 'D:HH:MM', a: Math.floor(mins / 1440), b: Math.floor(mins / 60) % 24, c: mins % 60 };
}

function Uptime({ started }: { started: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [started]);
  const { unit, a, b, c } = uptimeParts(now - started);
  return (
    <div className="eu-countdown-chassis w-[190px]" title="Time since this ship was booted">
      <div className="eu-cd-beam-top !h-1.5" />
      <div className="px-2 pt-1 pb-1.5">
        <div className="eu-cd-head"><span className="eu-cd-en">UPTIME {unit}</span></div>
        <EvaCountdownDigits className="eu-cd-svg !h-[44px]" mins={String(a)} secs={two(b)} centis={two(c)} />
      </div>
    </div>
  );
}

// The ship's own terminal (the dojo), kept alive by ptyhost.js. Fixed 90x30 to match the pty.
function TerminalView({ go, ship }: Nav & { ship: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const term = new Terminal({
      cols: 90, rows: 30, cursorBlink: true, fontSize: 12, fontFamily: '"JetBrains Mono", monospace',
      theme: { background: '#24284d', foreground: '#f4f0e6', cursor: '#f4f0e6', selectionBackground: '#6971a5aa' },
    });
    term.open(host.current!);
    term.focus();
    const typed = term.onData((data) => lg.termInput(data));
    const stop = lg.onTermData((data: Uint8Array) => term.write(data));
    lg.termOpen(ship).then((r: { error?: string }) => { if (r.error) setError(r.error); });
    return () => { typed.dispose(); stop(); lg.termClose(); term.dispose(); };
  }, [ship]);

  return (
    <section className="flex min-h-[calc(100dvh-40px)] flex-col items-center gap-3">
      <header className="flex w-full items-center justify-between">
        <Title>{ship}</Title>
        <Button onClick={() => go('apps')}>Back</Button>
      </header>
      <Err>{error}</Err>
      <div ref={host} hidden={!!error} className="max-w-full overflow-auto border-2 border-(--eu-border-soft) bg-[#24284d] p-2" />
    </section>
  );
}
