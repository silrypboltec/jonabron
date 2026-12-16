// libshijima host: template loading, per-mascot environments filled from the
// NaitreWorld snapshot, ticking, breeding, the QML list model, hit testing and
// carrying/throwing floating windows for the WalkWithIE/FallWithIE/ThrowIE
// actions (libshijima only animates those, it never moves a real window).
#include "MascotEngine.h"

#include <QDir>
#include <QDirIterator>
#include <QFile>
#include <QHash>
#include <QImage>
#include <QRandomGenerator>
#include <QSet>
#include <QSharedPointer>
#include <QStandardPaths>
#include <QUrl>

#include <algorithm>
#include <cmath>
#include <exception>
#include <memory>
#include <vector>

#include <shijima/action/reference.hpp>
#include <shijima/action/sequence.hpp>
#include <shijima/behavior/base.hpp>
#include <shijima/behavior/list.hpp>
#include <shijima/mascot/factory.hpp>

#include "world/NaitreWorld.h"
#include "world/Platform.h"

using namespace shijima_hypr;
namespace sm = shijima::mascot;

namespace {

constexpr int TICK_MS = 10;
constexpr int SUBTICKS = 4;              // timer events per animation frame
constexpr int OWN_FRAMES = 4;            // frames a moved window keeps its predicted rect (snapshot lag)
constexpr int MAX_FLIGHT_FRAMES = 250;   // 10 s safety stop for a thrown window
constexpr double CARRY_TOLERANCE = 24.0; // sprite px between the mascot and the window corner it grabs

// Reads protected members of libshijima actions without patching the library:
// a pointer to member formed through a derived class may be applied to any
// object of the base class.
struct SequenceAccess : shijima::action::sequence {
	static shijima::action::base *current(shijima::action::sequence &s) {
		return (s.*(&SequenceAccess::action)).get();
	}
};

struct ActionAccess : shijima::action::base {
	static shijima::scripting::variables &varsOf(shijima::action::base &a) {
		return a.*(&ActionAccess::vars);
	}
};

enum class IeKind { None, Carry, Throw };

struct FrameInfo {
	QString path;
	QUrl url;
	QSize size;             // 0x0 when the file is missing or unreadable
	QRect opaque;           // alpha bounding box in image pixels, empty when blank
	bool missing = false;
	QImage image;           // kept for mascotAt
};

QRect opaqueBounds(const QImage &src)
{
	if (src.isNull()) {
		return {};
	}
	if (!src.hasAlphaChannel()) {
		return src.rect();
	}
	const QImage img = src.convertToFormat(QImage::Format_ARGB32);
	int left = img.width(), right = -1, top = img.height(), bottom = -1;
	for (int y = 0; y < img.height(); y++) {
		const QRgb *line = reinterpret_cast<const QRgb *>(img.constScanLine(y));
		for (int x = 0; x < img.width(); x++) {
			if (qAlpha(line[x]) > 0) {
				left = std::min(left, x);
				right = std::max(right, x);
				top = std::min(top, y);
				bottom = std::max(bottom, y);
			}
		}
	}
	if (right < 0) {
		return {};
	}
	return QRect(QPoint(left, top), QPoint(right, bottom));
}

struct Pack {
	QString name;
	QString imgDir;
	QHash<QString, QString> files;      // lowercase relative path -> real path
	QHash<QString, FrameInfo> frames;   // libshijima frame name -> info

	FrameInfo &frame(const std::string &name) {
		const QString key = QString::fromStdString(name);
		auto it = frames.find(key);
		if (it != frames.end()) {
			return it.value();
		}
		FrameInfo info;
		QString rel = key.toLower();
		rel.replace(QLatin1Char('\\'), QLatin1Char('/'));
		while (rel.startsWith(QLatin1Char('/'))) {
			rel.remove(0, 1);
		}
		info.path = files.value(rel, QDir::cleanPath(imgDir + QLatin1Char('/') + rel));
		info.url = QUrl::fromLocalFile(info.path);
		info.image = QImage(info.path);
		if (info.image.isNull()) {
			info.missing = true;
			info.size = QSize(0, 0);
		} else {
			info.size = info.image.size();
			info.opaque = opaqueBounds(info.image);
		}
		return frames.insert(key, info).value();
	}
};

struct Flight {
	Rect rect;
	double vx = 0, vy = 0, gravity = 0;
	int monitor = -1;
	int time = 0;
};

struct OwnedWindow {
	Rect rect;
	int framesLeft = OWN_FRAMES;
};

struct Mascot {
	int id = -1;
	QSharedPointer<Pack> pack;
	std::unique_ptr<sm::manager> manager;
	std::shared_ptr<sm::environment> env = std::make_shared<sm::environment>();

	// model values as last reported
	double x = 0, y = 0, w = 0, h = 0;
	double ox = 0, oy = 0, ow = 0, oh = 0; // opaque box, relative to x/y
	QUrl source;
	bool mirrored = false;
	bool visible = false;
	bool dragging = false;
	QString monitorName;

	int monitor = -1;
	quint64 address = 0;    // window used as active_ie
	Rect lastRect;          // its rectangle at the previous timer event
	bool envFilled = false;
	bool failed = false;

