cmake_minimum_required(VERSION 3.21)
project(shijima-hypr VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
	set(CMAKE_BUILD_TYPE RelWithDebInfo)
endif()

find_package(Qt6 6.5 REQUIRED COMPONENTS Core Gui Qml Quick Network)
qt_standard_project_setup(REQUIRES 6.5)

# libshijima: static, no SDL sandbox. Its own CMake adds -Werror, which we drop
# for it so a newer compiler warning cannot break the build.
set(SHIJIMA_BUILD_EXAMPLES NO CACHE BOOL "" FORCE)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
add_subdirectory(external/libshijima EXCLUDE_FROM_ALL)
target_compile_options(shijima PRIVATE -Wno-error)
target_include_directories(shijima PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/external/libshijima)

add_subdirectory(plugin)

option(SHIJIMA_HYPR_TESTS "Build the unit tests" ON)
if(SHIJIMA_HYPR_TESTS)
	enable_testing()
	add_subdirectory(plugin/tests)
endif()
