# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.1] - 2026-12-11

### Fixed

- The code of conduct is now the unchanged Contributor Covenant 3.0 text, with only the reporting contact filled in.

## [0.1.0] - 2026-12-11

First release.

### Added

- Mascots walk, climb the screen edges and sit on every visible window, not only the active one.
- Mascots ride along with moving windows and fall when their window closes.
- Windows right under the bar are ignored, so mascots stay visible.
- Drag a mascot with the mouse and throw it.
- Mascots can carry and throw floating windows. Tiled windows are never moved, and windows stay on screen.
- Loading of Shimeji-EE packs from `~/.local/share/shijima-hypr/mascots`.
- Layer-shell overlay with click-through on transparent pixels around a mascot.
- The overlay hides and the simulation pauses while every monitor shows a fullscreen window.
- Right-click menu with clone, behaviour, dismiss, dismiss all, pause or resume, and spawn. It closes by itself after 8 seconds.
- IPC functions `spawn`, `dismissAll`, `pause`, `resume`, `toggle`, `count` and `templates`.
- Config file `~/.config/shijima-hypr/config.json`.
- `shijima-hypr` launcher and install rules.

### Known limitations

- Zip and rar archives cannot be imported.
- There is no sound.
- There is no HTTP API.
- Multi-monitor support is untested.
- No mascot pack is bundled.

[Unreleased]: https://github.com/Blackwolf1337/shijima-hypr/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/Blackwolf1337/shijima-hypr/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/Blackwolf1337/shijima-hypr/releases/tag/v0.1.0