	quint64 carried = 0;    // window carried by WalkWithIE/FallWithIE
	IeKind lastKind = IeKind::None;
};

const WorldSnapshot &fallbackWorld()
{
	static const WorldSnapshot world = [] {
		WorldSnapshot w;
		WorldMonitor m;
		m.id = 0;
		m.rect = { 0, 0, 1920, 1080 };
		m.workArea = m.rect;
		w.monitors.append(m);
		w.valid = true;
		return w;
	}();
	return world;
}

const Rect &workAreaOf(const WorldMonitor &m)
{
	return m.workArea.valid() ? m.workArea : m.rect;
}

sm::environment::area toArea(const Rect &r)
{
	return { r.top(), r.right(), r.bottom(), r.left() };
}

Rect clampInto(Rect r, const Rect &area)
{
	r.x = std::max(area.left(), std::min(r.x, area.right() - r.w));
	r.y = std::max(area.top(), std::min(r.y, area.bottom() - r.h));
	return r;
}

// Innermost running action of the mascot's behaviour, following references
// and the current child of sequences and selects.
shijima::action::base *currentLeaf(sm::state &state)
{
	if (!state.behavior || !state.behavior->action) {
		return nullptr;
	}
	shijima::action::base *a = state.behavior->action.get();
	for (int depth = 0; a && depth < 64; depth++) {
		if (auto ref = dynamic_cast<shijima::action::reference *>(a)) {
			a = ref->target.get();
		} else if (auto seq = dynamic_cast<shijima::action::sequence *>(a)) {
			a = SequenceAccess::current(*seq);
		} else {
			return a;
		}
	}
	return nullptr;
}

IeKind ieKind(const shijima::action::base &a)
{
	auto matches = [&a](const char *cls) {
		const QString name = QString::fromLatin1(cls);
		auto it = a.init_attr.find("Class");
		if (it != a.init_attr.end() && QString::fromStdString(it->second).endsWith(QLatin1Char('.') + name)) {
			return true;
		}
		it = a.init_attr.find("Type");
		return it != a.init_attr.end() && QString::fromStdString(it->second) == name;
	};
	if (matches("WalkWithIE") || matches("FallWithIE")) {
		return IeKind::Carry;
	}
	if (matches("ThrowIE")) {
		return IeKind::Throw;
	}
	return IeKind::None;
}

QString defaultMascotDir()
{
	return QStandardPaths::writableLocation(QStandardPaths::GenericDataLocation)
		+ QStringLiteral("/shijima-hypr/mascots");
}

} // namespace

struct MascotEngine::Private {
	explicit Private(MascotEngine *engine) : q(engine) {}

	MascotEngine *q;
	QPointer<NaitreWorld> world;
	QString mascotDir = defaultMascotDir();
	bool templatesLoaded = false;
	QStringList templateNames;
	sm::factory factory;
	QHash<QString, QSharedPointer<Pack>> packs;
	std::vector<std::unique_ptr<Mascot>> mascots;       // declared after factory: destroyed first
	QHash<int, shijima::broadcast::manager> broadcasts; // per monitor, swapped into each env for its tick

	bool running = true;
	int maxCount = 20;
	bool breeding = true;
	bool windowMoving = true;
	double scale = 1.0;
	int nextId = 1;

	QTimer timer;
	int phase = 0;

	int dragId = -1;
	QPointF dragCursor;
	bool useDragCursor = false; // stays on after release until a newer snapshot arrived
	quint64 dragEndSerial = 0;

	QHash<quint64, OwnedWindow> owned;
	QHash<quint64, Flight> flights;
	QSet<quint64> movedThisFrame;
	QSet<QString> reportedErrors;

	// error() once per key, so a broken pack does not flood the log every frame
	void reportOnce(const QString &key, const QString &message) {
		if (!reportedErrors.contains(key)) {
			reportedErrors.insert(key);
			emit q->error(message);
		}
	}

	bool worldValid() const {
		return world && world->snapshot().valid && !world->snapshot().monitors.isEmpty();
	}

	const WorldSnapshot &snapshot() const {
		return worldValid() ? world->snapshot() : fallbackWorld();
	}

	int rowOf(int id) const {
		for (size_t i = 0; i < mascots.size(); i++) {
			if (mascots[i]->id == id) {
				return int(i);
			}
		}
		return -1;
	}

	Mascot *byId(int id) const {
		const int row = rowOf(id);
		return row < 0 ? nullptr : mascots[size_t(row)].get();
	}

	QPointF cursor() {
		if (!worldValid()) {
			return dragCursor;
		}
		const WorldSnapshot &s = world->snapshot();
		if (useDragCursor && dragId < 0 && s.serial > dragEndSerial) {
			useDragCursor = false;
		}
		return useDragCursor ? dragCursor : s.cursor;
	}

	void ensureTemplates() {
		if (!templatesLoaded) {
			loadTemplates();
		}
	}

	void loadTemplates();
	void reload();
	void updateTimer();
	bool allFullscreen() const;
	const WorldMonitor *monitorFor(const WorldSnapshot &s, const Mascot &m, QPointF anchor) const;
	void fillEnv(Mascot &m, const WorldSnapshot &s, QPointF cursor);
	bool tickMascot(Mascot &m);
	void handleBreed(Mascot &m, std::vector<std::unique_ptr<Mascot>> &born);
	void moveWindow(quint64 address, const Rect &rect);
	void frameWindows(const WorldSnapshot &s);
	void carry(Mascot &m, shijima::action::base &leaf, const WorldSnapshot &s);
	void startFlight(Mascot &m, shijima::action::base &leaf, const WorldSnapshot &s);
	void updateRow(int row, bool force);
	std::unique_ptr<Mascot> create(const QString &name, sm::manager::initializer init);
	int add(std::unique_ptr<Mascot> m);
	void removeRow(int row);
	void windowGone(quint64 address);
	void onTimer();
};

