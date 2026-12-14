// In a browser (`lookinglass --service`) there is no preload: this offers the same
// window.lookinglass, over the HTTP calls served by src/service.js.
/* eslint-disable @typescript-eslint/no-explicit-any */
const w = window as any;

if (!w.lookinglass) {
  let last: { ship?: string | null; port?: number; origin?: string } = {};

  const call = async (channel: string, ...args: unknown[]) => {
    try {
      const res = await fetch(`/api/${encodeURIComponent(channel)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ args }),
      });
      return await res.json();
    } catch {
      return { error: 'lookinglass is not answering. Was the dashboard stopped?' };
    }
  };
  const to = (channel: string) => (...args: unknown[]) => call(channel, ...args);

  // Terminal input must arrive in order, so it goes one request at a time.
  let typing = Promise.resolve<unknown>(undefined);

  w.lookinglass = {
    service: true,
    check: async () => {
      const result = await call('apps:check');
      last = result;
      return result;
    },
    add: to('apps:add'),
    remove: to('apps:remove'),
    getColors: to('colors:get'),
    setColors: to('colors:set'),
    getStealth: to('stealth:get'),
    setStealth: to('stealth:set'),
    unchain: to('apps:unchain'),
    pending: to('unchained:pending'),
    attach: to('ship:attach'),
    jumpstart: async (name: string, file: File | undefined, port: string, ames: string) =>
      call('ship:jumpstart', name, file && { filename: file.name, content: await file.text() }, port, ames),
    boot: to('ship:boot'),
    running: to('ship:running'),
    piers: to('ship:piers'),
    progress: to('ship:progress'),
    // Logging in happens in the browser itself: its cookie is what the embedded apps use.
    authenticate: async () => { window.open(`${last.origin || 'http://localhost:8080'}/~/login`, '_blank'); return {}; },
    termOpen: to('term:open'),
    termClose: to('term:close'),
    termInput: (data: string) => { typing = typing.then(() => call('term:input', data)); },
    onTermData: (cb: (data: Uint8Array) => void) => {
      const source = new EventSource('/api/term/stream');
      source.onmessage = (e) => cb(Uint8Array.from(atob(e.data), (c) => c.charCodeAt(0)));
      return () => source.close();
    },
    attachRemote: to('ship:attachRemote'),
    remotes: to('ship:remotes'),
    forgetRemote: to('ship:forgetRemote'),
    detach: to('ship:detach'),
    shutdown: async () => {
      if (!confirm(`Shut down ${last.ship || 'this ship'} on port ${last.port}?`)) return { cancelled: true };
      return call('ship:shutdown');
    },
    stopDashboard: to('service:stop'),
  };
}
