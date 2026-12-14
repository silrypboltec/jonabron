# lookinglass

Electron desktop wrapper for Urbit's localhost web apps. Packaged with Nix (root flake `jonabron` calls `default.nix` via `callPackage`).

## Layout
- `src/main.js` – Electron main: windows, IPC handlers (`handle(...)`), ship target state, probing, tray/unchained mode.
- `src/preload.js` – `window.lookinglass` bridge (every IPC call is listed here).
- `src/urbit.js` – ship logic, no Electron imports (testable): ports, probes, launch, `running.json`, `remotes.json`.
- `src/ptyhost.js` – detached helper that keeps a ship's terminal alive (see Terminal).
- `src/apps.js`, `config.js`, `unchained.js` – app list parsing, `~/.lookinglass/deskns.md` editing, unchained sessions.
- `ui/` – React + Tailwind v4 UI built by Vite into `dist/` (`ui/App.tsx` holds all views, `ui/ui.tsx` small wrappers).
- `ui/components/evangelion/` – vendored EVA-UI registry (`https://www.ff.bio/r/eva-all.json` + `eva-ui.json`), theme `original`.
- `test/*.test.js` – `npm test` (node:test). State lives in `~/.lookinglass/` (`ships/`, `logs/`, `term/`, `running.json`, `remotes.json`).

## Build / run
- `npm start` = `vite build && electron .`. Electron is NOT an npm dependency: nixpkgs provides it (`nix-build default.nix`, or `nix build .#lookinglass` from the repo root).
- `default.nix` uses `buildNpmPackage`. After any `package-lock.json` change, recompute `npmDepsHash`: `nix run nixpkgs#prefetch-npm-deps -- package-lock.json`.
- Flakes only see git-tracked files: `git add` new files (`ui/`, `package-lock.json`, `vite.config.js`, `src/ptyhost.js`). `node_modules`, `dist`, `result` are not committed.
- The runtime wrapper needs `util-linux` (`script`) on PATH; the Nix sandbox has no pty, so the terminal test auto-skips there.

## Architecture decisions
- **Target ship** = local port (`getPort()`) or remote origin (`getRemote()`); `getOrigin()` is the single source for opening/probing/logging in. `setPort`/`setRemote` go through `switchTo`, which closes app windows when the origin changes. `deskns.md` only ever holds localhost URLs; `withOrigin` rewrites them, `toLocal` converts back (unchain/add).
- **Remote ships**: probe `/~/host` and accept a bare `~ship` body (not the `Server` header: nginx rewrites it). Never shut down or "shackle" them (Shutdown becomes Detach). Only the origin is kept (no path prefix); `localhost` addresses are refused (use the port field).
- **Terminal**: ships are launched via `launchTerminal` → `ptyhost.js` (run with `ELECTRON_RUN_AS_NODE=1`) → `script -qefc` (pty, fixed 90x30, `SHELL=/bin/sh`). The host serves a unix socket (`~/.lookinglass/term/<pier>.sock`, replays last 256 KB) so the terminal survives lookinglass restarts; the renderer embeds xterm.js (SHIP tile click). No `-t` flag any more. Ships started before this (headless) have no terminal.
- **Running ships**: `running.json` = `{pier: {port, ames, started, pid}}`. A silent ship is only hidden; it is forgotten only when its `pid` is dead (re-read before writing). Do NOT prune on a failed probe: ships still booting or busy fail probes (this caused the missing Attach list / dropdown bug).
- **Boot** takes HTTP and Ames ports (digits only, 1–65535, empty = 8080 / 34343) → `--http-port` / `--ames-port`. Uptime clock = time since `started`, shown with the EVA countdown digits (one leading digit only, so `H:MM:SS`, then `D:HH:MM`, capped).
- **Service mode** (`lookinglass --service`): no windows; `src/service.js` serves `dist/` and POST `/api/<channel>` (the same `handle(...)` functions as IPC, via the `handlers` map) on 127.0.0.1:9956, plus an SSE terminal stream. `ui/webBridge.ts` installs `window.lookinglass` (with `service: true`) when there is no preload; the UI then embeds apps in an iframe (sidebar layout in `Apps`) and shows "Stop Dashboard". Requests need a matching Host/Origin and JSON content type (anti-CSRF/DNS rebinding). Probes carry only the browser's `urbauth-*` cookies (AsyncLocalStorage, never for remote ships), since logins happen in the browser. Ships may not use port 9956 (`startShip`).
- **UI/window**: no menu bar in any window (`setMenuBarVisibility(false)` in `browser-window-created`, `autoHideMenuBar: false`) so Alt does nothing; scrollbars hidden via `index.css` and `insertCSS` on every web contents.
- Errors cross IPC as `{ error }` (the `handle` wrapper); the UI shows them as written.

## Gotchas
- Fonts come from `@fontsource` (bundled, offline); the registry's `next/font` file was replaced by `fonts.css`. CSP is `default-src 'self'` (+ inline styles), so Vite keeps `assetsInlineLimit: 0`.
- Tailwind v4 arbitrary vars: `text-(--eu-muted)`, `font-(family-name:--eva-mono)`; `.eu-*` classes are unlayered so they beat utilities (use `!` to override).
- `innerText` in UI tests is uppercase (CSS text-transform): compare case-insensitively.
- Visual/e2e checks: Xvfb + the nixpkgs Electron with `--remote-debugging-port`, driven over CDP; fake ships are small node scripts (HTTP `/~/host` + a stdin prompt). Old Electron store paths get garbage-collected: take the path from `nix-build default.nix` output's `bin/lookinglass`.
- `pkill -f <pattern>` can match its own shell command line; use the `[x]yz` bracket trick.

## Open items
- `src/index.html` / `src/renderer.js` (old vanilla UI) are removed from the tree; `README.md` still describes the old UI.
- Vere may rebind to a different HTTP port if the requested one is taken; the recorded port would then be wrong (untested).