void MascotEngine::Private::loadTemplates()
{
	templatesLoaded = true;
	factory.clear();
	QHash<QString, QSharedPointer<Pack>> loaded;
	QStringList names;

	const QDir root(mascotDir);
	const QStringList dirs = root.exists()
		? root.entryList(QDir::Dirs | QDir::NoDotAndDotDot, QDir::Name)
		: QStringList();
	for (const QString &dirName : dirs) {
		const QString path = root.absoluteFilePath(dirName);
		QFile actions(path + QStringLiteral("/actions.xml"));
		QFile behaviors(path + QStringLiteral("/behaviors.xml"));
		const QString imgDir = path + QStringLiteral("/img");
		if (!actions.exists() || !behaviors.exists() || !QDir(imgDir).exists()) {
			continue;
		}
		if (!actions.open(QIODevice::ReadOnly) || !behaviors.open(QIODevice::ReadOnly)) {
			emit q->error(QStringLiteral("Mascot %1: cannot read actions.xml or behaviors.xml").arg(dirName));
			continue;
		}

		sm::factory::tmpl tmpl;
		tmpl.name = dirName.toStdString();
		tmpl.actions_xml = actions.readAll().toStdString();
		tmpl.behaviors_xml = behaviors.readAll().toStdString();
		tmpl.path = path.toStdString();
		try {
			factory.register_template(tmpl);
		} catch (const std::exception &e) {
			emit q->error(QStringLiteral("Mascot %1 failed to load: %2").arg(dirName, QString::fromUtf8(e.what())));
			continue;
		} catch (...) {
			emit q->error(QStringLiteral("Mascot %1 failed to load: unknown error").arg(dirName));
			continue;
		}

		auto pack = QSharedPointer<Pack>::create();
		pack->name = dirName;
		pack->imgDir = imgDir;
		const QDir img(imgDir);
		QDirIterator it(imgDir, QDir::Files, QDirIterator::Subdirectories);
		while (it.hasNext()) {
			const QString file = it.next();
			pack->files.insert(img.relativeFilePath(file).toLower(), file);
		}
		loaded.insert(dirName, pack);
		names.append(dirName);
	}

	// running mascots keep their parsed XML; they only get the new image data,
	// or go away when their pack is gone
	packs = loaded;
	reportedErrors.clear();
	for (int row = int(mascots.size()) - 1; row >= 0; row--) {
		Mascot &m = *mascots[size_t(row)];
		auto pack = packs.value(m.pack->name);
		if (pack) {
			m.pack = pack;
		} else {
			removeRow(row);
		}
	}
	names.sort();
	if (names != templateNames) {
		templateNames = names;
		emit q->templatesChanged();
	}
}

void MascotEngine::Private::reload()
{
	const size_t before = mascots.size();
	loadTemplates();
	if (mascots.size() != before) {
		emit q->countChanged();
		updateTimer();
	}
}

void MascotEngine::Private::updateTimer()
{
	const bool active = running && !mascots.empty();
	if (active && !timer.isActive()) {
		timer.start();
	} else if (!active && timer.isActive()) {
		timer.stop();
	}
	if (world) {
		world->setActive(active);
	}
	if (mascots.empty()) {
		// a window thrown or held now would jump on the next spawn
		flights.clear();
		owned.clear();
	}
}

// Every monitor shows a fullscreen window: nothing of the shell is visible.
bool MascotEngine::Private::allFullscreen() const
{
	if (!worldValid()) {
		return false;
	}
	const auto &mons = world->snapshot().monitors;
	return std::all_of(mons.cbegin(), mons.cend(), [](const WorldMonitor &m) { return m.hasFullscreen; });
}

const WorldMonitor *MascotEngine::Private::monitorFor(const WorldSnapshot &s, const Mascot &m, QPointF anchor) const
{
	const WorldMonitor *mon = s.monitorAt(anchor);
	if (!mon) {
		// a mascot standing on the right or bottom screen edge is outside the half-open rect
		mon = s.monitorById(m.monitor);
	}
	if (!mon) {
		mon = s.monitorAt(s.cursor);
	}
	if (!mon) {
		mon = &s.monitors.first();
	}
	return mon;
}

