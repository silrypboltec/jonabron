#include "world/Platform.h"

#include <QtMath>

#include <algorithm>
#include <cmath>
#include <utility>

namespace shijima_hypr {

namespace {

// Edges that only touch (no gap, windows stacked exactly) do not cover.
constexpr double kCoverMargin = 1.0;
// How close the anchor must be to an edge to count as standing on it.
constexpr double kEdgeSlack = 2.0;
constexpr double kMinHeadroom = 0.0;
// A window edge this close to the screen edge leaves only a gap, not room to stand.
constexpr double kMaxScreenGap = 40.0;

// A window whose top edge sits right under the top of the work area (tiled
// windows under a bar) would put a mascot standing on it mostly off screen.
bool eligible(const WorldSnapshot &world, const WorldWindow &w, int monitorId)
{
	if ( w.monitor != monitorId || w.fullscreen || !w.rect.valid() ) {
		return false;
	}
	const WorldMonitor *mon = world.monitorById( monitorId );
	return !mon || w.rect.top() - mon->workArea.top() >= kMinHeadroom;
}

bool covers(const WorldWindow &o, QPointF p)
{
	return p.x() > o.rect.left() + kCoverMargin && p.x() < o.rect.right() - kCoverMargin
		&& p.y() > o.rect.top() + kCoverMargin && p.y() < o.rect.bottom() - kCoverMargin;
}

bool isAbove(const WorldWindow &o, const WorldWindow &w)
{
	return o.address != w.address && o.monitor == w.monitor && o.z > w.z;
}

bool onEdge(const Rect &r, QPointF p)
{
	const double x = p.x(), y = p.y();
	if ( qAbs( y - r.top() ) <= kEdgeSlack && x >= r.left() && x <= r.right() ) {
		return true;
	}
	if ( ( qAbs( x - r.left() ) <= kEdgeSlack || qAbs( x - r.right() ) <= kEdgeSlack )
		&& y >= r.top() && y <= r.bottom() ) {
		return true;
	}
	return false;
}

double distanceTo(const Rect &r, QPointF p)
{
	const double dx = std::max( { r.left() - p.x(), 0.0, p.x() - r.right() } );
	const double dy = std::max( { r.top() - p.y(), 0.0, p.y() - r.bottom() } );
	return std::hypot( dx, dy );
}

// The anchor stands in the gap between a window and the screen edge (a
// maximized window with small gaps): the screen floor or wall is the platform
// there, the window must not grab the mascot from the side or from below.
bool inScreenGap(const WorldSnapshot &world, const WorldWindow &w, QPointF p)
{
	const WorldMonitor *mon = world.monitorById( w.monitor );
	if ( !mon ) {
		return false;
	}
	const Rect &r = w.rect, &a = mon->workArea.valid() ? mon->workArea : mon->rect;
	return ( p.y() > r.bottom() && a.bottom() - r.bottom() <= kMaxScreenGap )
		|| ( p.x() < r.left() && r.left() - a.left() <= kMaxScreenGap )
		|| ( p.x() > r.right() && a.right() - r.right() <= kMaxScreenGap );
}

} // namespace

const WorldMonitor *WorldSnapshot::monitorAt(QPointF p) const
{
	for ( const WorldMonitor &m : monitors ) {
		if ( p.x() >= m.rect.left() && p.x() < m.rect.right()
			&& p.y() >= m.rect.top() && p.y() < m.rect.bottom() ) {
			return &m;
		}
	}
	return nullptr;
}

const WorldMonitor *WorldSnapshot::monitorById(int id) const
{
	for ( const WorldMonitor &m : monitors ) {
		if ( m.id == id ) {
			return &m;
		}
	}
	return nullptr;
}

const WorldWindow *WorldSnapshot::windowByAddress(quint64 address) const
{
	if ( !address ) {
		return nullptr;
	}
	for ( const WorldWindow &w : windows ) {
		if ( w.address == address ) {
			return &w;
		}
	}
	return nullptr;
}

bool pointExposed(const WorldSnapshot &world, const WorldWindow &window, QPointF point)
{
	for ( const WorldWindow &o : world.windows ) {
		if ( isAbove( o, window ) && covers( o, point ) ) {
			return false;
		}
	}
	return true;
}

bool topEdgeExposed(const WorldSnapshot &world, const WorldWindow &window, double minLength)
{
	const double left = window.rect.left();
	const double right = window.rect.right();
	const double y = window.rect.top();
	if ( right - left < minLength ) {
		return false;
	}

	QVector<std::pair<double, double>> hidden;
	for ( const WorldWindow &o : world.windows ) {
		if ( !isAbove( o, window ) ) {
			continue;
		}
		if ( y <= o.rect.top() + kCoverMargin || y >= o.rect.bottom() - kCoverMargin ) {
			continue;
		}
		const double a = std::max( left, o.rect.left() + kCoverMargin );
		const double b = std::min( right, o.rect.right() - kCoverMargin );
		if ( b > a ) {
			hidden.append( { a, b } );
		}
	}
	std::sort( hidden.begin(), hidden.end() );

	double covered = 0, end = left;
	for ( const auto &iv : hidden ) {
		const double a = std::max( iv.first, end );
		if ( iv.second > a ) {
			covered += iv.second - a;
			end = iv.second;
		}
	}
	return ( right - left ) - covered >= minLength;
}

PlatformChoice choosePlatform(const WorldSnapshot &world, int monitorId,
                              QPointF anchor, quint64 attached)
{
	PlatformChoice choice;

	const WorldWindow *keep = world.windowByAddress( attached );
	if ( keep && eligible( world, *keep, monitorId ) && !inScreenGap( world, *keep, anchor ) && onEdge( keep->rect, anchor )
		&& pointExposed( world, *keep, anchor ) ) {
		choice.address = keep->address;
		choice.rect = keep->rect;
		return choice;
	}

	const WorldWindow *best = nullptr;
	double bestDist = 0;
	for ( const WorldWindow &w : world.windows ) {
		if ( !eligible( world, w, monitorId ) || inScreenGap( world, w, anchor ) || !topEdgeExposed( world, w ) ) {
			continue;
		}
		const double dist = distanceTo( w.rect, anchor );
		if ( !best || dist < bestDist || ( dist == bestDist && w.z > best->z ) ) {
			best = &w;
			bestDist = dist;
		}
	}
	if ( best ) {
		choice.address = best->address;
		choice.rect = best->rect;
	}
	return choice;
}

} // namespace shijima_hypr
