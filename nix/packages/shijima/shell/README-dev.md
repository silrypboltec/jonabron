# shijima-hypr shell (development)

Run against a plugin build: `QML_IMPORT_PATH=<build>/qml qs -p /home/xleuiv/projects/shijima-hypr/shell`

Config: `~/.config/shijima-hypr/config.json`, reloaded on change, never created. Keys and defaults: `mascots` `["@default"]` (start mascots, `@default` is the first pack), `maxCount` 20, `breeding` true, `windowMoving` true, `scale` 1.0, `mascotDir` "" (engine default folder).

IPC: `qs -p <shell dir> ipc call shijima spawn <name>`, plus `dismissAll`, `pause`, `resume`, `toggle`, `count` and `templates`.

Mouse: drag a mascot with the left button, right click opens its menu. Clicks on transparent pixels pass through.