void MascotEngine::Private::fillEnv(Mascot &m, const WorldSnapshot &s, QPointF cursor)
{
	sm::environment &env = *m.env;
	const auto &st = *m.manager->get_state();
	const QPointF anchor(st.anchor.x, st.anchor.y);

	const WorldMonitor &monitor = *monitorFor(s, m, anchor);
	m.monitor = monitor.id;
	const Rect &work = workAreaOf(monitor);

	env.screen = toArea(monitor.rect);
	env.work_area = toArea(work);
	env.floor = { work.bottom(), work.left(), work.right() };
	env.ceiling = { work.top(), work.left(), work.right() };
	env.subtick_count = SUBTICKS;
	env.allows_breeding = breeding;
	env.mascot_count = long(mascots.size());

	// a carried window stays the active IE even though the mascot hangs below it
	PlatformChoice choice;
	const WorldWindow *carried = m.carried ? s.windowByAddress(m.carried) : nullptr;
	if (carried) {
		choice.address = m.carried;
		choice.rect = carried->rect;
	} else {
		m.carried = 0;
		choice = choosePlatform(s, monitor.id, anchor, m.address);
	}
	auto own = owned.constFind(choice.address);
	if (choice.address && own != owned.constEnd()) {
		choice.rect = own->rect;
	}

	if (choice.address && choice.rect.valid()) {
		double dx = 0, dy = 0;
		if (m.address == choice.address && m.lastRect.valid()) {
			dx = choice.rect.x - m.lastRect.x;
			dy = choice.rect.y - m.lastRect.y;
			// resize without move: report the size change as Shijima-Qt does
			if (dx == 0) {
				dx = choice.rect.w - m.lastRect.w;
			}
			if (dy == 0) {
				dy = choice.rect.h - m.lastRect.h;
			}
		}
		env.active_ie = { choice.rect.top(), choice.rect.right(), choice.rect.bottom(), choice.rect.left(), dx, dy };
		m.address = choice.address;
		m.lastRect = choice.rect;
	} else {
		env.active_ie = { -50, -50, -50, -50 };
		m.address = 0;
		m.lastRect = Rect();
	}

	if (m.envFilled) {
		env.cursor = { cursor.x(), cursor.y(), cursor.x() - env.cursor.x, cursor.y() - env.cursor.y };
	} else {
		env.cursor = { cursor.x(), cursor.y() };
	}
	m.envFilled = true;
}

bool MascotEngine::Private::tickMascot(Mascot &m)
{
	sm::environment &env = *m.env;
	auto &hub = broadcasts[m.monitor];
	std::swap(env.broadcasts, hub);
	env.set_scale(1.0 / scale);
	bool ok = true;
	try {
		m.manager->tick();
	} catch (const std::exception &e) {
		emit q->error(QStringLiteral("Mascot %1 stopped: %2").arg(m.pack->name, QString::fromUtf8(e.what())));
		ok = false;
	} catch (...) {
		emit q->error(QStringLiteral("Mascot %1 stopped: unknown error").arg(m.pack->name));
		ok = false;
	}
	env.reset_scale();
	std::swap(env.broadcasts, hub);
	return ok;
}

void MascotEngine::Private::handleBreed(Mascot &m, std::vector<std::unique_ptr<Mascot>> &born)
{
	auto &request = m.manager->get_state()->breed_request;
	if (!request.available) {
		return;
	}
	request.available = false;
	if (int(mascots.size() + born.size()) >= maxCount) {
		return;
	}
	QString name = QString::fromStdString(request.name);
	if (name.isEmpty()) {
		name = m.pack->name;
	}
	// BornMascot may be a path in Shimeji-ee packs, only the last component names the template
	name = name.mid(std::max(name.lastIndexOf(QLatin1Char('/')), name.lastIndexOf(QLatin1Char('\\'))) + 1);
	// manager::post_tick converts state::anchor back to global coordinates,
	// but not the breed request, which stays in the scaled space of the tick
	sm::manager::initializer init(request);
	init.anchor.x *= scale;
	init.anchor.y *= scale;
	auto child = create(name, init);
	if (child) {
		child->monitor = m.monitor;
		born.push_back(std::move(child));
	}
}

void MascotEngine::Private::moveWindow(quint64 address, const Rect &rect)
{
	if (movedThisFrame.contains(address)) {
		return;
	}
	movedThisFrame.insert(address);
	owned.insert(address, { rect, OWN_FRAMES });
	if (world) {
		world->moveWindow(address, rect.x, rect.y);
	}
}

void MascotEngine::Private::carry(Mascot &m, shijima::action::base &leaf, const WorldSnapshot &s)
{
	auto &st = *m.manager->get_state();
	auto &vars = ActionAccess::varsOf(leaf);
	const double offX = vars.get_num("IeOffsetX", 0) * scale;
	const double offY = vars.get_num("IeOffsetY", 0) * scale;
	const double ax = st.anchor.x, ay = st.anchor.y;

	// Shimeji-ee FallWithIE/WalkWithIE: looking right the mascot holds the left
	// edge at anchor.x - IeOffsetX, looking left the right edge at
	// anchor.x + IeOffsetX; the bottom edge is at anchor.y + IeOffsetY.
	auto rectFor = [&](const Rect &r) {
		Rect out = r;
		out.x = st.looking_right ? ax - offX : ax + offX - r.w;
		out.y = ay + offY - r.h;
		return out;
	};
	auto currentRect = [this](const WorldWindow &w) {
		auto own = owned.constFind(w.address);
		return own != owned.constEnd() ? own->rect : w.rect;
	};

	const WorldWindow *win = m.carried ? s.windowByAddress(m.carried) : nullptr;
	if (!win) {
		// new carry: the window whose corner the mascot grabbed, its active IE first
		const double tol = CARRY_TOLERANCE * scale;
		auto grabs = [&](const WorldWindow &w) {
			if (!w.floating || w.fullscreen || w.monitor != m.monitor) {
				return false;
			}
			const Rect r = currentRect(w);
			const Rect want = rectFor(r);
			return std::fabs(want.x - r.x) <= tol && std::fabs(want.y - r.y) <= tol;
		};
		const WorldWindow *active = m.address ? s.windowByAddress(m.address) : nullptr;
		if (active && grabs(*active)) {
			win = active;
		} else {
			for (const WorldWindow &w : s.windows) {
				if (grabs(w) && (!win || w.z > win->z)) {
					win = &w;
				}
			}
		}
		if (!win) {
			m.carried = 0;
			return;
		}
		m.carried = win->address;
		flights.remove(win->address);
	}
	if (!win->floating) {
		m.carried = 0;
		return;
	}
	Rect target = rectFor(currentRect(*win));
	if (const WorldMonitor *mon = s.monitorById(m.monitor)) {
		target = clampInto(target, workAreaOf(*mon));
	}
	moveWindow(win->address, target);
}

