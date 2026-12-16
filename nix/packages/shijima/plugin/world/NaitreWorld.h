// Naitre (MangoWC fork, dwl-ipc-unstable-v2) backend. Keeps a WorldSnapshot
// current without ever blocking.
//
// The compositor only reports the *focused* window of every output (title,
// appid, fullscreen, floating, geometry), no window list and no cursor. So:
// - a one-shot `hud-msg -g` process, run every 80 ms, delivers those values as text lines,
// - monitors come from Qt (QScreen), whose names match the dwl-ipc output names,
// - the snapshot holds at most one window per monitor: the focused one,
// - a window has no id, one is synthesized (see updateIdentity),
// - moving a window sends `hud-msg -d movewin,<dx>,<dy>`, which acts on the
//   focused window only, so only that one can be carried,
// - the cursor is QCursor::pos(), accurate only while it is over our surface.
#pragma once

#include <QObject>
#include <QQmlEngine>

#include "World.h"

class NaitreWorld : public QObject {
	Q_OBJECT
	QML_ELEMENT

	// Whether the compositor answered at least once.
	Q_PROPERTY(bool connected READ connected NOTIFY connectedChanged)
	// The engine sets this while mascots exist; when false, nothing runs.
	Q_PROPERTY(bool active READ active WRITE setActive NOTIFY activeChanged)

public:
	explicit NaitreWorld(QObject *parent = nullptr);
	~NaitreWorld() override;

	bool connected() const;
	bool active() const;
	void setActive(bool active);

	// Last complete snapshot. Cheap, returns a reference to cached data.
	const shijima_hypr::WorldSnapshot &snapshot() const;

	// Builds a new snapshot from the latest compositor state. The engine calls
	// this once per animation frame (25 Hz).
	Q_INVOKABLE void refresh();

	// Moves a floating window to an absolute position (logical, global). Only
	// the focused window can be moved; others are ignored. Coalesces: only the
	// newest target is sent, one hud-msg process at a time.
	Q_INVOKABLE void moveWindow(quint64 address, double x, double y);

	// For QML: whether the overlay on this monitor should be hidden.
	Q_INVOKABLE bool fullscreenOn(const QString &monitorName) const;

signals:
	void connectedChanged();
	void activeChanged();
	void snapshotChanged();          // a new snapshot is available
	void monitorsChanged();          // monitor added, removed or changed geometry
	void fullscreenChanged();        // hasFullscreen of any monitor changed
	void windowClosed(quint64 address);

private:
	struct Private;
	Private *d;
};
