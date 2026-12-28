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

The dashboard shows the active project's manifest, engine, entry state, asset count, and recent projects from this studio session. Use the navigation drawer to switch between the dashboard, asset library, Pixel Art Editor, Animation Studio, and playtest. The other drawer entries reserve space for the planned editors.

Select **Import Project** from the dashboard or drawer to open the same dialog. Paste the full path to a project folder or its `project.json`, or use **Browse folders** to locate it. The studio validates the manifest using the project CLI and opens the project in place. Stop an active playtest before opening another project. You can switch back from **Recent projects** on the dashboard.

The [component reference and starter workspace](COMPONENTS.md) cover markup, styling, and how to connect a new tool.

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

## Animate a texture

Choose **State preview** beside **Save to Project** to test saved clips for the selected texture. Use the displayed shortcuts (1–9, 0, then A–Z), click a clip, or cycle through all clips with the left and right arrow keys. Space pauses or resumes and Escape closes the preview. **Hold to switch** returns to the previous held clip or the last selected clip on release. **Match cycle** keeps the same fraction of elapsed time between loops. Other transitions start on frame one. Preview controls leave the editor draft and playhead unchanged.

Select a timeline frame and choose **Frame events**. Add up to 16 named events with optional text values, such as `footstep` and `left`. Apply to flag the ruler, then save the clip to the project. Duplicate copies events, while Hold adds no events. Playback shows the last events and emits a bubbling `animation-frame-event` for each entry with a one-based frame number, name and optional value. Scrubbing only previews the selection. Lua exports ordered `events` tables for game code to handle.

Select a visible layer and frame, then open **Pivot & hitboxes**. Click the sprite to place the rotation and scale pivot. Choose **Draw box** and drag to add up to 16 body, hurt or attack boxes. Adjust the selected guide in source pixels. Apply updates the draft, then **Save to Project** stores the clip. **Show guides** toggles the preview overlay. Lua exports frame-local pixel coordinates. Combined sheets use the first visible guided layer’s pivot and axis-aligned bounds for all visible boxes. Runtime collision handling is separate.

Set cell sizes that divide the texture evenly and open **Manage sprites**. Add blank or duplicate inserts after the selection. Earlier and Later move cells. **Apply sheet** saves every layer, updates saved project clips and the active browser draft, and resets timeline history. Multi-row sheets pad the final row with transparent cells. Remove references before deleting a used sprite. Re-export external files after layout changes.

Select a populated layer and frame, then choose **Edit frame**. Pixel Art Editor opens the original sprite before motion transforms. **Apply frame** (Ctrl/Cmd+S) updates the project sheet and returns to Animation Studio. Every clip using those pixels sees the change. **Cancel** discards the edit. Apply before reloading, since frame edits are held in memory.

Use the toolbar arrows or Ctrl/Cmd+Z to undo and Ctrl/Cmd+Shift+Z or Ctrl+Y to redo. Text and number fields keep their native shortcuts while focused. Scrubbing preserves redo. History holds up to 40 edits for the current texture and resets on reload or texture change. The restored draft is autosaved.

Choose **Animate** on a texture in the Asset Library or open **Animation**. Set cell width and height in pixels and the default frame duration in milliseconds. Click cells in order or slice all complete cells from left to right, top to bottom. Select thumbnails to edit timing, duplicate, reorder or remove frames. Onion skin overlays adjacent poses while paused.

Use **New clip** for an empty timeline or **Duplicate** to start from the current animation. Enter a unique name such as `walk_left` and choose **Save to Project**. Each texture has a library in `animations/texture-<asset-id>.clips.json`. A different name adds a clip. Saving with an existing name updates that clip after confirmation. Use **Project clips** to switch and **Refresh** to pick up changes from another editor. Lua export still operates on the selected clip.

Studio autosaves one draft per project and texture in browser storage. Reopen the same browser, address and port to resume. **Download clip** downloads an editable `.animation.json` file. To restore it, select the matching texture ID and image dimensions and choose **Load file**. Files reference the texture without embedding its pixels.

Drag the timeline ruler to scrub, or focus it and use arrow keys, Home and End. Select a layer and frame, press **Keyframe**, then click a sprite cell to set its pose. **Hold** inserts time across all layers. **Blank key** hides a pose until the next key. **Clear key** continues the preceding pose. The eye toggles layer visibility in the preview and export. Older clips open on one layer.

