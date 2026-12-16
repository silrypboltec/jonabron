#include "world/NaitreWorld.h"

#include <QCursor>
#include <QElapsedTimer>
#include <QGuiApplication>
#include <QHash>
#include <QProcess>
#include <QScreen>
#include <QTimer>
#include <QtGlobal>

#include <algorithm>
#include <cmath>

using namespace shijima_hypr;

namespace {

// How often the compositor is asked for the focused window. Its watch mode
// (-w) only pushes on some events and not while a window is dragged.
constexpr int kPollMs = 80;
constexpr int kMoveTimeoutMs = 1000;
constexpr double kMaxMoveCoord = 100000.0;
// One output line is short; a buffer this long without a newline is garbage.
constexpr int kMaxLineBuf = 64 * 1024;

const QString kHudMsg = QStringLiteral("hud-msg");

// Latest values dwl-ipc reported for one output (its focused window).
struct OutputState {
	QString title;
	QString appid;
	bool fullscreen = false;
	bool floating = false;
	int x = 0, y = 0, w = 0, h = 0;

	bool hasWindow() const { return w > 0 && h > 0 && !( title.isEmpty() && appid.isEmpty() ); }
};

// The synthesized identity of the focused window of one output.
struct Identity {
	quint64 address = 0; // 0: no window
	QString appid;
	int x = 0, y = 0, w = 0, h = 0;
};

bool sameGeometry(const QVector<WorldMonitor> &a, const QVector<WorldMonitor> &b)
{
	if ( a.size() != b.size() ) {
		return false;
	}
	for ( int i = 0; i < a.size(); i++ ) {
		if ( a[i].id != b[i].id || a[i].name != b[i].name || a[i].rect != b[i].rect
			|| a[i].workArea != b[i].workArea || a[i].scale != b[i].scale ) {
			return false;
		}
	}
	return true;
}

bool sameFullscreen(const QVector<WorldMonitor> &a, const QVector<WorldMonitor> &b)
{
	if ( a.size() != b.size() ) {
		return false;
	}
	for ( int i = 0; i < a.size(); i++ ) {
		if ( a[i].id != b[i].id || a[i].hasFullscreen != b[i].hasFullscreen ) {
			return false;
		}
	}
	return true;
}

QString signedInt(int v)
{
	return ( v >= 0 ? QStringLiteral( "+" ) : QString() ) + QString::number( v );
}

} // namespace

struct NaitreWorld::Private {
	NaitreWorld *q;
	bool connected = false;
	bool active = false;
	WorldSnapshot snap;

	// hud-msg -g, one one-shot process per poll, one text line per value: "<output> <key> <value>"
	QProcess watcher;
	QByteArray lineBuf;
	QTimer restartTimer;
	bool watcherWarned = false;
	QElapsedTimer lastMoveSent;
	QHash<QString, OutputState> outputs;

	QHash<QString, Identity> identities; // by output name
	quint64 nextAddress = 1;

	// hud-msg -d movewin,... : relative, focused window only
	QProcess mover;
	QTimer moveTimer;
	bool moveWanted = false;
	quint64 moveAddress = 0;
	QPointF moveTarget;
	// Where the window is expected to be after the moves already sent, so
	// several moves can be sent before the compositor reports the new place.
	bool moveBaseValid = false;
	QPointF moveBase;
	bool moveWarned = false;

	explicit Private(NaitreWorld *owner) : q( owner ) {}

	void setConnected(bool on);
	void startWatcher();
	void scheduleRestart();
	void handleOutput();
	void handleLine(const QByteArray &line);
	quint64 updateIdentity(const QString &output, const OutputState *state, QVector<quint64> &closed);
	QVector<WorldMonitor> readMonitors() const;
	void invalidateMoveBase();
	void flushMove();
	void finishMove(const char *failure);
};

void NaitreWorld::Private::setConnected(bool on)
{
	if ( connected != on ) {
		connected = on;
		emit q->connectedChanged();
	}
}

