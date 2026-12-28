# Standalone Lua projects

Build the native engine once using the [desktop build instructions](RUNNING.md).
Then use the same executable to build or package any Lua project. The starter
opens a window with a Lua-defined counter. Press **Space** to increment it,
**S** to save, **L** to reload, or **Esc** to quit. It automatically restores
the last saved count when you reopen the same runtime folder. See
[Scene files and save slots](SCENES.md) for the Lua API. The grass preview
uses a registered texture, described in [Importing assets](ASSETS.md).
Use the [scene editor](EDITOR.md) to edit its starting layout.
Press **Tab** or gamepad **Start** to open [Controls](INPUT.md) and change
the starter's keyboard and gamepad bindings.
The starter plays a streamed WAV-backed theme and a sampled counter effect.
Press **M** or click the **left stick** to open the [Audio settings](AUDIO.md)
panel. Its sliders and Back button support keyboard and gamepad navigation.
[Anchored UI panels](UI.md)
Press **R** or click the **right stick** to drop a ball through the decorative
grass and onto the solid stone floor. [Tilesets and tilemaps](ASSETS.md#tilesets-and-tilemaps)
When the counter increases, the robot cheers and a frame event plays the
counter sound. [Sprite animation](ANIMATION.md)
The antenna emits continuously, and the cheer releases a burst of gold
sparks. [Particle emitters](PARTICLES.md)

```sh
python -B tools/game_project.py build projects/starter
python -B tools/game_project.py package projects/starter
```

Use `python -B tools/game_project.py inspect projects/starter` to print project
metadata and the asset catalog as JSON. The studio uses the same project tool
to read the catalog and build native playtests.

`build` prints the launcher path in a fresh directory under `build/projects/`.
`package` prints the ZIP path under `dist/`. Extract the whole archive and run
the launcher inside its project folder. Pass `--output` to choose a new build
directory or a specific ZIP path.

The commands default to the CMake launcher in `build/desktop/bin/RelWithDebInfo/`.
Use `--engine` with a different CMake configuration or the executable built by
Make. Use `.` as the project path to export the bundled sample with its root
manifest.

```sh
python -B tools/game_project.py build . --engine bin/project_doeville_x
python -B tools/game_project.py package . --engine bin/project_doeville_x
```

With a Make build on Windows, use `bin/project_doeville_x.exe` for `--engine`.
Windows exports bundle the launcher's required non-system DLLs. Run the export
command with CMake, `objdump`, and the engine's native dependency directories
available on `PATH`. Linux and macOS exports use the native libraries installed
on the target machine by default.

## Release ZIPs

The [Engine builds workflow](../.github/workflows/engine.yml) publishes the
bundled sample as a workflow artifact after it starts successfully from the
extracted ZIP. Choose Windows x86-64, Linux x86-64, macOS Apple Silicon, or macOS
Intel. Extract the whole ZIP to a writable folder and run `doeville-sample.exe`
on Windows or `./doeville-sample` from a terminal on Linux and macOS. The ZIPs
include game dependencies. Linux uses the system glibc and desktop drivers and
is tested on Ubuntu 24.04. The macOS ZIPs are tested on macOS 15 and use ad-hoc
signatures.

To build a release for your own project, build the engine on the target OS and
architecture and pass `--bundle-runtime` to the package command.

```sh
python -B tools/game_project.py package projects/starter --bundle-runtime
```

The default release ZIP name includes the OS and architecture. Linux packaging
uses `ldd` and `patchelf`. macOS packaging uses the Homebrew dependencies from
the desktop build, plus `delocate==0.13.0` and Apple's command-line tools.
These tools are needed on the packaging machine.

## Project layout

Copy `projects/starter/` to its own directory, then edit its manifest,
configuration, and Lua files. Pass that directory or the manifest path to
either command.

| Manifest field | Purpose |
| --- | --- |
| `schema_version` | Manifest format version. Use `1`. |
| `id` | Lowercase project identifier used for the launcher and output names. |
| `version` | Project release version in `major.minor.patch` form. |
| `config` | Project-relative runtime configuration. Defaults to `config.ini`. |

Set the window title and initial Lua state in the configuration. Keep Lua files
under `scripts/` and assets under `resources/`. The exporter supplies the
engine's default font and cursor images and lets project resources override
them. The exported launcher loads the project beside it, and
`--runtime-dir <directory>` can select another runtime explicitly. Use a
writable directory for caches and diagnostics.
