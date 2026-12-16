# Contributing

Thanks for taking the time to help. By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Asking and reporting

Bugs and ideas go into [GitHub issues](https://github.com/Blackwolf1337/shijima-hypr/issues). Please use the issue forms. If a bug is in the simulation itself (how a mascot behaves, not how it is drawn or placed), it may belong in [libshijima](https://github.com/pixelomer/libshijima).

Security problems must not go into a public issue or pull request. See [SECURITY.md](SECURITY.md).

## Building

```sh
git clone --recurse-submodules https://github.com/Blackwolf1337/shijima-hypr.git
cd shijima-hypr
cmake -S . -B build -G Ninja
ninja -C build
```

The launcher works from the build tree: `bin/shijima-hypr` finds `build/` next to it. To install instead:

```sh
cmake --install build --prefix ~/.local
```

The unit tests use Qt Test. Run them with `build/plugin/tests/test_platform`. Add a test when you change pure logic, and keep it short.

## Code style

C++ is C++17 with Qt 6. Use tabs and match the style of the surrounding file. The build must stay clean with `-Wall -Wextra`.

- No blocking calls or sleeps in the event loop. Use signals, timers and non-blocking calls.
- No unsafe C string functions such as `strcpy`, `strcat`, `sprintf` or `gets`.
- Write comments only where the code is not obvious.

QML uses the Quickshell 0.3 API and starts with `pragma ComponentBehavior: Bound`.

## Branches

The project uses git flow. `master` holds released states only, and every merge into it is a release with a tag `vX.Y.Z`. `develop` is the integration branch.

Branch from `develop`: `feature/<name>` for new work, `fix/<name>` for bug fixes. Never commit directly on `master` or `develop`.

## Commits

Use a short subject in the imperative mood ("Fix window drop on close"). The body says why the change is needed, not what the diff already shows.

## Pull requests

Open pull requests against `develop`. Keep each one focused on a single change, and fill in the template, including what you tested and what you could not test.

By contributing you agree that your work is licensed under the GPL-3.0, like the rest of the project.
