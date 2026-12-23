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

The dashboard shows the active project's manifest, engine, entry state, asset count, and recent projects from this studio session. Use the navigation drawer to switch between the dashboard, asset library, Pixel Art, and playtest. The other drawer entries reserve space for the planned editors.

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

The library previews project sources. Playtests use staged files, so test saves are separate from the project's source files.

## Paint sprites and tiles

Open **Pixel Art** for the canvas. The editor uses native browser APIs and adds no dependencies.

- Draw with Pen, Eraser, Bucket, Pick Color, Line, Rectangle, and Ellipse. Use the color palette, hex input, opacity, brush size, and filled-shape option. Alt-click samples the visible artwork.
- Add, duplicate, name, reorder, hide, and adjust opacity on layers. Painting and fill affect the active layer; PNG export combines visible layers.
- Select an area to constrain painting. Move repositions its pixels within the active layer. Clear, flip, and crop work on the selection, or on the full canvas when applicable. Resize preserves pixel size with a top-left anchor.
- Choose **Slice**, set the cell dimensions, and click the sheet. Export that cell as PNG, or extract it into a layered canvas. Edge cells are clipped to the image. No animation data is created.
- **Open Image** copies a registered project texture or tileset into the canvas. **Open File** accepts PNG and layered `.dxpaint` files. Project source files are preserved.
- **Save Artwork** downloads a `.dxpaint` file with editable layers. **Export PNG** downloads the visible composite for the existing asset importer. Exported files are not automatically registered or written over project assets.

One working draft per project saves to this browser's local database after edits; palette additions also stay in this browser. Reuse the same address and port (for example, `npm start -- --port 56313`) to restore drafts between studio sessions. Save Artwork provides a portable file independent of browser storage. Storage failures appear beside the canvas; keep a file copy of important work. Drafts exclude undo history and the temporary selection.

Canvas limits are 2048 pixels per side, 16 layers, and 2,097,152 pixels across all layers. Undo keeps up to 40 changes within a 32 MiB snapshot budget. Shortcuts are listed below the canvas. Cancel an unfinished stroke with Escape; use Ctrl/Cmd Z to undo and Ctrl/Cmd Shift Z to redo.

## Run the studio checks

Run `npm test` after `npm run build`. The catalog check opens the starter and verifies image preview and ranged audio. Set `DOEVILLE_STUDIO_TEST_ENGINE` to a built launcher to also exercise the native lifecycle with SDL's dummy video and audio drivers. The check uses a temporary copy of the starter to verify that a failed rebuild preserves the previous playable build.