void NaitreWorld::Private::startWatcher()
{
	lineBuf.clear();
	// title, appid, fullscreen, floating, x, y, width, height, selmon
	watcher.start( kHudMsg, { QStringLiteral( "-g" ), QStringLiteral( "-c" ), QStringLiteral( "-f" ),
		QStringLiteral( "-x" ), QStringLiteral( "-m" ) }, QIODevice::ReadOnly );
}

void NaitreWorld::Private::scheduleRestart()
{
	if ( restartTimer.isActive() ) {
		return;
	}
	restartTimer.start( kPollMs );
}

void NaitreWorld::Private::handleLine(const QByteArray &raw)
{
	// "<output> <key> <value...>", the value of title may hold spaces
	const QString line = QString::fromUtf8( raw ).trimmed();
	const int a = line.indexOf( QLatin1Char( ' ' ) );
	if ( a <= 0 ) {
		return;
	}
	const int b = line.indexOf( QLatin1Char( ' ' ), a + 1 );
	const QString output = line.left( a );
	const QString key = b < 0 ? line.mid( a + 1 ) : line.mid( a + 1, b - a - 1 );
	const QString value = b < 0 ? QString() : line.mid( b + 1 );

	OutputState &o = outputs[output];
	if ( key == QLatin1String( "title" ) ) {
		o.title = value;
	} else if ( key == QLatin1String( "appid" ) ) {
		o.appid = value;
	} else if ( key == QLatin1String( "fullscreen" ) ) {
		o.fullscreen = value.toInt() != 0;
	} else if ( key == QLatin1String( "floating" ) ) {
		o.floating = value.toInt() != 0;
	} else if ( key == QLatin1String( "x" ) ) {
		o.x = value.toInt();
		invalidateMoveBase(); // the compositor says where the window is
	} else if ( key == QLatin1String( "y" ) ) {
		o.y = value.toInt();
		invalidateMoveBase();
	} else if ( key == QLatin1String( "width" ) ) {
		o.w = value.toInt();
	} else if ( key == QLatin1String( "height" ) ) {
		o.h = value.toInt();
	}
}

void NaitreWorld::Private::handleOutput()
{
	lineBuf = watcher.readAllStandardOutput();
	int start = 0;
	for ( int nl = lineBuf.indexOf( '\n', start ); nl >= 0; nl = lineBuf.indexOf( '\n', start ) ) {
		handleLine( lineBuf.mid( start, nl - start ) );
		start = nl + 1;
		setConnected( true );
	}
	lineBuf.remove( 0, start );
	if ( lineBuf.size() > kMaxLineBuf ) {
		lineBuf.clear();
	}
}

// dwl-ipc gives windows no id. The same appid with the same size or the same
// position counts as the same window (a title change or a move must not make a
// mascot fall); anything else is a new window with a new address. The previous
// address is reported as closed, which for the engine means "no longer there".
quint64 NaitreWorld::Private::updateIdentity(const QString &output, const OutputState *state, QVector<quint64> &closed)
{
	Identity &id = identities[output];
	if ( !state ) {
		if ( id.address ) {
			closed.append( id.address );
			id = Identity();
		}
		return 0;
	}
	const bool same = id.address
		&& id.appid == state->appid
		&& ( ( id.w == state->w && id.h == state->h ) || ( id.x == state->x && id.y == state->y ) );
	if ( !same ) {
		if ( id.address ) {
			closed.append( id.address );
		}
		id.address = nextAddress++;
	}
	id.appid = state->appid;
	id.x = state->x;
	id.y = state->y;
	id.w = state->w;
	id.h = state->h;
	return id.address;
}

QVector<WorldMonitor> NaitreWorld::Private::readMonitors() const
{
	QVector<WorldMonitor> out;
	int id = 0;
	for ( const QScreen *s : QGuiApplication::screens() ) {
		WorldMonitor m;
		m.id = id++;
		m.name = s->name();
		m.scale = s->devicePixelRatio();
		const QRect g = s->geometry();
		m.rect = { double( g.x() ), double( g.y() ), double( g.width() ), double( g.height() ) };
		// Layer-shell bars are invisible to dwl-ipc, so the whole screen counts.
		m.workArea = m.rect;
		out.append( m );
	}
	return out;
}

