find_package(Qt6 REQUIRED COMPONENTS Test)

qt_add_executable(test_platform test_platform.cpp)
target_link_libraries(test_platform PRIVATE shijimahypr_logic Qt6::Test)
target_compile_options(test_platform PRIVATE -Wall -Wextra)
add_test(NAME platform COMMAND test_platform)
