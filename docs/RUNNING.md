# Running Project Doeville X

This guide explains how to build and run the SDL2 and Lua game engine, including
the sample game shipped with the project. The Windows instructions match the
toolchain used to build this checkout.

## Quick start on Windows

Open PowerShell with your compiler, GNU Make, and Python available on `PATH`.
Run these commands from the project root:

```powershell
Set-Location 'D:\Projects\project_doeville_x'
python -B package_check.py --fail-on-missing
make -j4
Set-Location .\bin
.\project_doeville_x.exe
```

Change the first path if your checkout is elsewhere. The dependency check should
print `[OK]` for SDL2, SDL2_ttf, SDL2_image, and Lua. If it reports `[MISSING]`,
follow the dependency setup section below before continuing.

A successful build creates `bin/project_doeville_x.exe` and copies the runtime
files into `bin/`. The engine opens the main menu; click **Start Game** or press
**Enter** to enter the sample game.

**Launch from inside `bin/`.** Configuration, scripts, fonts, and other resources
use paths relative to the current working directory. Launching the executable
from the project root can cause missing configuration or resource errors.

## Required tools

| Tool | Purpose |
| --- | --- |
| GCC / `g++` with C++17 support | Compile the engine and native dependencies |
| GNU Make / `make` | Run the project Makefile and build Lua |
| Python 3.8 or newer | Run the build and dependency helper scripts |
| CMake | Build dependencies that use CMake |
| curl | Download dependency archives over HTTPS |
| zlib development files | Satisfy the engine's `-lz` linker requirement |
| A graphical desktop and display driver | Open the SDL window and renderer |

The Python helpers use the standard library; no `pip install` step is required.
The Makefile uses GCC flags and does not provide an MSVC build configuration.

Check that the tools are available:

```powershell
g++ --version
make --version
python --version
cmake --version
curl --version
```

### Windows toolchain and PATH

This checkout was built using the MSYS2 MINGW64 compiler and Python under
`C:\msys64\mingw64\bin`, with GNU Make under `C:\msys64\usr\bin`.
If that installation already exists, add it to the current PowerShell session:

```powershell
$env:Path = 'C:\msys64\mingw64\bin;C:\msys64\usr\bin;' + $env:Path
```

CMake must also be available on `PATH`. Keep the compiler's directory on `PATH`
when launching the game so Windows can locate its runtime DLLs.

