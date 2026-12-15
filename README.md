# Project Doeville X

A C++17 game engine using SDL2 and Lua. Game states, entities, layers, and assets
are defined in Lua, with presentation styles in CSS.

See [Engine reliability and crash reporting](docs/ENGINE_RELIABILITY.md) for the
review findings, resource ownership contracts, diagnostics, and regression tests.

See [Running the engine](docs/RUNNING.md) for setup instructions, Windows run
commands, sample game controls, and troubleshooting.

## Requirements

- A C++17 compiler compatible with GCC build flags.
- GNU Make, Python 3, curl, and CMake.
- On Windows, a MinGW/MSYS2 toolchain with its executables on PATH.
- SDL2, SDL2_image, SDL2_ttf, Lua, and zlib. The SDL and Lua versions and download
  checksums are declared in packages.json; zlib must be provided by the toolchain.

## Build and run

Run commands from the project root:

```sh
python package.py
python package_check.py --fail-on-missing
make -j4
cd bin
./project_doeville_x
```

Use python3 on systems where Python 3 is available under that name. The Makefile
uses python on Windows and python3 elsewhere; override it with PYTHON if needed.

Dependencies are downloaded and installed into lib/. A regular make invocation
checks the local installation and runs package.py when a dependency is missing.
Dependency installation returns a nonzero exit code if processing fails.

On Windows, the executable is project_doeville_x.exe. Run it from bin/ so the
relative paths in config.ini resolve correctly. The build copies configuration,
resources, scripts, and locally installed dependency DLLs into bin/.

## Build targets

| Command | Output in bin/ |
| --- | --- |
| make or make release | project_doeville_x |
| make debug | project_doeville_x_debug |
| make asan | project_doeville_x_asan |
| make tsan | project_doeville_x_tsan |
| make pgo-generate | project_doeville_x_pgo_gen |
| make pgo-use | project_doeville_x_pgo_use |

Windows outputs have the .exe extension. Each mode has its own object directory
under build/, and generated dependency files track header changes. Sanitizer
targets require compiler and platform support.

For profile guided optimization, build pgo-generate, run that executable through
a representative workload, then build pgo-use. Both modes share profile data in
cache/pgo/.

make clean removes build/ and bin/. It preserves downloaded dependencies, the
source configuration, and cache contents. make test runs the build and dependency
tooling tests without downloading packages. make test-runtime runs engine
lifecycle, concurrency, resource ownership, and isolated crash-reporting tests.

`make test-physics` builds and runs the headless C++ physics regression suite.
See [Physics behavior and configuration](docs/PHYSICS.md) for collision shapes,
movement settings, and body types.

## Project layout

| Path | Purpose |
| --- | --- |
| src/ | C++ engine, components, systems, services, and Lua bindings |
| scripts/ | Lua states, layers, entities, and asset definitions |
| resources/ | Graphics, fonts, styles, and cursor images |
| dependency/ | Dependency download, extraction, and build helpers |
| tools/ | Portable build support |
| tests/ | Tooling regression tests |
| config.ini | Window, rendering, paths, and engine settings |
| packages.json | Dependency versions, download URLs, and checksums |
| lib/, build/, bin/, cache/ | Local dependencies and generated data |

Edit the Lua files under scripts/, styles under resources/style/, and settings
in config.ini. Rebuilding refreshes the runtime copies in bin/.
