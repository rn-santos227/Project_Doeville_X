# Doeville Studio

The studio opens one Doeville X project on your computer. It includes a searchable asset library, image and tileset previews, WAV playback, and a native playtest panel.

## Start the studio

Use Node.js 22 or newer, Python 3, and an existing [Doeville X build](../../docs/RUNNING.md). From this directory:

```sh
npm ci
npm run build
npm start
```

Open the printed `http://127.0.0.1:…` URL. With no project argument, the studio opens `projects/starter`. The server looks for the engine at the standard CMake and Make output paths. If the engine is elsewhere, pass its path explicitly. Paths below are relative to `tools/asset_editor`.

```sh
npm start -- ../../projects/starter --engine ../../build/desktop/bin/RelWithDebInfo/project_doeville_x
```

On Windows, add `.exe` to the engine path and keep the engine's native toolchain and DLLs on `PATH`, as for `game_project.py build`. The CLI also accepts a project manifest path, `--python PATH`, and `--port PORT`. Port `0` selects a free port.

If the Windows exporter reports conflicting DLL paths, start the studio from the shell for the engine's toolchain. Remove unrelated directories carrying the conflicting DLL from that shell's `PATH` before starting the studio.

## Workspaces and importing projects

The dashboard shows the active project's manifest, engine, entry state, asset count, and recent projects from this studio session. Use the navigation drawer to switch between the dashboard, asset library, and playtest. The other drawer entries reserve space for the planned editors.

Select **Import Project** from the dashboard or drawer to open the same dialog. Paste the full path to a project folder or its `project.json`, or use **Browse folders** to locate it. The studio validates the manifest using the project CLI and opens the project in place. Stop an active playtest before opening another project. You can switch back from **Recent projects** on the dashboard.

Open **Components** in the drawer to preview shared controls. The [component reference and starter workspace](COMPONENTS.md) cover markup, styling, and how to connect a new tool.

## Project structure

| Folder | Owns |
| --- | --- |
| `frontend/components/` | Standalone component folders with an HTML fragment and SCSS per component. Components with behavior also have a TypeScript module. |
| `frontend/workspaces/` | Screens and feature-specific markup and behavior. |
| `frontend/composables/` | Navigation and reusable state such as playtest polling. |
| `frontend/services/` | Typed browser requests to the studio API. |
| `frontend/styles/` | Design tokens, shared style rules, and the studio layout. |
| `server/api/` | Local HTTP routes and delivery of the built frontend. |
| `server/services/` | Project inspection through the Python CLI, engine launch, and log streaming. |
| `shared/` | Types for messages exchanged by frontend and server. |

The root package keeps one dependency lockfile. `npm run build` builds both sides, or use `npm run build:frontend` or `npm run build:server` separately. `npm start` runs the Node server and serves the files produced in `dist/frontend/`.

## Test a project

- **Play** builds the current files on disk using the project exporter and opens the game in a native window.
- **Stop** closes the studio's game process. **Restart** opens the same staged runtime with its test saves.
- **Clean Playtest** opens the last successful build in a separate runtime with a fresh save directory. Use **Play** to pick up edits made since that build.
- Build and engine output appear in the playtest panel. Playtest files live under `build/studio` and the studio removes its test session when it shuts down normally.

The library is read-only during this milestone. Playtests use staged files, so test saves are separate from the project's source files.

## Run the studio checks

Run `npm test` after `npm run build`. The catalog check opens the starter and verifies image preview and ranged audio. Set `DOEVILLE_STUDIO_TEST_ENGINE` to a built launcher to also exercise the native lifecycle with SDL's dummy video and audio drivers. The check uses a temporary copy of the starter to verify that a failed rebuild preserves the previous playable build.