For a new installation, follow the [MSYS2 environment guide](https://www.msys2.org/docs/environments/).
MSYS2 currently recommends UCRT64 for new users. Use one environment consistently
for the compiler, zlib, Python, and dependency builds. Existing MINGW64 binaries
in `lib/` were built with a different C runtime from UCRT64; changing environments
requires rebuilding the native dependencies with the selected toolchain.

When using MSYS2, install both GNU `make` and the matching native MinGW Make
utility (`mingw32-make`) for your environment. The dependency builder can use
`mingw32-make` to select CMake's MinGW Makefiles generator.

## Install or check dependencies

The dependency manifest is [packages.json](../packages.json):

| Dependency | Version | Local installation |
| --- | --- | --- |
| SDL2 | 2.26.5 | `lib/SDL2_build/` |
| SDL2_ttf | 2.20.1 | `lib/SDL2_ttf_build/` |
| SDL2_image | 2.6.3 | `lib/SDL2_image_build/` |
| Lua | 5.4.6 | `lib/Lua_build/` |

From the project root, check the existing installations:

```powershell
python -B package_check.py --fail-on-missing
```

If all four packages report `[OK]`, proceed to the engine build. If packages are
missing, install them with:

```powershell
python -B package.py
python -B package_check.py --fail-on-missing
```

`package.py` downloads archives, checks their configured SHA-256 checksums, extracts
sources, and builds the dependencies into `lib/`. This step needs internet access
and the native build prerequisites. The first installation can take longer than
an engine build. zlib and system prerequisites used by the SDL libraries must be
supplied by your toolchain or operating system.

The installer processes the manifest's packages, including existing installations,
so skip it when the dependency check already passes. A regular `make` invocation
also checks dependencies and runs the installer if any package is missing.

`[OK]` means the installation directory exists and is nonempty. Compiler or linker
errors can still reveal an incomplete installation or an incompatible toolchain.

## Build and run

### Release build

From the project root:

```powershell
make -j4
Set-Location .\bin
.\project_doeville_x.exe
```

`-j4` allows four concurrent build jobs. Use a smaller number if the build exhausts
available memory. The default release build uses `-O3` optimization.

### Debug build

From the project root:

```powershell
make -j4 debug
Set-Location .\bin
.\project_doeville_x_debug.exe
```

The debug build includes symbols and uses `-O0`. Each build mode has its own object
directory under `build/`, so switching modes does not reuse another mode's objects.

### Other targets

| Command from the project root | Result |
| --- | --- |
| `make release` | Build the default release executable |
| `make asan` | Build `project_doeville_x_asan.exe` with AddressSanitizer |
| `make tsan` | Build `project_doeville_x_tsan.exe` with ThreadSanitizer |
| `make pgo-generate` | Build `project_doeville_x_pgo_gen.exe` to collect profiles |
| `make pgo-use` | Build `project_doeville_x_pgo_use.exe` using collected profiles |
| `make copy_runtime` | Refresh configuration, scripts, resources, and dependency DLLs in `bin/` |
| `make test` | Run the Python tooling regression tests |
| `make clean` | Remove `build/` and `bin/` |

Sanitizer targets require compiler and platform support; availability depends on
your toolchain. For profile guided optimization, build `pgo-generate`, run that
executable from `bin/` through a representative workload, exit normally, and then
build `pgo-use`. Both modes use profile data in the project root's `cache/pgo/`.

`make clean` preserves `lib/`, the source files, and the root `cache/` directory.
Runtime logs and caches inside `bin/` are removed along with that directory.

To select a different Python executable available on `PATH`:

```powershell
make -j4 PYTHON=python3
```

### Linux command syntax

With GCC, GNU Make, Python 3, CMake, curl, zlib development files, and the SDL
libraries' native build prerequisites installed, use:

```sh
cd /path/to/project_doeville_x
python3 -B package_check.py --fail-on-missing
# If dependencies are missing, run: python3 -B package.py
make -j4
cd bin
./project_doeville_x
```

Non-Windows executables have no `.exe` suffix. Linux builds were not validated in
this Windows workspace. This guide does not cover macOS setup; the current
dependency helper selects Lua's `linux` target for every non-Windows system.

## Sample game controls

These bindings are defined in the shipped Lua scripts and engine input handler.

| Key or action | Effect |
| --- | --- |
| Click **Start Game** or press **Enter** in the menu | Start the sample game |
| Arrow keys | Control player movement and turning |
| **Z** | Fire |
| **X** | Brake |
| **R** | Reload |
| **Escape** during gameplay | Open the return-to-menu confirmation |
| **=** / **-** | Zoom the camera in / out |
| **Q** / **E** | Rotate the camera |
| **F1** | Print the current help-toggle message |
| **F2** | Toggle the runtime debug mode |
| **F3** | Toggle pause |
| **F4** | Reset the game-state manager |
| **F5** | Exit immediately while runtime debug mode is enabled |
| Click **Exit** in the main menu | Quit the engine |

The F2 runtime debug toggle is separate from choosing the `make debug` build.

## Configure the engine and refresh game files

Edit the project root's [config.ini](../config.ini). Useful settings include:

| Section and setting | Shipped value | Purpose |
| --- | --- | --- |
| `[Window] width` / `height` | `1280` / `720` | Window dimensions |
| `[Window] fullscreen` | `false` | Fullscreen mode |
| `[Window] max_fps` | `60` | Frame-rate cap |
| `[Video] opengl` | `false` | OpenGL mode selection |
| `[Video] vsync` | `false` | Vertical synchronization |
| `[Game] initial_state` | `MainMenuState` | Initial Lua game state |
| `[Font] default_path` | `resources/fonts/system.ttf` | Default font resource |

Edit game definitions in `scripts/` and styles in `resources/style/`. Refresh the
runtime copies from the project root, then restart the engine:

```powershell
make copy_runtime
Set-Location .\bin
.\project_doeville_x.exe
```

A normal build also refreshes these files. Edit the source copies in the project
root for lasting changes; subsequent refreshes overwrite the copies in `bin/`.
C++ source and header changes require a build with `make` or the chosen mode target.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| `make`, `g++`, or Python is not recognized | Verify `PATH` and run the version commands above. Use the compiler and native dependencies from the same environment. |
| A package reports `[MISSING]` | Run `python -B package.py` from the project root and inspect the first reported package error. |
| Dependency download fails | Check connectivity, curl availability, and the download URL shown in the installer output. |
| CMake cannot find a build program or compiler | Ensure the selected toolchain, CMake, and a compatible Make utility are available in the same shell. |
| Linker reports `cannot find -lz` | Install zlib development files for the active compiler environment. |
| Windows reports a missing DLL | Launch from `bin/` with the toolchain directory on `PATH`; `make copy_runtime` refreshes the locally installed dependency DLLs. |
| `config.ini`, fonts, or scripts cannot be found | Confirm the working directory is `bin/` and refresh runtime files with `make copy_runtime`. |
| Configuration or script edits have no effect | Refresh `bin/` from the source copies and restart the engine. |
| SDL window or renderer initialization fails | Use a graphical desktop, inspect the engine log, and start with the shipped `opengl = false` and `vsync = false` settings. |
| Build errors appear after changing toolchains | Rebuild native dependencies with the chosen compiler and use `make clean` before rebuilding the engine. |

When launched from `bin/`, the engine writes logs to:

- `bin/resources/logs/logs.txt` for engine messages.
- `bin/resources/logs/lua_logs.txt` for Lua messages.

Read these files when startup fails or a Lua script reports an error.

## Crash reports

Startup and runtime failures return a nonzero exit status. Diagnostic reports are
written to `resources/logs/crashes/` relative to the working directory (normally
`bin/resources/logs/crashes/`). Windows native faults also attempt a same-name
`.dmp` file. Keep the matching executable and symbols with a report.

Use `--no-error-dialog` to suppress the final dialog in an unattended run.
Reports remain local. See [Engine reliability](ENGINE_RELIABILITY.md) for capture
limits, resource ownership contracts, and `make test-runtime`.