void MascotEngine::Private::startFlight(Mascot &m, shijima::action::base &leaf, const WorldSnapshot &s)
{
	const quint64 address = m.carried ? m.carried : m.address;
	const WorldWindow *win = address ? s.windowByAddress(address) : nullptr;
	if (!win || !win->floating) {
		return;
	}
	auto &vars = ActionAccess::varsOf(leaf);
	const bool right = m.manager->get_state()->looking_right;
	auto own = owned.constFind(address);
	Flight f;
	f.rect = own != owned.constEnd() ? own->rect : win->rect;
	f.vx = vars.get_num("InitialVX", 32) * scale * (right ? 1 : -1);
	f.vy = vars.get_num("InitialVY", -10) * scale;
	f.gravity = vars.get_num("Gravity", 0.5) * scale;
	f.monitor = m.monitor;
	flights.insert(address, f);
}

// Once per animation frame (40 ms, the Shimeji-ee tick): carried windows
// follow their mascot, thrown windows fly on.
void MascotEngine::Private::frameWindows(const WorldSnapshot &s)
{
	movedThisFrame.clear();
	const bool canMove = windowMoving && worldValid();

	for (auto &mp : mascots) {
		Mascot &m = *mp;
		if (m.failed) {
			continue;
		}
		IeKind kind = IeKind::None;
		try {
			auto &st = *m.manager->get_state();
			shijima::action::base *leaf = st.dragging ? nullptr : currentLeaf(st);
			kind = leaf ? ieKind(*leaf) : IeKind::None;
			if (!canMove) {
				m.carried = 0;
			} else if (kind == IeKind::Carry) {
				carry(m, *leaf, s);
			} else {
				if (kind == IeKind::Throw && m.lastKind != IeKind::Throw) {
					startFlight(m, *leaf, s);
				}
				m.carried = 0;
			}
		} catch (const std::exception &e) {
			m.carried = 0;
			reportOnce(QStringLiteral("windows:") + m.pack->name,
				QStringLiteral("Mascot %1 cannot move windows: %2").arg(m.pack->name, QString::fromUtf8(e.what())));
		} catch (...) {
			m.carried = 0;
			reportOnce(QStringLiteral("windows:") + m.pack->name,
				QStringLiteral("Mascot %1 cannot move windows: unknown error").arg(m.pack->name));
		}
		m.lastKind = kind;
	}

	for (auto it = flights.begin(); it != flights.end(); ) {
		Flight &f = it.value();
		const WorldWindow *win = s.windowByAddress(it.key());
		const WorldMonitor *mon = s.monitorById(f.monitor);
		if (!canMove || !win || !win->floating || !mon || movedThisFrame.contains(it.key())) {
			it = flights.erase(it);
			continue;
		}
		// Shimeji-ee ThrowIE: x += vx, y += vy + (int)(time * gravity) per tick.
		// Shimeji-ee lets the window leave the screen; here a side edge stops
		// the horizontal motion and the flight ends when the window lands.
		const double dy = f.vy + std::trunc(f.time * f.gravity);
		f.rect.x += f.vx;
		f.rect.y += dy;
		f.time++;
		const Rect wanted = f.rect;
		f.rect = clampInto(f.rect, workAreaOf(*mon));
		if (f.rect.x != wanted.x) {
			f.vx = 0;
		}
		const bool landed = dy > 0 && f.rect.y < wanted.y;
		moveWindow(it.key(), f.rect);
		if (landed || f.time >= MAX_FLIGHT_FRAMES) {
			it = flights.erase(it);
		} else {
			++it;
		}
	}

	for (auto it = owned.begin(); it != owned.end(); ) {
		if (!movedThisFrame.contains(it.key()) && --it.value().framesLeft <= 0) {
			it = owned.erase(it);
		} else {
			++it;
		}
	}
}

