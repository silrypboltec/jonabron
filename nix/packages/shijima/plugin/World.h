// Contract between NaitreWorld (producer) and MascotEngine (consumer).
// Plain data, no Qt Quick. All coordinates are compositor layout coordinates in
// logical pixels (the space of QScreen::geometry()), y down.
#pragma once

#include <QPointF>
#include <QString>
#include <QVector>
#include <QtGlobal>

namespace shijima_hypr {

struct Rect {
	double x = 0, y = 0, w = 0, h = 0;

	double left() const { return x; }
	double top() const { return y; }
	double right() const { return x + w; }
	double bottom() const { return y + h; }
	bool valid() const { return w > 0 && h > 0; }
	bool operator==(const Rect &o) const { return x == o.x && y == o.y && w == o.w && h == o.h; }
	bool operator!=(const Rect &o) const { return !(*this == o); }
};

struct WorldMonitor {
	int id = -1;
	QString name;           // "DP-3", matches Quickshell's ShellScreen.name
	Rect rect;              // logical, scale and transform applied
	Rect workArea;          // rect minus reserved space (bars)
	double scale = 1.0;
	int activeWorkspace = -1;
	int specialWorkspace = 0; // id of the open special workspace, 0 if none
	bool hasFullscreen = false; // a fullscreen window is visible on this monitor
};

struct WorldWindow {
	quint64 address = 0;    // synthesized window id, 0 means none
	Rect rect;
	int workspace = -1;
	int monitor = -1;       // WorldMonitor::id
	bool floating = false;
	bool fullscreen = false;
	bool pinned = false;
	int z = 0;              // stacking estimate, higher is on top
	QString cls;
};

struct WorldSnapshot {
	QVector<WorldMonitor> monitors;
	QVector<WorldWindow> windows; // only windows visible right now (active or open special workspace, mapped, not hidden)
	QPointF cursor;               // global logical cursor position
	quint64 serial = 0;           // increases with every new snapshot
	bool valid = false;           // false until the first answer from the compositor arrived

	const WorldMonitor *monitorAt(QPointF p) const;
	const WorldMonitor *monitorById(int id) const;
	const WorldWindow *windowByAddress(quint64 address) const;
};

} // namespace shijima_hypr