// The reported position lags the moves already sent; trust it only once idle.
void NaitreWorld::Private::invalidateMoveBase()
{
	if ( mover.state() == QProcess::NotRunning && ( !lastMoveSent.isValid() || lastMoveSent.elapsed() > 3 * kPollMs ) ) {
		moveBaseValid = false;
	}
}

void NaitreWorld::Private::flushMove()
{
	if ( mover.state() != QProcess::NotRunning || !moveWanted ) {
		return;
	}
	moveWanted = false;
	const WorldWindow *w = snap.windowByAddress( moveAddress );
	if ( !w || !w->floating ) {
		return;
	}
	const QPointF base = moveBaseValid ? moveBase : QPointF( w->rect.x, w->rect.y );
	const int dx = int( std::lround( moveTarget.x() - base.x() ) );
	const int dy = int( std::lround( moveTarget.y() - base.y() ) );
	if ( dx == 0 && dy == 0 ) {
		return;
	}
	moveBase = base + QPointF( dx, dy );
	moveBaseValid = true;
	lastMoveSent.start();
	moveTimer.start( kMoveTimeoutMs );
	mover.start( kHudMsg, { QStringLiteral( "-d" ),
		QStringLiteral( "movewin,%1,%2" ).arg( signedInt( dx ), signedInt( dy ) ) } );
}

void NaitreWorld::Private::finishMove(const char *failure)
{
	moveTimer.stop();
	if ( failure && !moveWarned ) {
		qWarning( "NaitreWorld: window move failed: %s", failure );
		moveWarned = true;
	}
	if ( mover.state() != QProcess::NotRunning ) {
		mover.kill();
	}
	if ( moveWanted ) {
		QMetaObject::invokeMethod( q, [this]() { flushMove(); }, Qt::QueuedConnection );
	}
}

NaitreWorld::NaitreWorld(QObject *parent)
	: QObject( parent ), d( new Private( this ) )
{
	d->restartTimer.setSingleShot( true );
	d->moveTimer.setSingleShot( true );
	d->watcher.setProcessChannelMode( QProcess::SeparateChannels );

	connect( &d->watcher, &QProcess::errorOccurred, this, [this]( QProcess::ProcessError e ) {
		if ( e == QProcess::FailedToStart ) {
			if ( !d->watcherWarned ) {
				qWarning( "NaitreWorld: cannot start hud-msg, is it in PATH?" );
				d->watcherWarned = true;
			}
			d->setConnected( false );
			if ( d->active ) {
				d->scheduleRestart();
			}
		}
	} );
	connect( &d->watcher, &QProcess::finished, this, [this]( int code, QProcess::ExitStatus status ) {
		if ( status == QProcess::NormalExit && code == 0 ) {
			d->handleOutput();
		} else {
			d->setConnected( false );
		}
		if ( d->active ) {
			d->scheduleRestart();
		}
	} );
	connect( &d->restartTimer, &QTimer::timeout, this, [this]() {
		if ( d->active && d->watcher.state() == QProcess::NotRunning ) {
			d->startWatcher();
		}
	} );

	connect( &d->mover, &QProcess::finished, this, [this]( int code, QProcess::ExitStatus status ) {
		d->finishMove( status == QProcess::NormalExit && code == 0 ? nullptr : "hud-msg failed" );
	} );
	connect( &d->mover, &QProcess::errorOccurred, this, [this]( QProcess::ProcessError e ) {
		if ( e == QProcess::FailedToStart ) {
			d->finishMove( "cannot start hud-msg" );
		}
	} );
	connect( &d->moveTimer, &QTimer::timeout, this, [this]() { d->finishMove( "timeout" ); } );
}

