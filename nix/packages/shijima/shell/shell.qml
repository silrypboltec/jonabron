//@ pragma Env QS_NO_RELOAD_POPUP=1

pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import Shijima

ShellRoot {
    id: root

    readonly property string configPath: (Quickshell.env("XDG_CONFIG_HOME") || (Quickshell.env("HOME") + "/.config")) + "/shijima-hypr/config.json"

    // Set once the config file was read or found missing, so the start mascots use the configured pack folder.
    property bool configReady: false
    property bool started: false
    // Engine default of mascotDir, taken before the config first changes it, so "" can restore it.
    property string defaultMascotDir: ""
    property bool defaultDirKnown: false

    function applyConfig() {
        if (!defaultDirKnown) {
            defaultMascotDir = mascotEngine.mascotDir;
            defaultDirKnown = true;
        }
        mascotEngine.maxCount = Math.max(1, Math.round(Number(cfg.maxCount) || 20));
        mascotEngine.breeding = !!cfg.breeding;
        mascotEngine.windowMoving = !!cfg.windowMoving;
        mascotEngine.scale = Number(cfg.scale) > 0 ? Number(cfg.scale) : 1.0;

        // setMascotDir reloads the templates synchronously
        const dir = cfg.mascotDir ? String(cfg.mascotDir) : defaultMascotDir;
        if (dir !== mascotEngine.mascotDir)
            mascotEngine.mascotDir = dir;
    }

    function configReadyNow() {
        applyConfig();
        configReady = true;
        tryStart();
    }

    // Spawns the configured start mascots once, after the config and the templates are both there. Called
    // right after the config is applied, and again on templatesChanged in case no templates were loaded yet.
    function tryStart() {
        if (started || !configReady || mascotEngine.templates.length === 0)
            return;
        started = true;
        const names = Array.isArray(cfg.mascots) ? cfg.mascots : [];
        let spawned = 0;
        for (const n of names) {
            const name = String(n);
            if (name === "@default" || mascotEngine.templates.indexOf(name) < 0)
                continue;
            if (mascotEngine.spawn(name) >= 0)
                spawned++;
        }
        if (spawned === 0)
            mascotEngine.spawn(mascotEngine.templates[0]);
    }

    function spawnByName(name: string): int {
        if (mascotEngine.templates.length === 0)
            return -1;
        const n = (!name || name === "@default") ? mascotEngine.templates[0] : name;
        return mascotEngine.spawn(n);
    }

    NaitreWorld {
        id: naitreWorld
    }

    MascotEngine {
        id: mascotEngine

        world: naitreWorld

        onTemplatesChanged: root.tryStart()
        onError: message => console.warn("shijima-hypr:", message)
    }

    FileView {
        id: file

        path: root.configPath
        watchChanges: true
        printErrors: false
        onFileChanged: reload()
        onLoaded: root.configReadyNow()
        onLoadFailed: error => {
            if (error !== FileViewError.FileNotFound)
                console.warn("shijima-hypr: cannot read", root.configPath);
            root.configReadyNow();
        }
        onAdapterUpdated: {
            if (root.configReady)
                root.applyConfig();
        }

        JsonAdapter {
            id: cfg

            property var mascots: ["@default"]
            property int maxCount: 20
            property bool breeding: true
            property bool windowMoving: true
            property real scale: 1.0
            property string mascotDir: ""
        }
    }

    Overlay {
        engine: mascotEngine
        world: naitreWorld
    }

    // qs -p <shell dir> ipc call shijima <function> [args]
    IpcHandler {
        target: "shijima"

        function spawn(name: string): string {
            const id = root.spawnByName(name);
            return id >= 0 ? String(id) : "error: unknown mascot or limit reached";
        }
        function dismissAll(): void {
            mascotEngine.dismissAll();
        }
        function pause(): void {
            mascotEngine.running = false;
        }
        function resume(): void {
            mascotEngine.running = true;
        }
        function toggle(): void {
            mascotEngine.running = !mascotEngine.running;
        }
        function count(): int {
            return mascotEngine.count;
        }
        function templates(): string {
            return mascotEngine.templates.join(",");
        }
    }
}
