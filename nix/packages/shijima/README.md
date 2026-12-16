<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="docs/images/logo-light.svg">
    <img src="docs/images/logo.svg" width="112" alt="shijima-hypr logo">
  </picture>
</p>

<h1 align="center">shijima-hypr</h1>

<p align="center">A desktop mascot (Shimeji) for Naitre (a MangoWC fork, wlroots) that walks on your windows.</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-blue?style=flat-square" alt="License: GPL-3.0"></a>
  <img src="https://img.shields.io/badge/Naitre-dwl--ipc-58e1ff?style=flat-square" alt="Naitre, dwl-ipc">
  <img src="https://img.shields.io/badge/Quickshell-Qt%206-green?style=flat-square" alt="Quickshell, Qt 6">
  <img src="https://img.shields.io/badge/platform-Linux-lightgrey?style=flat-square" alt="Platform: Linux">
</p>

<p align="center"><img src="docs/images/hero.webp" width="900" alt="Two mascots sitting on the top edge of a terminal window on a desktop"></p>

- Mascots walk on the screen, climb its edges, and sit and walk on the focused window of each monitor.
- They ride along when that window moves and fall when it closes or loses focus.
- You can drag a mascot with the mouse and throw it.
- Mascots can carry and throw the focused window if it is floating. Tiled windows are never moved.
- Loads standard Shimeji-EE mascot packs.
- Drawn in a layer-shell overlay. Clicks next to a mascot pass through to the windows below, and the overlay hides while a window is fullscreen.

The simulation comes from [libshijima](https://github.com/pixelomer/libshijima) by pixelomer, the library behind Shijima-Qt. It is included as a git submodule in `external/libshijima`. A small Quickshell config in `shell/` draws the mascots.

## Download

There are no binaries. [Releases](https://github.com/Blackwolf1337/shijima-hypr/releases) on GitHub contain the source only, so build it yourself.

## Requirements

- Linux
- Naitre (MangoWC fork with dwl-ipc-unstable-v2) and its `hud-msg` command in `PATH`
- Quickshell 0.3
- Qt 6.5 or newer
- CMake 3.21 or newer
- A C++17 compiler
- Ninja (optional)

## Building

```sh
git clone --recurse-submodules https://github.com/Blackwolf1337/shijima-hypr.git
cd shijima-hypr
cmake -S . -B build -G Ninja
ninja -C build
```

The QML module ends up in `build/qml/Shijima`.

To install it instead, run:

```sh
cmake --install build --prefix ~/.local
```

This puts the plugin in `lib/shijima-hypr/qml/Shijima`, the shell in `share/shijima-hypr/shell` and a launcher in `bin/shijima-hypr`, all below the prefix.

## Running

```sh
shijima-hypr
```

The launcher starts one detached instance. `shijima-hypr ipc <function> [args]` calls an IPC function (see below) and `shijima-hypr kill` stops it. It also works from the build tree: run `bin/shijima-hypr` from the clone, with `build/` next to it. After `cmake --install`, make sure `~/.local/bin` is in your `PATH`.

To start it with your session, run `shijima-hypr` from your Naitre autostart, e.g. `exec-once=shijima-hypr`.

Without the launcher, you can start the shell directly:

```sh
QML_IMPORT_PATH=$PWD/build/qml qs -p $PWD/shell
```

Drag a mascot with the left mouse button. A right click opens its menu: clone, pick a behaviour, dismiss, dismiss all, pause or resume, and spawn another pack.

## Mascot packs

No pack is bundled, because the artwork of the classic default mascot has no clear licence for redistribution. Put unpacked Shimeji-EE folders here:

```
~/.local/share/shijima-hypr/mascots/<name>/
```

Each folder needs `actions.xml`, `behaviors.xml` and an `img/` directory. Archives (zip, rar) must be unpacked first.

## Configuration

The file is `~/.config/shijima-hypr/config.json`. It is never created for you, it is reloaded when it changes, and every key is optional.

| Key | Default | Meaning |
|-----|---------|---------|
| `mascots` | `["@default"]` | Packs to start with. `@default` is the first pack found. |
| `maxCount` | `20` | Maximum number of mascots. Clones and spawns stop there. |
| `breeding` | `true` | Whether mascots may clone themselves. |
| `windowMoving` | `true` | Whether mascots may carry and throw floating windows. |
| `scale` | `1.0` | Sprite size factor. |
| `mascotDir` | `""` | Pack folder. Empty means the default folder above. |

Example:

```json
{
  "mascots": ["@default"],
  "maxCount": 10,
  "scale": 1.5
}
```

## IPC

```sh
qs -p <path to shell> ipc call shijima <function> [args]
```

| Function | Effect |
|----------|--------|
| `spawn <name>` | Spawns a mascot of that pack and returns its id. `@default` or no name uses the first pack. |
| `dismissAll` | Removes all mascots. |
| `pause` | Pauses the simulation. |
| `resume` | Resumes it. |
| `toggle` | Switches between paused and running. |
| `count` | Returns the number of mascots. |
| `templates` | Returns the available pack names, separated by commas. |

## Limitations

- Importing zip or rar archives is not supported.
- There is no sound.
- There is no HTTP API.
- Naitre's IPC reports only the focused window of each monitor (no window list, no window ids, no cursor). Mascots only see that window and fall when focus moves elsewhere.
- Only the focused floating window can be carried or thrown, via relative `hud-msg -d movewin` calls (untested on a live floating window).
- Window ids are guessed from app id and geometry.
- Layer-shell bars are unknown: the whole screen is the work area.
- The cursor position is only known while the pointer is over our surface.
- Fullscreen is only noticed while the fullscreen window has focus.
- Multi-monitor support is written for but untested.

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Please report security problems privately, not in a public issue. See [SECURITY.md](SECURITY.md).

## Credits

- [libshijima](https://github.com/pixelomer/libshijima) and Shijima-Qt by pixelomer
- Shimeji-ee by Kilkakon
- The original Shimeji by Group Finity

## License

GPL-3.0, see `LICENSE`.
