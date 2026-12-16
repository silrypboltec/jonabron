# QML module "Shijima", built into <build>/qml/Shijima so a dev run only needs
# QML_IMPORT_PATH=<build>/qml.
set(CMAKE_AUTOMOC ON)

qt_add_library(shijimahypr SHARED)
qt_add_qml_module(shijimahypr
	URI Shijima
	VERSION 1.0
	OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/qml/Shijima
	SOURCES
		World.h
		world/NaitreWorld.h world/NaitreWorld.cpp
		world/Platform.h world/Platform.cpp
		engine/MascotEngine.h engine/MascotEngine.cpp
)

target_include_directories(shijimahypr PRIVATE ${CMAKE_CURRENT_SOURCE_DIR} ${CMAKE_CURRENT_SOURCE_DIR}/world ${CMAKE_CURRENT_SOURCE_DIR}/engine)
target_compile_options(shijimahypr PRIVATE -Wall -Wextra)
target_link_libraries(shijimahypr PRIVATE Qt6::Core Qt6::Gui Qt6::Qml Qt6::Quick Qt6::Network shijima)

# Pure logic shared with the unit tests, no Qt Quick needed.
add_library(shijimahypr_logic STATIC world/Platform.cpp)
target_include_directories(shijimahypr_logic PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_options(shijimahypr_logic PRIVATE -Wall -Wextra)
target_link_libraries(shijimahypr_logic PUBLIC Qt6::Core)

# Install: the plugin and its qmldir into <prefix>/lib/shijima-hypr/qml/Shijima,
# the shell into <prefix>/share/shijima-hypr/shell, the launcher into <prefix>/bin.
include(GNUInstallDirs)
set(SHIJIMA_HYPR_QMLDIR ${CMAKE_INSTALL_LIBDIR}/shijima-hypr/qml/Shijima)
set_target_properties(shijimahyprplugin PROPERTIES INSTALL_RPATH "$ORIGIN")
install(TARGETS shijimahypr shijimahyprplugin LIBRARY DESTINATION ${SHIJIMA_HYPR_QMLDIR})
install(FILES ${CMAKE_BINARY_DIR}/qml/Shijima/qmldir ${CMAKE_BINARY_DIR}/qml/Shijima/shijimahypr.qmltypes
	DESTINATION ${SHIJIMA_HYPR_QMLDIR})
install(DIRECTORY ${PROJECT_SOURCE_DIR}/shell/ DESTINATION ${CMAKE_INSTALL_DATADIR}/shijima-hypr/shell
	FILES_MATCHING PATTERN "*.qml")
install(PROGRAMS ${PROJECT_SOURCE_DIR}/bin/shijima-hypr DESTINATION ${CMAKE_INSTALL_BINDIR})