void MascotEngine::Private::updateRow(int row, bool force)
{
	Mascot &m = *mascots[size_t(row)];
	auto &st = *m.manager->get_state();
	const auto &frame = st.active_frame;
	QList<int> roles;

	const std::string &frameName = st.active_frame.get_name(st.looking_right);
	bool visible = frame.visible && !frameName.empty();
	double ox = 0, oy = 0, ow = 0, oh = 0;
	if (visible && m.pack->frame(frameName).missing) {
		const FrameInfo &info = m.pack->frame(frameName);
		reportOnce(QStringLiteral("frame:") + info.path,
			QStringLiteral("Mascot %1: frame image missing or unreadable: %2").arg(m.pack->name, info.path));
		visible = false;
		if (force || m.w != 0 || m.h != 0) {
			m.w = 0;
			m.h = 0;
			roles.append(WidthRole);
			roles.append(HeightRole);
		}
	}
	if (visible) {
		const FrameInfo &info = m.pack->frame(frameName);
		const bool mirrored = frame.right_name.empty() && st.looking_right;
		if (!info.opaque.isEmpty()) {
			const double bx = mirrored ? info.size.width() - (info.opaque.x() + info.opaque.width()) : info.opaque.x();
			ox = bx * scale;
			oy = info.opaque.y() * scale;
			ow = info.opaque.width() * scale;
			oh = info.opaque.height() * scale;
		}
		const double imgW = info.size.width(), imgH = info.size.height();
		const double anchorX = mirrored ? imgW - frame.anchor.x : frame.anchor.x;
		const double x = st.anchor.x - anchorX * scale;
		const double y = st.anchor.y - frame.anchor.y * scale;
		const double w = imgW * scale, h = imgH * scale;
		if (force || x != m.x) {
			m.x = x;
			roles.append(XRole);
		}
		if (force || y != m.y) {
			m.y = y;
			roles.append(YRole);
		}
		if (force || w != m.w || h != m.h) {
			m.w = w;
			m.h = h;
			roles.append(WidthRole);
			roles.append(HeightRole);
		}
		if (force || info.url != m.source) {
			m.source = info.url;
			roles.append(SourceRole);
		}
		if (force || mirrored != m.mirrored) {
			m.mirrored = mirrored;
			roles.append(MirroredRole);
		}
	}
	if (force || visible != m.visible) {
		m.visible = visible;
		roles.append(VisibleRole);
	}
	if (force || ox != m.ox) {
		m.ox = ox;
		roles.append(OpaqueXRole);
	}
	if (force || oy != m.oy) {
		m.oy = oy;
		roles.append(OpaqueYRole);
	}
	if (force || ow != m.ow) {
		m.ow = ow;
		roles.append(OpaqueWidthRole);
	}
	if (force || oh != m.oh) {
		m.oh = oh;
		roles.append(OpaqueHeightRole);
	}
	if (force || st.dragging != m.dragging) {
		m.dragging = st.dragging;
		roles.append(DraggingRole);
	}
	const WorldMonitor *mon = snapshot().monitorById(m.monitor);
	const QString monitorName = mon ? mon->name : QString();
	if (force || monitorName != m.monitorName) {
		m.monitorName = monitorName;
		roles.append(MonitorRole);
	}
	if (!force && !roles.isEmpty()) {
		const QModelIndex idx = q->index(row);
		emit q->dataChanged(idx, idx, roles);
	}
}

std::unique_ptr<Mascot> MascotEngine::Private::create(const QString &name, sm::manager::initializer init)
{
	auto pack = packs.value(name);
	if (!pack) {
		emit q->error(QStringLiteral("Unknown mascot: %1").arg(name));
		return nullptr;
	}
	sm::factory::product product;
	QString failure;
	try {
		product = factory.spawn(name.toStdString(), init);
	} catch (const std::exception &e) {
		failure = QString::fromUtf8(e.what());
	} catch (...) {
		failure = QStringLiteral("unknown error");
	}
	if (!product.manager) {
		if (init.behavior.empty()) {
			emit q->error(QStringLiteral("Mascot %1 could not be spawned: %2").arg(name, failure));
			return nullptr;
		}
		// the requested first behaviour does not exist in this pack, start normally
		init.behavior.clear();
		return create(name, init);
	}
	auto m = std::make_unique<Mascot>();
	m->id = nextId++;
	m->pack = pack;
	m->manager = std::move(product.manager);
	m->manager->get_state()->env = m->env;
	return m;
}

int MascotEngine::Private::add(std::unique_ptr<Mascot> m)
{
	const int row = int(mascots.size());
	const int id = m->id;
	q->beginInsertRows({}, row, row);
	mascots.push_back(std::move(m));
	updateRow(row, true);
	q->endInsertRows();
	return id;
}

void MascotEngine::Private::removeRow(int row)
{
	if (mascots[size_t(row)]->id == dragId) {
		dragId = -1;
	}
	q->beginRemoveRows({}, row, row);
	mascots.erase(mascots.begin() + row);
	q->endRemoveRows();
}

void MascotEngine::Private::windowGone(quint64 address)
{
	for (auto &m : mascots) {
		if (m->address == address) {
			m->address = 0;
			m->lastRect = Rect();
		}
		if (m->carried == address) {
			m->carried = 0;
		}
	}
	flights.remove(address);
	owned.remove(address);
}

void MascotEngine::Private::onTimer()
{
	if (allFullscreen()) {
		// paused, but keep polling so the end of fullscreen is noticed
		phase = (phase + 1) % SUBTICKS;
		if (phase == 0) {
			world->refresh();
		}
		return;
	}
	const WorldSnapshot &s = snapshot();
	const QPointF cur = cursor();
	const size_t before = mascots.size();
	std::vector<std::unique_ptr<Mascot>> born;

	for (auto &mp : mascots) {
		Mascot &m = *mp;
		fillEnv(m, s, cur);
		if (!tickMascot(m)) {
			m.failed = true;
			continue;
		}
		handleBreed(m, born);
	}

	phase = (phase + 1) % SUBTICKS;
	if (phase == 0) {
		frameWindows(s);
		if (world) {
			world->refresh();
		}
	}

	for (int row = int(mascots.size()) - 1; row >= 0; row--) {
		const Mascot &m = *mascots[size_t(row)];
		if (m.failed || m.manager->get_state()->dead) {
			removeRow(row);
		}
	}
	for (int row = 0; row < int(mascots.size()); row++) {
		updateRow(row, false);
	}
	for (auto &child : born) {
		add(std::move(child));
	}
	if (mascots.size() != before) {
		emit q->countChanged();
		updateTimer();
	}
}