**Export Lua** downloads one clip as a module returning a GraphicsComponent table. When every frame has exactly one visible sprite, the clip references the original project texture. For overlapping sprites or empty frames, use **Save sheet** as well and import the PNG as a texture with the displayed ID (for example, `walk.sheet`). See [engine animation](../../docs/ANIMATION.md).

On a visible keyframe, choose **Move**, **Scale** or **Rotate** and drag on the stage. Scale uses vertical movement and rotation follows the pointer around the sprite center. X and Y are offsets from the center in stage pixels. **Motion tween** links the current pose to the next key and selects that endpoint for editing. With no later key it creates an endpoint at least ten frames ahead. Adjacent keys get nine intermediate frames across all layers. Select the start key again to disable tweening. Transformed clips use 480 × 320 cells in the exported sheet (up to 96 frames).

Select a frame in a motion tween and choose **Easing** above the stage. **Ease in** starts slowly, **Ease out** slows near the end, and **Ease in-out** does both. **Linear** is the default. At a shared key, the selector edits the outgoing tween. The frame range beside it identifies the affected span.

Choose **Custom** to edit a cubic Bézier curve. Drag the blue and orange handles or enter X1, Y1, X2 and Y2 from 0 to 1. The white marker tracks the current frame. Switching presets preserves the custom settings for that tween.

## Test a project

- **Play** builds the current files on disk using the project exporter and opens the game in a native window.
- **Stop** closes the studio's game process. **Restart** opens the same staged runtime with its test saves.
- **Clean Playtest** opens the last successful build in a separate runtime with a fresh save directory. Use **Play** to pick up edits made since that build.
- Build and engine output appear in the playtest panel. Playtest files live under `build/studio` and the studio removes its test session when it shuts down normally.

The library previews project sources. Playtests use staged files, so test saves are separate from the project's source files.

## Paint sprites and tiles

Open **Pixel Art** for the canvas. Rendering and painting use native browser APIs. The build selects a small set of Lucide icons from the development-only `lucide-static` package; no icon runtime or remote requests are needed. Icon buttons have accessible names and tooltips.

