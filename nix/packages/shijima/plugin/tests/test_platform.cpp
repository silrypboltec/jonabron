#include <QTest>

#include "world/Platform.h"

using namespace shijima_hypr;

namespace {

WorldWindow win(quint64 addr, double x, double y, double w, double h, int z, int monitor = 1)
{
	WorldWindow r;
	r.address = addr;
	r.rect = { x, y, w, h };
	r.monitor = monitor;
	r.z = z;
	r.floating = true;
	return r;
}

WorldSnapshot world(std::initializer_list<WorldWindow> windows)
{
	WorldSnapshot s;
	WorldMonitor a;
	a.id = 1;
	a.rect = { 0, 0, 1920, 1080 };
	a.workArea = { 0, 40, 1920, 1040 };
	WorldMonitor b;
	b.id = 2;
	b.rect = { 1920, 0, 1280, 1024 };
	s.monitors = { a, b };
	s.windows = windows;
	s.valid = true;
	return s;
}

} // namespace

class TestPlatform : public QObject {
	Q_OBJECT

private slots:
	void nearestChosen()
	{
		const WorldSnapshot s = world( { win( 1, 100, 500, 300, 200, 1 ), win( 2, 900, 300, 300, 200, 2 ) } );
		QCOMPARE( choosePlatform( s, 1, QPointF( 950, 1080 ), 0 ).address, quint64( 2 ) );
		QCOMPARE( choosePlatform( s, 1, QPointF( 150, 1080 ), 0 ).address, quint64( 1 ) );
	}

	void coveredTopSkipped()
	{
		// window 2 hides the whole top edge of window 1
		const WorldSnapshot s = world( { win( 1, 100, 500, 300, 200, 1 ), win( 2, 50, 400, 400, 200, 2 ),
			win( 3, 1000, 500, 300, 200, 0 ) } );
		QVERIFY( !topEdgeExposed( s, s.windows[0] ) );
		QCOMPARE( choosePlatform( s, 1, QPointF( 200, 650 ), 0 ).address, quint64( 2 ) );
	}

	void partialEdgeCounts()
	{
		// 100 of 300 px stay free on the right
		const WorldSnapshot s = world( { win( 1, 100, 500, 300, 200, 1 ), win( 2, 0, 400, 300, 200, 2 ) } );
		QVERIFY( topEdgeExposed( s, s.windows[0], 32 ) );
		QVERIFY( !topEdgeExposed( s, s.windows[0], 150 ) );
		QVERIFY( !pointExposed( s, s.windows[0], QPointF( 200, 500 ) ) );
		QVERIFY( pointExposed( s, s.windows[0], QPointF( 350, 500 ) ) );
	}

	void attachedKept()
	{
		WorldSnapshot s = world( { win( 1, 100, 500, 300, 200, 1 ), win( 2, 380, 480, 300, 200, 0 ) } );
		// on the top edge of 1, while 2 is nearer to the point
		QCOMPARE( choosePlatform( s, 1, QPointF( 390, 501 ), 1 ).address, quint64( 1 ) );
		// on the left edge
		QCOMPARE( choosePlatform( s, 1, QPointF( 100, 600 ), 1 ).address, quint64( 1 ) );
		// left the edge: falls back to the nearest
		QCOMPARE( choosePlatform( s, 1, QPointF( 500, 470 ), 1 ).address, quint64( 2 ) );
		// window gone
		s.windows.removeFirst();
		QCOMPARE( choosePlatform( s, 1, QPointF( 390, 501 ), 1 ).address, quint64( 2 ) );
	}

	void otherMonitorAndFullscreenIgnored()
	{
		WorldWindow full = win( 3, 0, 0, 1920, 1080, 9 );
		full.fullscreen = true;
		const WorldSnapshot s = world( { win( 1, 2000, 100, 300, 200, 1, 2 ), full } );
		QCOMPARE( choosePlatform( s, 1, QPointF( 1900, 300 ), 0 ).address, quint64( 0 ) );
		QCOMPARE( choosePlatform( s, 2, QPointF( 2100, 1024 ), 0 ).address, quint64( 1 ) );
	}

	void noHeadroomIgnored()
	{
		// window whose top edge is above the screen: a mascot on top would be off screen
		const WorldSnapshot s = world( { win( 1, 0, -20, 1920, 1028, 0 ), win( 2, 900, 300, 300, 200, 1 ) } );
		QCOMPARE( choosePlatform( s, 1, QPointF( 100, -20 ), 1 ).address, quint64( 2 ) );
	}


	void screenGapIgnored()
	{
		// maximized window with 10 px gaps: a mascot on the floor or at the side wall stays on the screen
		const WorldSnapshot s = world( { win( 1, 10, 50, 1900, 1020, 1 ) } );
		QCOMPARE( choosePlatform( s, 1, QPointF( 500, 1080 ), 1 ).address, quint64( 0 ) );
		QCOMPARE( choosePlatform( s, 1, QPointF( 3, 600 ), 0 ).address, quint64( 0 ) );
		QCOMPARE( choosePlatform( s, 1, QPointF( 500, 50 ), 0 ).address, quint64( 1 ) );
	}

	void monitorLookup()
	{
		const WorldSnapshot s = world( {} );
		QCOMPARE( s.monitorAt( QPointF( 10, 10 ) )->id, 1 );
		QCOMPARE( s.monitorAt( QPointF( 1920, 500 ) )->id, 2 );
		QVERIFY( !s.monitorAt( QPointF( 2500, 1050 ) ) );
		QCOMPARE( s.monitorById( 2 )->rect.w, 1280.0 );
		QVERIFY( !s.windowByAddress( 5 ) );
	}
};

QTEST_APPLESS_MAIN(TestPlatform)
#include "test_platform.moc"