MascotEngine::MascotEngine(QObject *parent)
	: QAbstractListModel(parent), d(new Private(this))
{
	d->timer.setInterval(TICK_MS);
	d->timer.setTimerType(Qt::PreciseTimer);
	connect(&d->timer, &QTimer::timeout, this, [this] { d->onTimer(); });
	// QML sets mascotDir after construction; load the default folder only if it did not
	QTimer::singleShot(0, this, [this] { d->ensureTemplates(); });
}

MascotEngine::~MascotEngine()
{
	if (d->world) {
		d->world->setActive(false);
	}
	delete d;
}

int MascotEngine::rowCount(const QModelIndex &parent) const
{
	return parent.isValid() ? 0 : int(d->mascots.size());
}

QVariant MascotEngine::data(const QModelIndex &index, int role) const
{
	if (!index.isValid() || index.row() < 0 || index.row() >= int(d->mascots.size())) {
		return {};
	}
	const Mascot &m = *d->mascots[size_t(index.row())];
	switch (role) {
	case MascotIdRole: return m.id;
	case NameRole: return m.pack->name;
	case XRole: return m.x;
	case YRole: return m.y;
	case WidthRole: return m.w;
	case HeightRole: return m.h;
	case SourceRole: return m.source;
	case MirroredRole: return m.mirrored;
	case VisibleRole: return m.visible;
	case MonitorRole: return m.monitorName;
	case DraggingRole: return m.dragging;
	case OpaqueXRole: return m.ox;
	case OpaqueYRole: return m.oy;
	case OpaqueWidthRole: return m.ow;
	case OpaqueHeightRole: return m.oh;
	default: return {};
	}
}

QHash<int, QByteArray> MascotEngine::roleNames() const
{
	return {
		{ MascotIdRole, "mascotId" },
		{ NameRole, "name" },
		{ XRole, "x" },
		{ YRole, "y" },
		{ WidthRole, "width" },
		{ HeightRole, "height" },
		{ SourceRole, "source" },
		{ MirroredRole, "mirrored" },
		{ VisibleRole, "visible" },
		{ MonitorRole, "monitor" },
		{ DraggingRole, "dragging" },
		{ OpaqueXRole, "opaqueX" },
		{ OpaqueYRole, "opaqueY" },
		{ OpaqueWidthRole, "opaqueWidth" },
		{ OpaqueHeightRole, "opaqueHeight" },
	};
}

NaitreWorld *MascotEngine::world() const
{
	return d->world;
}

void MascotEngine::setWorld(NaitreWorld *world)
{
	if (d->world == world) {
		return;
	}
	if (d->world) {
		disconnect(d->world, nullptr, this, nullptr);
		d->world->setActive(false);
	}
	d->world = world;
	if (world) {
		connect(world, &NaitreWorld::windowClosed, this, [this](quint64 address) { d->windowGone(address); });
	}
	for (auto &m : d->mascots) {
		m->address = 0;
		m->carried = 0;
		m->lastRect = Rect();
	}
	d->owned.clear();
	d->flights.clear();
	d->updateTimer();
	emit worldChanged();
}

QString MascotEngine::mascotDir() const
{
	return d->mascotDir;
}

void MascotEngine::setMascotDir(const QString &dir)
{
	const QString value = dir.isEmpty() ? defaultMascotDir() : dir;
	if (value == d->mascotDir && d->templatesLoaded) {
		return;
	}
	const bool changed = value != d->mascotDir;
	d->mascotDir = value;
	d->reload();
	if (changed) {
		emit mascotDirChanged();
	}
}

QStringList MascotEngine::templates() const
{
	return d->templateNames;
}

bool MascotEngine::running() const
{
	return d->running;
}

void MascotEngine::setRunning(bool running)
{
	if (d->running == running) {
		return;
	}
	d->running = running;
	d->updateTimer();
	emit runningChanged();
}

int MascotEngine::count() const
{
	return int(d->mascots.size());
}

int MascotEngine::maxCount() const
{
	return d->maxCount;
}

void MascotEngine::setMaxCount(int max)
{
	max = std::max(0, max);
	if (d->maxCount == max) {
		return;
	}
	d->maxCount = max;
	emit maxCountChanged();
}

bool MascotEngine::breeding() const
{
	return d->breeding;
}

void MascotEngine::setBreeding(bool on)
{
	if (d->breeding == on) {
		return;
	}
	d->breeding = on;
	emit breedingChanged();
}

bool MascotEngine::windowMoving() const
{
	return d->windowMoving;
}

void MascotEngine::setWindowMoving(bool on)
{
	if (d->windowMoving == on) {
		return;
	}
	d->windowMoving = on;
	if (!on) {
		d->flights.clear();
		for (auto &m : d->mascots) {
			m->carried = 0;
		}
	}
	emit windowMovingChanged();
}

double MascotEngine::scale() const
{
	return d->scale;
}

void MascotEngine::setScale(double scale)
{
	if (!(scale >= 0.1 && scale <= 10.0) || qFuzzyCompare(d->scale, scale)) {
		return;
	}
	d->scale = scale;
	for (int row = 0; row < int(d->mascots.size()); row++) {
		d->updateRow(row, false);
	}
	emit scaleChanged();
}