- In **Color & Swatches**, choose **Manage** to extract up to 256 frequent visible colors from the canvas or a project image, edit and reorder colors, or add a 2–32 step ramp. Import JSON, HEX (one RGB hex color per line) or GIMP GPL. Export JSON or HEX. **Save to Project** stores named palettes in `palettes.json`. Change the name to save a variation. To recolor pixels, open the target palette, expand **Swap colors on active layer**, and select the original palette. Both lists need equal length and unique source colors. **Apply swap** changes matching pixels in the selection or active layer in one undo step. Save the palette separately before swapping if you want to keep it.
- Draw with Pen, Eraser, Bucket, Pick Color, Line, Rectangle, and Ellipse. Use the color palette, hex input, opacity, brush size, and filled-shape option. Alt-click samples the visible artwork.
- The layer library shows thumbnails, a name filter, visibility, locks, and opacity. Add, duplicate, rename, drag to reorder, or merge down. Painting and fill affect the active unlocked layer; PNG export combines visible layers.
- Select an area to constrain painting. Move repositions its pixels within the active layer. Clear, flip, and crop work on the selection, or on the full canvas when applicable. Resize preserves pixel size with a top-left anchor.
- With Select, hold Shift while dragging to add an area, or Alt to subtract one (Alt takes priority when both are held). Separate areas and holes remain exact pixel selections across painting, copying, cutting, moving, flipping, and transforming. Crop uses the selection's rectangular bounds. A plain click deselects; a modifier-click without dragging preserves the selection. Ctrl/Cmd D deselects, cancelling any pending transform preview first. Text fields retain their normal shortcuts. Selection changes do not alter artwork or add undo entries.
- Copy Selected Pixels (Ctrl/Cmd C) keeps the active layer's selected pixels in the studio clipboard. Paste (Ctrl/Cmd V) creates a layer with their transparency and opacity, then switches to Move. The clipboard lasts for this page session. Each paste is one undoable change.
- Invert Selection (Ctrl/Cmd Shift I) complements the selection across the full canvas, including separate areas and holes. An empty selection becomes Select All; a full selection becomes deselected. Inverting changes no artwork or undo history and requires applying or cancelling a pending transform first. The toolbar's Pixel Art Help button opens the shared modal with tool shortcuts, selection gestures, panning, and transform guidance.
- Cut (Ctrl/Cmd X) copies selected pixels to that clipboard and clears them from a visible, unlocked active layer. Duplicate Selection (Ctrl/Cmd J) copies just the selected area to a new layer above the source at the same position, preserves its opacity, and switches to Move without replacing the clipboard. Cut and duplicate each support Undo/Redo as a single change; fields retain normal text shortcuts. Apply or cancel a pending transform first.
- Select or Move shows eight resize handles and a rotation handle on a visible, unlocked layer. Drag a handle, or use Transform Selected Pixels and the width, height, and angle fields. Shift keeps corner proportions or snaps rotation to 15 degrees. Preview always resamples the original selection with nearest-neighbor sampling. Apply (Enter) commits one undoable change; Cancel (Escape) restores the original pixels. Pending transforms allow zoom and Hand/Space panning. Pixels outside the canvas are clipped on Apply.
- The aspect-ratio lock beside W/H links both numeric fields and all resize handles without holding Shift. Locking captures the current proportions; unlocking allows independent resizing. Linked sizes round to whole pixels and stay within the 2048-pixel limit.
- Arrow keys nudge selected pixels by one canvas pixel; Shift+arrow moves ten. Ordinary selections stay within the canvas and each nudge is undoable. During a pending transform, arrows reposition its preview without changing scale or rotation; Apply commits the complete transform once and Cancel restores the original. Arrows keep their normal behavior in text and numeric fields.
- Spray (A) scatters the chosen color within the brush diameter, continuing while the pointer is held down. It respects selections, layer locks, and color opacity; one complete stroke is one undoable change. Escape cancels an unfinished stroke.
- Magic Wand (W) selects from active-layer colors, using tolerance 0–255 (maximum visible RGB/alpha difference, ignoring invisible RGB). Contiguous defaults on; disabling it matches colors across the canvas. Shift-click adds and Alt-click subtracts through the same selection masks. Selecting does not modify pixels or history.
- Lasso (F) selects a freehand outline: drag and release to close it automatically. Shift adds; Alt subtracts. It uses the same exact masks for separate areas and holes, cut/copy/paste, duplication, moves, transforms, and inversion. Escape, pointer cancellation, or focus loss cancels an unfinished lasso and restores the previous selection. A plain click deselects; modifier-clicks without an area preserve the selection. Straight samples are simplified while drawing; only the outline previews until release, keeping raster work off pointer movement. Selection changes do not alter artwork or history.
- Rectangle, Ellipse, and Polygon share a Shape style dropdown with Hollow and Filled. Hollow uses brush size for its outline; Filled paints the interior. Existing pixels inside hollow shapes stay untouched. Both styles retain selection clipping and Undo/Redo.
- Grow/Shrink Selection share a By amount (1–2048 px) in Selection actions. They apply square-pixel expansion/contraction, including diagonal neighbors, to the exact mask across separate areas and holes. Grow clips at canvas bounds and reduces holes; Shrink treats outside-canvas pixels as unselected, enlarges holes, and can remove thin/small areas completely. Sliding horizontal/vertical windows keep work linear in canvas size regardless of amount. These operations change no artwork, clipboard, or undo history and remain compatible with pixel tools, transforms, and inversion. Finish or cancel pending previews first.
- Border Selection uses that same By field as an inner border width. It subtracts the shrunken interior from the exact mask, retaining rims on separate islands, around holes, and along canvas edges. It includes diagonal neighbors, keeps the original holes unselected, and retains entire thin areas when the border width consumes them. No pixels or undo history change; resulting masks support existing pixel tools, cut/copy, transforms, and inversion. Pending previews disable the action.
- Smooth Selection uses By as a pixel radius and applies one majority pass over each square neighborhood, clipped to the canvas. Ties preserve the original pixel. The binary mask stays sharp; separate areas and holes retain their actual shape, though small islands/holes may disappear and nearby regions may merge at larger radii. It reuses the linear sliding-window passes, keeps only compact neighbor counts, and leaves artwork, clipboard, and undo history untouched. Pending previews disable the action.
- Polygonal Lasso (K) places corners with clicks; Enter, double-click, or Finish Selection closes the outline. Shift on the first click adds; Alt subtracts (Alt takes priority). Escape or switching tools cancels and preserves the existing selection; Backspace removes the last corner. Incomplete/collinear outlines stay open until fixed or cancelled. It reuses the freehand lasso's exact masks and the path preview controls, creates no artwork/history changes, and supports existing cut/copy/transforms/inversion. Temporary corners are not saved.
- Curve (Q): click start, end, then bend, or preview a bend and finish with Enter. Polygon (P): click corners and finish with Enter, double-click, or Finish Shape; Filled shapes fills the interior. Sharp rasterized previews respect brush size, selection masks, layer visibility and locks. Each completed shape is one Undo/Redo step. Escape or switching tools cancels, Backspace removes a point, and Space pans. Pending previews do not save or alter the working artwork.
- To deselect, click the canvas without dragging, press Escape, use Deselect, or press the active Select tool again to return to Pen. A deliberate drag within one enlarged pixel can still select that single pixel.
- Choose **Slice**, set the cell dimensions, and click the sheet. Export that cell as PNG, or extract it into a layered canvas. Edge cells are clipped to the image. No animation data is created.
- In **Asset Library**, select a texture or tileset and use **Edit in Paint**. Its saved layers reopen automatically; existing PNGs open as one layer. **Open PNG or Artwork** accepts local PNG and layered `.dxpaint` files.
- **Save to Project** (or Ctrl/Cmd S) registers a new texture/tileset, or updates the open asset while keeping its ID and references. The studio saves a PNG and layered `.dxpaint` pair under `artwork/studio/`, then commits the registry through the existing Python asset pipeline. Earlier managed versions are removed after a successful save. Original unmanaged image files are preserved. New tilesets require image dimensions divisible by their tile dimensions.
- Saves reject stale project versions, newer artwork versions, external source changes, and invalid images. Save while a staged playtest runs, then stop and use **Play** to rebuild with the saved graphics. Builds and project switching wait for an in-progress save. New IDs can be referenced by sprites or scenes; saving alone does not place a new sprite in a scene.
- **Download Layered Artwork** saves a portable `.dxpaint` copy; **Export PNG** downloads the visible composite. These downloads do not change the registry. The grid icon toggles pixel lines; zoom buttons and +/− shortcuts step through magnifications, with Fit available beside them.
- The canvas stays centered when it fits the workspace, with equal padding around larger artwork. Mouse-wheel zoom follows the pointer. Use Shift+wheel or the scrollbars to pan; Fit recenters the complete canvas. The inspector reserves matching scrollbar space on both sides of its panels.
- Hand (H) drags the zoomed canvas. Hold Space and drag for temporary panning from any drawing tool; releasing Space restores that tool. Panning preserves artwork, selections, and undo history. Space still types normally in fields, and releasing it or leaving the page clears temporary panning.

