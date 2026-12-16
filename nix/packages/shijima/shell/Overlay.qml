pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Wayland
import Shijima

// One transparent overlay layer per screen. The input mask holds only the opaque boxes of the sprites shown
// on that screen, so clicks anywhere else reach the windows below. Model coordinates are global, each layer subtracts its
// screen origin.
Scope {
    id: root

    required property MascotEngine engine
    required property NaitreWorld world

    // Name of the screen whose overlay has the context menu open, "" when none. Only one menu is open at a
    // time; opening one closes the others.
    property string menuScreen: ""

    Variants {
        model: Quickshell.screens

        PanelWindow {
            id: win

            required property ShellScreen modelData

            property bool fullscreenHere: false
            // Bumped when the Repeater adds or removes a sprite, so the mask list is rebuilt. Deferred, because
            // itemAt still returns a removed item while itemRemoved is emitted.
            property int spriteRev: 0
            readonly property bool menuHere: root.menuScreen === modelData.name

            function bumpSprites() {
                spriteRev++;
            }

            function finishDrags() {
                for (let i = 0; i < sprites.count; i++) {
                    const s = sprites.itemAt(i);
                    if (s)
                        s["finishDrag"]();
                }
            }

            function popupMenu(id: int, x: real, y: real) {
                root.menuScreen = modelData.name;
                menu.popup(id, x, y);
            }

            function updateFullscreen() {
                fullscreenHere = root.world.fullscreenOn(modelData.name);
            }

            // Region items of the sprites currently shown here; reads each sprite's `shown`, so the binding
            // follows visibility changes too.
            function spriteRegions(rev: int): list<Region> {
                const out = [];
                for (let i = 0; i < sprites.count; i++) {
                    const s = sprites.itemAt(i);
                    if (s && s["shown"])
                        out.push(s["maskRegion"]);
                }
                return out;
            }

            screen: modelData
            anchors.top: true
            anchors.bottom: true
            anchors.left: true
            anchors.right: true
            exclusionMode: ExclusionMode.Ignore
            color: "transparent"
            visible: root.engine.count > 0 && !fullscreenHere
            mask: menu.open ? fullRegion : spriteRegion
            WlrLayershell.namespace: "shijima-hypr"
            WlrLayershell.layer: WlrLayer.Overlay
            WlrLayershell.keyboardFocus: WlrKeyboardFocus.None

            property Region fullRegion: Region {
                item: menu
            }
            property Region spriteRegion: Region {
                regions: win.spriteRegions(win.spriteRev)
            }

            onVisibleChanged: {
                if (!visible) {
                    finishDrags();
                    menu.close();
                }
            }
            onMenuHereChanged: {
                if (!menuHere)
                    menu.close();
            }
            Component.onCompleted: updateFullscreen()

            Connections {
                target: root.world

                function onFullscreenChanged() {
                    win.updateFullscreen();
                }
                function onMonitorsChanged() {
                    win.updateFullscreen();
                }
            }

            Repeater {
                id: sprites

                model: root.engine
                onItemAdded: Qt.callLater(win.bumpSprites)
                onItemRemoved: Qt.callLater(win.bumpSprites)

                delegate: Image {
                    id: sprite

                    required property var model
                    required property int mascotId
                    required property string monitor

                    // While held, the sprite stays shown on the screen where the drag started, so the pointer
                    // grab survives the mascot crossing to another monitor (it is then drawn off this layer).
                    readonly property bool shown: sprite.model.visible && (monitor === win.modelData.name || mouse.held)
                    property Region maskRegion: Region {
                        item: hit
                    }

                    function finishDrag() {
                        mouse.finishDrag();
                    }

                    visible: shown
                    x: sprite.model.x - win.modelData.x
                    y: sprite.model.y - win.modelData.y
                    z: sprite.model.dragging ? 1 : 0
                    width: sprite.model.width
                    height: sprite.model.height
                    source: sprite.model.source
                    mirror: sprite.model.mirrored
                    fillMode: Image.Stretch
                    smooth: false
                    cache: true
                    asynchronous: false

                    Component.onDestruction: {
                        mouse.finishDrag();
                        if (menu.open && menu.mascotId === mascotId)
                            menu.close();
                    }

                    // Bounding box of the frame's non-transparent pixels. The input mask covers only this box:
                    // a press delivered to the layer is never passed on to the window below, even when the
                    // MouseArea ignores it.
                    Item {
                        id: hit

                        x: sprite.model.opaqueX
                        y: sprite.model.opaqueY
                        width: sprite.model.opaqueWidth
                        height: sprite.model.opaqueHeight

                        MouseArea {
                            id: mouse

                            property bool held: false

                            // Global layout position of a point local to this MouseArea. mapToItem uses the item's
                            // position at the moment of the call, and Qt computed mouse.x/y against that same position
                            // when it delivered the event, so the result stays right while the sprite moves under the
                            // cursor between events.
                            function toGlobal(mx: real, my: real): point {
                                const p = mapToItem(null, mx, my);
                                return Qt.point(p.x + win.modelData.x, p.y + win.modelData.y);
                            }

                            function finishDrag() {
                                if (!held)
                                    return;
                                held = false;
                                root.engine.endDrag();
                            }

                            anchors.fill: parent
                            acceptedButtons: Qt.LeftButton | Qt.RightButton
                            hoverEnabled: false
                            preventStealing: true

                            onPressed: ev => {
                                const g = toGlobal(ev.x, ev.y);
                                // No opaque pixel of any mascot here (a transparent spot inside the box): ignore the
                                // press. It is still not passed on to other clients.
                                const id = root.engine.mascotAt(g.x, g.y);
                                if (id < 0) {
                                    ev.accepted = false;
                                    return;
                                }
                                if (ev.button === Qt.RightButton) {
                                    const w = mapToItem(null, ev.x, ev.y);
                                    win.popupMenu(id, w.x, w.y);
                                    return;
                                }
                                held = true;
                                root.engine.startDrag(id, g.x, g.y);
                            }
                            onPositionChanged: ev => {
                                if (!held)
                                    return;
                                const g = toGlobal(ev.x, ev.y);
                                root.engine.moveDrag(g.x, g.y);
                            }
                            onReleased: ev => {
                                if (ev.button === Qt.LeftButton)
                                    finishDrag();
                            }
                            onPressedChanged: {
                                if (!pressed)
                                    finishDrag();
                            }
                            onCanceled: finishDrag()
                        }
                    }
                }
            }

            MascotMenu {
                id: menu

                anchors.fill: parent
                z: 100
                engine: root.engine
                onOpenChanged: {
                    if (!open && win.menuHere)
                        root.menuScreen = "";
                }
            }
        }
    }
}
