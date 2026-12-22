# Project Doeville X

A C++17 game engine using SDL2 and Lua. Game states, entities, layers, and assets
are defined in Lua, with presentation styles in CSS.

See [Engine reliability and crash reporting](docs/ENGINE_RELIABILITY.md) for the
review findings, resource ownership contracts, diagnostics, and regression tests.

The engine builds on Windows, Linux, and macOS with CMake. Install the native
SDL2, Lua, and zlib dependencies for your system, then build and test:

```sh
cmake -S . -B build/desktop -G Ninja
cmake --build build/desktop --parallel 4
ctest --test-dir build/desktop --output-on-failure
```

The executable and runtime data are under `build/desktop/bin/RelWithDebInfo/`.
See [Running the engine](docs/RUNNING.md) for platform setup, launch options,
and sample game controls.

Use the engine executable to build and package a standalone Lua project.

```sh
python -B tools/game_project.py build projects/starter
python -B tools/game_project.py package projects/starter
```

See [Standalone Lua projects](docs/PROJECTS.md) for the manifest, output paths,
and packaging the bundled sample.

Use [Doeville Studio](tools/asset_editor/README.md) to browse project assets and
launch a native playtest from the local web app.

See [AI-assisted development](docs/AI_DEVELOPMENT.md) for running a model against
a Lua project with a shared spending cap and per-stage usage reporting.

See [Lua entity behaviors](docs/AI_BEHAVIORS.md) for assigning reusable AI scripts.
See [Writing music in Lua](docs/MUSIC.md) for the text score format and playback commands.

## Existing Make targets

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
| project.json | Standalone project manifest for the bundled sample |
| projects/starter/ | Minimal standalone Lua project |
| packages.json | Dependency versions, download URLs, and checksums |
| lib/, build/, bin/, cache/ | Local dependencies and generated data |

Edit the Lua files under scripts/, styles under resources/style/, and settings
in config.ini. Rebuilding refreshes the staged runtime files.
