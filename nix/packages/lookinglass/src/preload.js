const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('lookinglass', {
  check: () => ipcRenderer.invoke('apps:check'),
  open: (name) => ipcRenderer.invoke('apps:open', name),
  add: (name, path) => ipcRenderer.invoke('apps:add', name, path),
  remove: (name, url) => ipcRenderer.invoke('apps:remove', name, url),
  getColors: () => ipcRenderer.invoke('colors:get'),
  setColors: (mode) => ipcRenderer.invoke('colors:set', mode),
  getStealth: () => ipcRenderer.invoke('stealth:get'),
  setStealth: (on) => ipcRenderer.invoke('stealth:set', on),
  unchain: (name, url) => ipcRenderer.invoke('apps:unchain', name, url),
  pending: () => ipcRenderer.invoke('unchained:pending'),
  attach: (port) => ipcRenderer.invoke('ship:attach', port),
  jumpstart: (name, file, port, ames) => ipcRenderer.invoke('ship:jumpstart', name, file ? webUtils.getPathForFile(file) : '', port, ames),
  boot: (name, port, ames) => ipcRenderer.invoke('ship:boot', name, port, ames),
  running: () => ipcRenderer.invoke('ship:running'),
  piers: () => ipcRenderer.invoke('ship:piers'),
  progress: () => ipcRenderer.invoke('ship:progress'),
  authenticate: () => ipcRenderer.invoke('ship:authenticate'),
  termOpen: (ship) => ipcRenderer.invoke('term:open', ship),
  termClose: () => ipcRenderer.invoke('term:close'),
  termInput: (data) => ipcRenderer.send('term:input', data),
  onTermData: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('term:data', handler);
    return () => ipcRenderer.removeListener('term:data', handler);
  },
  attachRemote: (address) => ipcRenderer.invoke('ship:attachRemote', address),
  remotes: () => ipcRenderer.invoke('ship:remotes'),
  forgetRemote: (origin) => ipcRenderer.invoke('ship:forgetRemote', origin),
  detach: () => ipcRenderer.invoke('ship:detach'),
  shutdown: () => ipcRenderer.invoke('ship:shutdown'),
});