int MascotEngine::spawn(const QString &name, double x, double y)
{
	d->ensureTemplates();
	if (count() >= d->maxCount) {
		return -1;
	}
	QPointF anchor(x, y);
	if (x < 0 || y < 0) {
		const WorldSnapshot &s = d->snapshot();
		const WorldMonitor *mon = s.monitorAt(d->cursor());
		if (!mon) {
			mon = &s.monitors.first();
		}
		const Rect &work = workAreaOf(*mon);
		const int span = std::max(1, int(work.w) - 100);
		// in the air in the upper third, so the mascot falls in instead of
		// grabbing the ceiling right away
		const int drop = std::max(1, int(work.h / 3));
		anchor = QPointF(work.x + 50 + QRandomGenerator::global()->bounded(span),
			work.y + 150 + QRandomGenerator::global()->bounded(drop));
	}
	auto m = d->create(name, sm::manager::initializer(shijima::math::vec2(anchor.x(), anchor.y())));
	if (!m) {
		return -1;
	}
	const int id = d->add(std::move(m));
	emit countChanged();
	d->updateTimer();
	return id;
}

int MascotEngine::clone(int mascotId)
{
	const Mascot *src = d->byId(mascotId);
	if (!src || count() >= d->maxCount) {
		return -1;
	}
	const auto &st = *src->manager->get_state();
	auto m = d->create(src->pack->name, sm::manager::initializer(st.anchor, "Fall", st.looking_right));
	if (!m) {
		return -1;
	}
	m->monitor = src->monitor;
	const int id = d->add(std::move(m));
	emit countChanged();
	d->updateTimer();
	return id;
}

void MascotEngine::dismiss(int mascotId)
{
	const int row = d->rowOf(mascotId);
	if (row < 0) {
		return;
	}
	d->removeRow(row);
	emit countChanged();
	d->updateTimer();
}

void MascotEngine::dismissAll()
{
	if (d->mascots.empty()) {
		return;
	}
	beginResetModel();
	d->mascots.clear();
	d->dragId = -1;
	d->flights.clear();
	d->owned.clear();
	endResetModel();
	emit countChanged();
	d->updateTimer();
}

void MascotEngine::reloadTemplates()
{
	d->reload();
}

void MascotEngine::startDrag(int mascotId, double x, double y)
{
	Mascot *m = d->byId(mascotId);
	if (!m) {
		return;
	}
	if (Mascot *old = d->byId(d->dragId)) {
		old->manager->get_state()->dragging = false;
	}
	d->dragId = mascotId;
	d->dragCursor = QPointF(x, y);
	d->useDragCursor = true;
	m->carried = 0;
	m->manager->get_state()->dragging = true;
	d->updateRow(d->rowOf(mascotId), false);
}

void MascotEngine::moveDrag(double x, double y)
{
	if (d->dragId >= 0) {
		d->dragCursor = QPointF(x, y);
	}
}

void MascotEngine::endDrag()
{
	Mascot *m = d->byId(d->dragId);
	d->dragId = -1;
	d->dragEndSerial = d->world ? d->world->snapshot().serial : 0;
	if (m) {
		m->manager->get_state()->dragging = false;
		d->updateRow(d->rowOf(m->id), false);
	}
}

QStringList MascotEngine::behaviors(int mascotId) const
{
	const Mascot *m = d->byId(mascotId);
	if (!m) {
		return {};
	}
	QStringList names;
	for (const auto &b : m->manager->initial_behavior_list().flatten_unconditional()) {
		const QString name = QString::fromStdString(b->name);
		if (!b->hidden && !names.contains(name)) {
			names.append(name);
		}
	}
	return names;
}

void MascotEngine::runBehavior(int mascotId, const QString &behavior)
{
	Mascot *m = d->byId(mascotId);
	if (!m || behavior.isEmpty()) {
		return;
	}
	if (!behaviors(mascotId).contains(behavior)) {
		emit error(QStringLiteral("Mascot %1 has no behavior %2").arg(m->pack->name, behavior));
		return;
	}
	// next_behavior sets state::queued_behavior and resets the tick context
	try {
		m->manager->next_behavior(behavior.toStdString());
	} catch (const std::exception &e) {
		emit error(QStringLiteral("Mascot %1: behavior %2 failed: %3").arg(m->pack->name, behavior, QString::fromUtf8(e.what())));
	} catch (...) {
		emit error(QStringLiteral("Mascot %1: behavior %2 failed").arg(m->pack->name, behavior));
	}
}

int MascotEngine::mascotAt(double x, double y) const
{
	for (int row = int(d->mascots.size()) - 1; row >= 0; row--) {
		const Mascot &m = *d->mascots[size_t(row)];
		if (!m.visible || x < m.x || y < m.y || x >= m.x + m.w || y >= m.y + m.h) {
			continue;
		}
		auto &st = *m.manager->get_state();
		const FrameInfo &info = m.pack->frame(st.active_frame.get_name(st.looking_right));
		int px = int((x - m.x) / d->scale);
		const int py = int((y - m.y) / d->scale);
		if (m.mirrored) {
			px = info.image.width() - 1 - px;
		}
		if (!info.image.valid(px, py)) {
			continue;
		}
		if (!info.image.hasAlphaChannel() || qAlpha(info.image.pixel(px, py)) > 0) {
			return m.id;
		}
	}
	return -1;
}
