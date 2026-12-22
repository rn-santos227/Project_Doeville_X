# Doeville X Game Studio plan

Build a lightweight local web app that shortens the time between making a change and playing it in Doeville X. A developer can open a project, author and connect its assets, then play and package the game from the studio. The browser hosts the editors and the local Doeville X executable runs the game. Projects use the existing engine formats and remain editable from the command line.

## Product goals and release checks

| Goal | Product decision | How to check it |
| --- | --- | --- |
| Efficient | Carry stable asset IDs between editors, link diagnostics to the affected file or asset, and reuse the prebuilt engine for playtests. Keep publish and Play available from every workspace. | Time the path from opening the starter to first play, then from editing dialogue to hearing its cue in the game. Compare it with the same native workflow and record editor time, build time, and handoffs separately. |
| Lightweight | Run the manual workflow locally after setup. Use native browser controls, load heavier editors on demand, generate previews only for visible or selected assets, and reuse existing tooling. Keep the zero runtime npm dependency budget. | On a documented reference project and machine, record startup time, paint and timeline responsiveness, memory, and transferred editor bytes. Use the first working slice as the baseline for checking regressions. |
| Cross-platform | Provide the same studio commands and project format on Windows, Linux, and macOS. Use each host's native Doeville X binary and package for that host's OS and architecture. | Extend the existing engine CI matrix with studio startup, import and save, a headless playtest, and package startup from extraction. Test project paths with spaces and cover Windows, Ubuntu, and both macOS architectures already in the matrix. Share one starter project fixture across hosts. [Engine CI matrix](../.github/workflows/engine.yml) |
| Token efficient | Keep editing, validation, search, reference lookup, and standard Lua completions local. Start an AI request only when the developer asks for a specific change. Send selected context and ask for a compact proposal. | Verify that the complete manual workflow makes zero model calls. For the demo's Lua interaction, record the context sent, generation calls, and input and output tokens per accepted patch. A normal suggestion uses one bounded generation. Repeat viewing of the result uses the saved proposal. |

## MVP

A developer can create and ship a small, playable level using the studio's manual tools. The release demo is a room with a handmade animated character, a solid floor, a pickup, and a short score. A guard offers a branching conversation. Picking up a token unlocks one response, and choosing it plays a cue and opens the exit. The developer can test both outcomes in the actual engine, then hand someone a ZIP that runs on the target OS with the engine's normal platform requirements.

| Area | MVP scope |
| --- | --- |
| Project dashboard | Create a project from a copy of the starter or open an existing `project.json`. Show the active project, entry state, engine executable, and current build status. Allow editing the title and selecting an existing entry state. |
| Asset library | Search and preview registered PNG textures, tilesets, and WAV sounds and music. Import, reimport, and replace sources while preserving asset IDs and tileset cell sizes. Surface missing files, changes on disk, and invalid media. |
| Pixel art | Draw a transparent sprite or tile with a pencil, eraser, fill, eyedropper, palette, and pixel grid. Provide undo per stroke, zoom, reopenable drafts, and PNG export through the asset importer. |
| Sprite sheets and animation | Slice an imported sheet by grid or custom rectangle. Draw or duplicate frames, trim and join frame sequences, reorder and time frames, and preview loops. Export a PNG sheet and Lua clip data for idle and walk. |
| World and entities | Paint a tilemap, mark solid tile IDs, and place Lua entity templates on a scene grid. Use an inspector for position and for the supported sprite, clip, collider preset, and interaction fields on studio templates. Connect a basic pickup or NPC interaction through a starter snippet and edit the result in Lua. |
| Lua editor | Open project scripts with syntax highlighting, tabs, search, indentation, and a compile-only syntax check. Suggest engine APIs, starter snippets, and known asset, entity, and scene IDs locally. Link diagnostics to the source line when available. |
| Optional AI assist | Request a Lua patch for one selected function or diagnostic. Preview the context and budget before sending, then review and apply the patch through the normal editor. |
| Dialogue storyboard | Arrange speaker and line cards on a visual board. Connect choices and endings, gate a choice with a boolean flag, and attach the conversation to an NPC or scene event. Preview branches in the browser and export dialogue that runs with Doeville's keyboard and gamepad UI. |
| Music scores | Compose a short score in a piano roll with editable score text, tempo, meter, voices, instruments, notes, and rests. Copy or move a phrase and audition a loop. Export the score for native playback and assign it to a scene or interaction with a Lua snippet. |
| Doeville X playtest and package | Build and launch the currently published project in the native engine. Show build and runtime output, and offer Stop, Restart, and Clean Playtest. Validate assets and references the editor can resolve. Package a ZIP and check startup from an extracted copy. |

