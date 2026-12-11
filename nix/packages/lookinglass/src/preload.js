const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('lookinglass', {
  check: () => ipcRenderer.invoke('apps:check'),
  open: (name) => ipcRenderer.invoke('apps:open', name),
  add: (name, path) => ipcRenderer.invoke('apps:add', name, path),
  remove: (name, url) => ipcRenderer.invoke('apps:remove', name, url),
  getStealth: () => ipcRenderer.invoke('stealth:get'),
  setStealth: (on) => ipcRenderer.invoke('stealth:set', on),
  unchain: (name, url) => ipcRenderer.invoke('apps:unchain', name, url),
  pending: () => ipcRenderer.invoke('unchained:pending'),
  attach: (port) => ipcRenderer.invoke('ship:attach', port),
  jumpstart: (name, file) => ipcRenderer.invoke('ship:jumpstart', name, file ? webUtils.getPathForFile(file) : ''),
  boot: (name, port) => ipcRenderer.invoke('ship:boot', name, port),
  running: () => ipcRenderer.invoke('ship:running'),
  piers: () => ipcRenderer.invoke('ship:piers'),
  progress: () => ipcRenderer.invoke('ship:progress'),
  authenticate: () => ipcRenderer.invoke('ship:authenticate'),
  shutdown: () => ipcRenderer.invoke('ship:shutdown'),
});
