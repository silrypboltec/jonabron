// Per-mascot choice of the window libshijima sees as "active IE".
// Pure logic (no I/O), implemented in Platform.cpp, unit tested in tests/.
#pragma once

#include "World.h"

namespace shijima_hypr {

struct PlatformChoice {
	quint64 address = 0;  // 0: no window, the mascot only knows the screen
	Rect rect;            // rectangle to put into environment::active_ie
};

// Picks the window a mascot standing at `anchor` (its foot point, global
// logical coordinates) on monitor `monitorId` should interact with.
//
// Rules:
// - Only windows of the snapshot on that monitor count; no fullscreen windows.
// - If `attached` is still in the snapshot and the anchor is on one of its
//   edges that is not covered (see edgeExposed), keep it.
// - Otherwise the nearest window (distance from anchor to the rectangle)
//   whose top edge is at least partly exposed. Ties: higher z wins.
// - Windows whose top edge is above the monitor work area
//   top are ignored, a mascot standing on them would be mostly off screen.
// - `previous` is the rectangle used last tick for the same window; callers
//   use it to compute active_ie.dx/dy, this function does not.
PlatformChoice choosePlatform(const WorldSnapshot &world, int monitorId,
                              QPointF anchor, quint64 attached);

// True if the point on a window edge is not covered by any window with a
// higher z on the same monitor. A mascot must not stand on a part of an edge
// that another window hides.
bool pointExposed(const WorldSnapshot &world, const WorldWindow &window, QPointF point);

// True if at least `minLength` logical pixels of the window's top edge are exposed.
bool topEdgeExposed(const WorldSnapshot &world, const WorldWindow &window, double minLength = 32.0);

} // namespace shijima_hypr