One working draft per project saves to this browser's local database after edits; Keep Color and Use locally update browser swatches. Reuse the same address and port (for example, `npm start -- --port 56313`) to restore drafts between studio sessions. Save Artwork provides a portable file independent of browser storage. Storage failures appear beside the canvas; keep a file copy of important work. Drafts exclude undo history and the temporary selection.

Canvas limits are 2048 pixels per side, 16 layers, and 2,097,152 pixels across all layers. Undo keeps up to 40 changes within a 32 MiB snapshot budget. Shortcuts are listed below the canvas. Cancel an unfinished stroke with Escape; use Ctrl/Cmd Z to undo and Ctrl/Cmd Shift Z to redo.

The paint workspace composes panel modules under `frontend/workspaces/pixel-art/components/`: tools/colors, layers, slicer, file operations, and project saves. Each panel owns its HTML, SCSS, and behavior. `paint-model.ts` owns bitmap operations, file validation, and history; `paint-drafts.ts` owns local persistence. `server/services/paint.ts` and `scripts/save-paint.py` handle project saves.

## Run the studio checks

Run `npm test` after `npm run build`. Checks cover bitmap operations, layered files, project saves, version conflicts, and project browsing. Set `DOEVILLE_STUDIO_TEST_ENGINE` to a built launcher to also verify that saved artwork reaches native playtests and that a failed rebuild preserves the previous playable build. These checks use temporary project copies and run sequentially to avoid competing native build processes on Windows.

Icons: [Lucide](https://lucide.dev), ISC license. The build includes the complete copyright and permission notice in the bundled sprite. See `node_modules/lucide-static/LICENSE` for the package notice.