NaitreWorld::~NaitreWorld()
{
	// kill() can emit finished; the handlers must not run on a dying object
	for ( QObject *o : { static_cast<QObject *>( &d->watcher ), static_cast<QObject *>( &d->mover ),
		static_cast<QObject *>( &d->restartTimer ), static_cast<QObject *>( &d->moveTimer ) } ) {
		QObject::disconnect( o, nullptr, this, nullptr );
	}
	for ( QProcess *p : { &d->watcher, &d->mover } ) {
		if ( p->state() != QProcess::NotRunning ) {
			p->kill();
			p->waitForFinished( 500 );
		}
	}
	delete d;
}

bool NaitreWorld::connected() const
{
	return d->connected;
}

bool NaitreWorld::active() const
{
	return d->active;
}

void NaitreWorld::setActive(bool active)
{
	if ( d->active == active ) {
		return;
	}
	d->active = active;
	emit activeChanged();
	if ( active ) {
		if ( d->watcher.state() == QProcess::NotRunning ) {
			d->startWatcher();
		}
		refresh();
	} else {
		d->restartTimer.stop();
		if ( d->watcher.state() != QProcess::NotRunning ) {
			d->watcher.terminate();
		}
		d->setConnected( false );
	}
}

const WorldSnapshot &NaitreWorld::snapshot() const
{
	return d->snap;
}

void NaitreWorld::refresh()
{
	if ( !d->active ) {
		return;
	}
	d->flushMove();

	WorldSnapshot next;
	next.monitors = d->readMonitors();
	next.cursor = QCursor::pos();
	next.serial = d->snap.serial + 1;
	next.valid = true;

	QVector<quint64> closed;
	for ( WorldMonitor &m : next.monitors ) {
		auto it = d->outputs.constFind( m.name );
		const OutputState *st = ( it != d->outputs.cend() && it->hasWindow() ) ? &it.value() : nullptr;
		const quint64 address = d->updateIdentity( m.name, st, closed );
		if ( !st ) {
			continue;
		}
		WorldWindow w;
		w.address = address;
		w.rect = { double( st->x ), double( st->y ), double( st->w ), double( st->h ) };
		w.monitor = m.id;
		w.floating = st->floating;
		w.fullscreen = st->fullscreen;
		w.cls = st->appid;
		w.z = 1;
		m.hasFullscreen = st->fullscreen;
		next.windows.append( w );
	}

	const bool wasValid = d->snap.valid;
	const bool geometryChanged = !wasValid || !sameGeometry( d->snap.monitors, next.monitors );
	const bool fsChanged = wasValid ? !sameFullscreen( d->snap.monitors, next.monitors )
		: std::any_of( next.monitors.cbegin(), next.monitors.cend(), []( const WorldMonitor &m ) { return m.hasFullscreen; } );
	d->snap = std::move( next );

	if ( geometryChanged ) {
		emit monitorsChanged();
	}
	if ( fsChanged ) {
		emit fullscreenChanged();
	}
	emit snapshotChanged();
	for ( quint64 address : closed ) {
		if ( d->moveAddress == address ) {
			d->moveWanted = false;
		}
		emit windowClosed( address );
	}
}

void NaitreWorld::moveWindow(quint64 address, double x, double y)
{
	const WorldWindow *w = d->snap.windowByAddress( address );
	if ( !w || !w->floating || !std::isfinite( x ) || !std::isfinite( y ) ) {
		return;
	}
	d->moveAddress = address;
	d->moveTarget = QPointF( std::clamp( x, -kMaxMoveCoord, kMaxMoveCoord ),
		std::clamp( y, -kMaxMoveCoord, kMaxMoveCoord ) );
	d->moveWanted = true;
	d->flushMove();
}

bool NaitreWorld::fullscreenOn(const QString &monitorName) const
{
	for ( const WorldMonitor &m : d->snap.monitors ) {
		if ( m.name == monitorName ) {
			return m.hasFullscreen;
		}
	}
	return false;
}
