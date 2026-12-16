// Runs libshijima mascots and exposes them to QML as a list model.
//
// Timing: one QTimer at 10 ms, libshijima subtick_count 4, so one animation
// frame is 40 ms (25 fps) as in Shijima-Qt. NaitreWorld::refresh() is called
// once per frame, not per subtick.
//
// Coordinates: everything in the model is global compositor layout coordinates
// (logical pixels). The shell subtracts the monitor origin itself.
#pragma once

#include <QAbstractListModel>
#include <QPointer>
#include <QQmlEngine>
#include <QStringList>
#include <QTimer>

class NaitreWorld;

class MascotEngine : public QAbstractListModel {
	Q_OBJECT
	QML_ELEMENT
	Q_MOC_INCLUDE("world/NaitreWorld.h")

	Q_PROPERTY(NaitreWorld *world READ world WRITE setWorld NOTIFY worldChanged)
	// Folder holding one subfolder per Shimeji-EE pack (actions.xml, behaviors.xml, img/).
	// Default: $XDG_DATA_HOME/shijima-hypr/mascots. Setting it reloads the templates.
	Q_PROPERTY(QString mascotDir READ mascotDir WRITE setMascotDir NOTIFY mascotDirChanged)
	// Names of the packs that loaded without error, sorted.
	Q_PROPERTY(QStringList templates READ templates NOTIFY templatesChanged)
	Q_PROPERTY(bool running READ running WRITE setRunning NOTIFY runningChanged)  // false = paused
	Q_PROPERTY(int count READ count NOTIFY countChanged)
	Q_PROPERTY(int maxCount READ maxCount WRITE setMaxCount NOTIFY maxCountChanged)      // default 20, clones and spawns stop there
	Q_PROPERTY(bool breeding READ breeding WRITE setBreeding NOTIFY breedingChanged)      // environment::allows_breeding
	Q_PROPERTY(bool windowMoving READ windowMoving WRITE setWindowMoving NOTIFY windowMovingChanged) // floating windows may be carried and thrown
	Q_PROPERTY(double scale READ scale WRITE setScale NOTIFY scaleChanged)                // sprite size factor, default 1.0

public:
	enum Role {
		MascotIdRole = Qt::UserRole + 1, // int, stable for the mascot's life
		NameRole,        // QString, template name
		XRole,           // double, sprite top-left x (global)
		YRole,           // double, sprite top-left y (global)
		WidthRole,       // double, sprite size after scale
		HeightRole,
		SourceRole,      // QUrl, file URL of the current frame image
		MirroredRole,    // bool, draw the image flipped horizontally
		VisibleRole,     // bool, frame visible flag
		MonitorRole,     // QString, monitor name the anchor is on
		DraggingRole,    // bool
		// Bounding box of the non-transparent pixels of the current frame,
		// relative to the sprite's top-left, scale and mirroring applied.
		// The shell sizes the input mask to it. Empty when the frame is blank.
		OpaqueXRole,     // double
		OpaqueYRole,
		OpaqueWidthRole,
		OpaqueHeightRole,
	};
	Q_ENUM(Role)

	explicit MascotEngine(QObject *parent = nullptr);
	~MascotEngine() override;

	int rowCount(const QModelIndex &parent = {}) const override;
	QVariant data(const QModelIndex &index, int role) const override;
	QHash<int, QByteArray> roleNames() const override;

	NaitreWorld *world() const;
	void setWorld(NaitreWorld *world);
	QString mascotDir() const;
	void setMascotDir(const QString &dir);
	QStringList templates() const;
	bool running() const;
	void setRunning(bool running);
	int count() const;
	int maxCount() const;
	void setMaxCount(int max);
	bool breeding() const;
	void setBreeding(bool on);
	bool windowMoving() const;
	void setWindowMoving(bool on);
	double scale() const;
	void setScale(double scale);

	// Spawns a mascot of a template. x/y < 0: random position at the top of the
	// monitor under the cursor. Returns the mascot id, or -1 (unknown name, limit).
	Q_INVOKABLE int spawn(const QString &name, double x = -1, double y = -1);
	Q_INVOKABLE int clone(int mascotId);
	Q_INVOKABLE void dismiss(int mascotId);
	Q_INVOKABLE void dismissAll();
	Q_INVOKABLE void reloadTemplates();

	// Drag: the shell calls startDrag on left press over a mascot, moveDrag
	// with the global cursor position while held, endDrag on release (the
	// mascot is then thrown by libshijima itself).
	Q_INVOKABLE void startDrag(int mascotId, double x, double y);
	Q_INVOKABLE void moveDrag(double x, double y);
	Q_INVOKABLE void endDrag();

	// Behaviour names of the mascot's template that a user may pick, and
	// queueing one of them (state::queued_behavior).
	Q_INVOKABLE QStringList behaviors(int mascotId) const;
	Q_INVOKABLE void runBehavior(int mascotId, const QString &behavior);

	// Topmost mascot whose current frame has a non-transparent pixel at the
	// global point, or -1. The shell uses it for pixel-exact clicks.
	Q_INVOKABLE int mascotAt(double x, double y) const;

signals:
	void worldChanged();
	void mascotDirChanged();
	void templatesChanged();
	void runningChanged();
	void countChanged();
	void maxCountChanged();
	void breedingChanged();
	void windowMovingChanged();
	void scaleChanged();
	void error(const QString &message); // pack load errors and similar, for a toast or the log

private:
	struct Private;
	Private *d;
};