The entire MVP can be used offline after setup and uses zero model tokens in manual mode. Its one optional paid workflow is a scoped Lua suggestion. Prompt-driven art, dialogue, or score edits, full scene-flow graphs, and richer gameplay wiring are follow-up work.

## How the studio uses Doeville X

| Studio output | Engine contract and validation |
| --- | --- |
| Texture, tileset, sprite sheet, sampled audio | Publish through the current importer and record stable IDs in `assets.json`. Validate tile size, media format, source hash, and PNG bounds. Calculate animation rectangles in source pixels and check them against the published sheet. [Asset format](ASSETS.md) · [Animation format](ANIMATION.md) |
| World and entities | Publish tilemaps as engine-compatible `.asset.lua` data and entity placements as versioned `.scene` files. Reuse the scene codec and keep entity IDs and template names stable. Open dynamic maps and templates in the Lua editor. [Tilemaps](ASSETS.md#tilesets-and-tilemaps) · [Scene format](SCENES.md) · [Current scene editor](EDITOR.md) |
| Score | Export Doeville's score notation and a playback snippet. Use Web Audio for browser audition and the native score parser for authoritative validation. In the visual editor, notes and rests fill each voice in sequence, simultaneous notes use separate voices, and voices have equal bar counts. Preserve hand-written notation in the text view when the piano roll cannot round-trip it. [Score format and playback](MUSIC.md) |
| Scripts and dialogue | Save hand-authored Lua and export dialogue as a deterministic Lua data table with a small presenter. Check scripts with a compile-only invocation using the engine's Lua version. Use the current UI, animation, scene, and audio bindings where applicable. [Lua behaviors](AI_BEHAVIORS.md) · [Doeville UI](UI.md) |
| Playable build and release ZIP | Reuse `tools/game_project.py build` and `package` with the installed engine. Use `--check-runtime` for the startup check and a native playtest for gameplay behavior. Build the MVP on the developer's host OS using the existing platform toolchain. [Project build and package](PROJECTS.md) · [Engine launch options](RUNNING.md) |

### Doeville X playtest

1. **Check.** Detect a missing engine, invalid or stale registered sources, bad frame rectangles, broken storyboard links, and unresolved literal project references. Check Lua syntax and show actionable diagnostics.
2. **Play.** Show which published revision will run. If there are draft changes, give the developer the choice to publish them first or play the current published version. Stage a fresh build in an isolated, writable runtime directory and launch its executable. Display engine and build logs in the studio, with paths and line numbers where available.
3. **Retest.** Stop ends the studio's own game process. Restart relaunches the same build and preserves that test run's saves. Clean Playtest starts with a fresh runtime and save directory. Play builds again after a publish. If a new build fails, keep the previous successful run available and display the reason for failure.
4. **Package.** Build a ZIP with the existing exporter and verify startup from a fresh extraction. Run the demo's gameplay checklist separately with the native launcher, including the dialogue choices, collision, animation, and audio cue.

### Dialogue storyboard

- Give each card a stable ID, speaker, text, staging notes, and either a next card, a set of choices, or an ending. Cards can reference portraits and backgrounds for the browser storyboard. Start gameplay conditions with named boolean flags and emit named outcomes that the host Lua state handles.
- Preview from any card and set example flag values. Show the path taken and flag broken links, unreachable cards, and conditional choices with no fallback. Support intentional loops, such as returning from a shop question to a greeting.
- Use `ui.show` and `ui.pollEvent` for the first native presenter. Wire conversations through an NPC interaction, scene entry, or Lua event. Verify text fits the panel and that closing the conversation returns input to gameplay. Add native portraits, typewriter text, and camera cues as the UI and runtime gain the necessary features.

## Milestones and release gates

| Milestone | What ships | Done when |
| --- | --- | --- |
| 1. Project shell and native playtest | Project dashboard, engine path, read-only asset library, build output, Play, Stop, Restart, and Clean Playtest. | Open a starter copy in the browser, launch it in Doeville X, stop and restart it, and start a clean test with its own save directory. A failed build shows what to fix. |
| 2. Asset authoring | Import, reimport, source replacement, pixel art, slicing, and clip editing. | Draw a sprite and a tile, reopen the art draft, publish a sheet, and verify idle and walk clips in a playtest. An invalid replacement leaves the previous asset usable. |
| 3. World and Lua | Tile painting, collision, entity placement and inspector, basic interaction snippets, local suggestions, and syntax diagnostics. | Paint the room, place the character and pickup, and test movement, collision, and pickup behavior. A deliberate Lua syntax error is shown at its source line. |
| 4. Dialogue and music | Storyboard with branch preview and native presenter, plus score composition and export. | Play both guard outcomes using keyboard and gamepad, including the flag-gated response. Confirm that the intended outcome changes the game state, plays the authored cue, and lets the player regain control. |
| 5. Scoped AI assistance | A single optional Lua patch workflow with context preview, session budgets, and patch review. | Request a patch for the demo interaction and check its usage data. Apply it explicitly after local validation. Verify that exhausted budgets block generation, ambiguous usage remains reserved, and reopening the same proposal reuses its saved result. |
| 6. MVP release | Publish review, project checks, verified ZIP export, and the finished demo. | Complete the demo with zero model calls, reopen its drafts, and verify that the extracted package launches. Pass the cross-platform smoke checks and record the workflow and performance measurements. Check recovery for stale edits and interrupted multi-file publishes. |
| 7. Deeper studio tools | Scene navigation and transition graph, reusable entities, richer gameplay actions and settings, and optional AI proposals for selected dialogue or builder tasks. | Extend the demo to two linked scenes with reusable entities. Prioritize further work from that workflow, including layered art and onion skinning, animation events, staff notation and WAV rendering, and dialogue localization and voice. |

## Architecture and persistence

- Put the studio in `tools/asset_editor/`. Use Node.js, strict TypeScript, native browser modules, and SCSS. Use the browser's DOM, Canvas 2D, and Web Audio for the editors. Start with zero runtime npm packages and three development dependencies, `typescript`, `sass`, and `@types/node`.
- Run the UI and API on loopback for one project per instance. Use a thin bridge to the Python project loader, asset importer, scene codec, build and package commands, and AI ledger. Keep process launch arguments, upload bounds, and project-relative file access within the local server.
- Share a project index so a sprite, tile, score, or conversation can open from the tool that uses it. Keep editable, versioned drafts apart from generated game files. Use explicit publish to preview destination files and changes to stable IDs. Write deterministic exports for review and regeneration.
- Validate staged outputs and check source revisions before committing. Compare registry revisions under the existing lock. Publish new files before switching references to them, retain recoverable prior files, and surface conflicting external edits. Exercise the failure paths for sprite sheet plus Lua data and for dialogue data plus its state integration.

## AI integration and token use

Manual authoring and local Lua suggestions stay available without credentials. A developer can paint every frame by hand and ask AI to wire that character into gameplay. The MVP offers one action, **Suggest Lua patch**, for a selected function or diagnostic.

1. **Resolve context locally.** Use the project index to find the selected Lua region, relevant API signatures, and referenced IDs. Show the developer what will be sent and an estimated input size. Include further files or excerpts only when the developer selects them. Use short excerpts of relevant diagnostics when they help explain the task.
2. **Bound the generation.** Request one compact patch with a small output allowance. Keep a combined input and output token cap per session, an optional USD cap, and per-call limits. Adapt the existing provider and ledger for short, proposal-only tasks and reserve counted input and bounded output before generation. A follow-up or retry is a new explicit action. [Existing AI usage and reporting rules](AI_DEVELOPMENT.md#spending-and-reporting)
3. **Validate and reuse locally.** Check the proposed patch for syntax, valid references, and changes to the selected revision. Show the diff before applying and save the proposal for later review. A developer can repair it by hand or send a narrower follow-up with the relevant error and changed lines. Later AI-assisted builder actions use the same preview, undo, and publish flow as manual edits.
4. **Show the actual cost.** Keep credentials on the local server. Settle reservations from provider-reported input and output usage, show used, reserved, and remaining budget, and keep uncertain charges pending until reconciled. Report actual usage and stop further requests if a provider response exceeds its reservation.
