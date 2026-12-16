pragma ComponentBehavior: Bound

import QtQuick
import Shijima

// Context menu of one mascot, drawn inside the overlay. Fill the overlay with it: while open, the whole item
// takes clicks, and a click outside the panels closes it. It also closes after 8 s without the pointer on a
// panel. Mouse only.
Item {
    id: menu

    required property MascotEngine engine

    property bool open: false
    property int mascotId: -1
    property real clickX: 0
    property real clickY: 0
    // "" (no submenu), "behavior" or "spawn"
    property string sub: ""
    property var subEntries: []
    property real subAnchorY: 0

    readonly property int rowHeight: 24
    readonly property int pad: 4
    readonly property int panelWidth: 180
    readonly property int subWidth: 220
    readonly property bool pointerInside: mainHover.hovered || subHover.hovered

    readonly property var mainEntries: [
        { text: "Clone", act: "clone" },
        { text: "Behaviour", act: "behavior", arrow: true },
        { text: "Dismiss", act: "dismiss" },
        { separator: true },
        { text: "Dismiss all", act: "dismissAll" },
        { text: engine.running ? "Pause" : "Resume", act: "pause" },
        { text: "Spawn", act: "spawn", arrow: true }
    ]

    function popup(id: int, x: real, y: real) {
        mascotId = id;
        clickX = x;
        clickY = y;
        sub = "";
        subEntries = [];
        open = true;
        autoClose.restart();
    }

    function close() {
        open = false;
        sub = "";
        subEntries = [];
        mascotId = -1;
    }

    function openSub(kind: string, rowY: real) {
        if (sub === kind)
            return;
        const names = kind === "behavior" ? engine.behaviors(mascotId) : engine.templates;
        subEntries = names.length > 0 ? names.map(n => ({ text: n, act: kind, value: n })) : [{ text: "(none)", disabled: true }];
        subAnchorY = rowY;
        sub = kind;
    }

    function trigger(entry: var, rowY: real) {
        if (entry.disabled || entry.separator)
            return;
        switch (entry.act) {
        case "clone":
            engine.clone(mascotId);
            break;
        case "dismiss":
            engine.dismiss(mascotId);
            break;
        case "dismissAll":
            engine.dismissAll();
            break;
        case "pause":
            engine.running = !engine.running;
            break;
        case "behavior":
        case "spawn":
            if (entry.value === undefined) {
                openSub(entry.act, rowY);
                return;
            }
            if (entry.act === "behavior")
                engine.runBehavior(mascotId, entry.value);
            else
                engine.spawn(entry.value);
            break;
        }
        close();
    }

    function hovered(entry: var, rowY: real, inSub: bool) {
        if (inSub)
            return;
        if (entry.arrow)
            openSub(entry.act, rowY);
        else if (!entry.separator)
            sub = "";
    }

    visible: open

    // Runs only while the pointer is off the panels; leaving a panel starts it from zero again.
    Timer {
        id: autoClose

        interval: 8000
        running: menu.open && !menu.pointerInside
        onTriggered: menu.close()
    }

    // click outside the panels
    MouseArea {
        anchors.fill: parent
        acceptedButtons: Qt.LeftButton | Qt.RightButton | Qt.MiddleButton
        onPressed: menu.close()
    }

    Rectangle {
        id: mainPanel

        width: menu.panelWidth
        height: mainList.implicitHeight + 2 * menu.pad
        x: Math.max(0, Math.min(menu.clickX, menu.width - width))
        y: Math.max(0, Math.min(menu.clickY, menu.height - height))
        color: Qt.rgba(0x1e / 255, 0x1e / 255, 0x22 / 255, 0.95)
        border.width: 1
        border.color: "#3a3a40"
        radius: 4

        HoverHandler {
            id: mainHover
        }

        // swallow clicks on the panel's padding
        MouseArea {
            anchors.fill: parent
            acceptedButtons: Qt.LeftButton | Qt.RightButton | Qt.MiddleButton
        }

        Column {
            id: mainList

            x: menu.pad
            y: menu.pad
            width: parent.width - 2 * menu.pad

            Repeater {
                model: menu.mainEntries

                delegate: MenuRow {
                    width: mainList.width
                    inSub: false
                    active: modelData.arrow === true && menu.sub === modelData.act
                    onPicked: (entry, rowY) => menu.trigger(entry, rowY)
                    onRowEntered: (entry, rowY, inSub) => menu.hovered(entry, rowY, inSub)
                }
            }
        }
    }

    Rectangle {
        id: subPanel

        readonly property bool fitsRight: mainPanel.x + mainPanel.width + menu.subWidth <= menu.width

        visible: menu.sub !== ""
        width: menu.subWidth
        height: Math.min(subList.contentHeight + 2 * menu.pad, menu.height)
        x: fitsRight ? mainPanel.x + mainPanel.width - 1 : Math.max(0, mainPanel.x - width + 1)
        y: Math.max(0, Math.min(mainPanel.y + menu.subAnchorY, menu.height - height))
        color: mainPanel.color
        border.width: 1
        border.color: "#3a3a40"
        radius: 4

        HoverHandler {
            id: subHover
        }

        MouseArea {
            anchors.fill: parent
            acceptedButtons: Qt.LeftButton | Qt.RightButton | Qt.MiddleButton
        }

        ListView {
            id: subList

            x: menu.pad
            y: menu.pad
            width: parent.width - 2 * menu.pad
            height: parent.height - 2 * menu.pad
            clip: true
            interactive: contentHeight > height
            boundsBehavior: Flickable.StopAtBounds
            model: menu.subEntries

            delegate: MenuRow {
                width: subList.width
                inSub: true
                active: false
                onPicked: (entry, rowY) => menu.trigger(entry, rowY)
            }
        }
    }

    component MenuRow: Rectangle {
        id: row

        required property var modelData
        required property bool inSub
        required property bool active

        readonly property bool isSeparator: modelData.separator === true
        readonly property bool isDisabled: modelData.disabled === true

        signal picked(var entry, real rowY)
        signal rowEntered(var entry, real rowY, bool inSub)

        height: isSeparator ? 9 : 24
        radius: 3
        color: !isSeparator && !isDisabled && (area.containsMouse || active) ? "#34343a" : "transparent"

        Rectangle {
            visible: row.isSeparator
            anchors.verticalCenter: parent.verticalCenter
            x: 4
            width: parent.width - 8
            height: 1
            color: "#3a3a40"
        }

        Text {
            visible: !row.isSeparator
            anchors.verticalCenter: parent.verticalCenter
            x: 8
            width: parent.width - 16 - (arrowText.visible ? arrowText.width + 4 : 0)
            text: row.modelData.text ?? ""
            elide: Text.ElideRight
            color: row.isDisabled ? "#808088" : "#e6e6ea"
            font.family: "sans-serif"
            font.pixelSize: 13
        }

        Text {
            id: arrowText

            visible: row.modelData.arrow === true
            anchors.verticalCenter: parent.verticalCenter
            anchors.right: parent.right
            anchors.rightMargin: 8
            text: ">"
            color: "#a0a0a8"
            font.family: "sans-serif"
            font.pixelSize: 13
        }

        MouseArea {
            id: area

            anchors.fill: parent
            hoverEnabled: true
            acceptedButtons: Qt.LeftButton | Qt.RightButton
            onEntered: row.rowEntered(row.modelData, row.y, row.inSub)
            onClicked: row.picked(row.modelData, row.y)
        }
    }
}
