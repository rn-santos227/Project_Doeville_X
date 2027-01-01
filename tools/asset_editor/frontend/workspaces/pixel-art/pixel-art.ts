import { mountSelectionModes } from "./components/paint-selection/selection-modes.js";
import { mountStamps } from "./components/paint-stamps/paint-stamps.js";
import { mountReference } from "./components/paint-reference/paint-reference.js";
import { mountTiles } from "./components/paint-tiles/paint-tiles.js";
import { gradientStroke } from "./components/paint-gradient/gradient-model.js";
import { mountGradient } from "./components/paint-gradient/paint-gradient.js";
import { mountTone } from "./components/paint-tone/paint-tone.js";
import { mountEffects } from "./components/paint-effects/paint-effects.js";
import { mountPalettes } from "./components/paint-palette/paint-palette.js";
import { swapColors } from "./components/paint-palette/palette-model.js";
import { brush, perfectPen, reflect, type Plot } from "./components/paint-brush/brush-model.js";
import { mountBrushModes } from "./components/paint-brush/paint-brush.js";
import { createRenderer } from "./paint-render.js";
import { navigate } from "../../composables/use-navigation.js";
import { readProjectArtwork } from "./components/paint-project/paint-project.js";
import { FrameEdits, type FrameAction } from "./components/paint-frame/multi-frame.js";
import { frameGrid } from "./components/paint-frame/strip-model.js";
import { mountFrameStrip } from "./components/paint-frame/frame-strip.js";
import { extractFrame, mergeFrame } from "./components/paint-frame/frame-model.js";
import { mountFrameControls, saveFrame, type FrameSource } from "./components/paint-frame/paint-frame.js";
import type { StudioProject } from "../../../shared/contracts.js";
import { createModal } from "../../components/ui-modal/ui-modal.component.js";
import { mountExport } from "./components/paint-export/paint-export.js";
import { mountRecovery } from "./components/paint-recovery/paint-recovery.js";
import { readPaintDraft, writePaintDraft, saveCopy, removeFrameCopy } from "../../services/paint-drafts.js";
import { boxBetween, checkSize, clearPixels, cloneArtwork, contains, cropArtwork, currentLayer, decodeArtwork, encodeArtwork, flipPixels, floodFill, line, movePixels, newArtwork, nudgeSelection, PaintHistory, resizeArtwork, selectionAfterDrag, shape, sprayPattern } from "./paint-model.js";
import type { Artwork, Box, Color } from "./paint-model.js";
import { arrowNudge } from "./paint-keyboard.js";

import { el, input, button } from "./paint-dom.js";
import { mountPaintTools, tools } from "./components/paint-tools/paint-tools.js";
import type { Tool } from "./components/paint-tools/paint-tools.js";
import { mountPaintLayers } from "./components/paint-layers/paint-layers.js";
import { mountTerrain } from "./components/paint-terrain/paint-terrain.js";
import { mountPaintSlicer } from "./components/paint-slicer/paint-slicer.js";
import { mountPaintProject } from "./components/paint-project/paint-project.js";
import { mountPaintSelection } from "./components/paint-selection/paint-selection.js";
import { combineSelection, invertSelection, selectionPath } from "./components/paint-selection/selection-geometry.js";

import { magicWand } from "./components/paint-selection/magic-wand.js";
import { appendLassoPoint, lassoPreview, lassoSelection } from "./components/paint-selection/lasso.js";
import type { Point } from "./components/paint-paths/path-model.js";
import { mountPaintPaths } from "./components/paint-paths/paint-paths.js";
import type { SelectionMode } from "./components/paint-selection/selection-geometry.js";
import { mountPaintViewport } from "./components/paint-viewport/paint-viewport.js";
import { mountPaintPan } from "./components/paint-viewport/paint-pan.js";
import { mountPaintTransform } from "./components/paint-transform/paint-transform.js";
import { artworkFromPNG, canvasPNG, download, downloadCanvasPNG } from "./components/paint-files/paint-files.js";
import { setButtonIcon } from "../../components/ui-icon/ui-icon.component.js";
const svgNS = "http://www.w3.org/2000/svg";

export function mountPaintWorkspace(options: { onAnimate(id: string, cell?: Box): void; onSaved(data: StudioProject, id: string): void }) {
  const root = document.getElementById("view-pixel-art")!;
  const canvas = el<HTMLCanvasElement>("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const draw = createRenderer();
  const overlay = document.getElementById("paint-overlay")!;
  const selectionRect = document.getElementById("paint-selection")!;
  const viewport = el("viewport");
  const zoomInput = el<HTMLSelectElement>("zoom");
  const settings = createModal({ id: "paint-settings", title: "Canvas Size", content: el<HTMLTemplateElement>("document-form") });

  const replace = createModal({ id: "paint-replace", title: "Replace Canvas?", content: el<HTMLTemplateElement>("replace-form") });
  const form = document.getElementById("paint-document-settings") as HTMLFormElement;
  let history = new PaintHistory();
  let art = newArtwork(), tool: Tool = "pen", zoom = 8;
  let selection: Box | undefined, slice: Box | undefined;
  let project: StudioProject | undefined, projectKey = "", epoch = 0, fileRequest = 0;
  let ready = false, dirty = false, timer: number | undefined, saveSequence = 0;
  let saveQueue = Promise.resolve();
  let deadline: number | undefined, frameId = "", frameDirty = false;
  const recovery = mountRecovery({ project: () => projectKey, artwork: () => art, attempt,
    flush: queueSave, restore: next => attempt(() => replaceArtwork(next)) });
  let resizeMode = false, pendingReplacement: Artwork | undefined;
  let sprayTimer: number | undefined;
  let transform: ReturnType<typeof mountPaintTransform> | undefined;
  let paths: ReturnType<typeof mountPaintPaths> | undefined;
  let gesture: { replay?: FrameAction; targets: Set<number>; pixel: Plot; stamp: Plot; id: number; tool: Tool; before: Artwork; start: [number, number]; last: [number, number]; clientStart: [number, number]; dragged: boolean; selection?: Box; selectionMode: SelectionMode; lasso?: Point[]; size: number; filled: boolean } | undefined;
  let session: (FrameSource & { restore: () => void; grid: Box[]; index: number; original: Artwork; edits: FrameEdits }) | undefined;

  function hasFrameEdits() {
    return !!session?.edits.dirty;
  }
  const strip = mountFrameStrip(() => attempt(() => {
    if (session || !project) return;
    const [width, height] = cellSize();
    const box = { x: slice?.x ?? 0, y: slice?.y ?? 0, width, height };
    const grid = frameGrid(art, box);
    if (grid.length < 2) throw new Error("Set cell dimensions for a complete grid of 2–512 frames.");
    const index = grid.findIndex(cell => cell.x === box.x && cell.y === box.y);
    if (index < 0) throw new Error("Select a cell in the current grid.");
    void queueSave();
    beginFrames(art, box, index + 1, project.revision, true);
  }), index => attempt(() => {
    if (!session || index === session.index || !session.grid[index]) return;
    const next = session.grid[index]!;

    session.index = index;
    session.box = next;
    session.number = index + 1;

    const selected = art.active;
    art = session.edits.get(index);
    art.active = selected;

    selection = slice = undefined;
    strip.show(session.sheet, index);
    renderAll();
  }));
  const frameControls = mountFrameControls(() => attempt(() => void applyFrame()), () => {
    if (!session || gesture || !ready) return;
    if (hasFrameEdits() && !confirm("Discard all pending frame edits?")) return;
    const local = session.local;
    finishFrame();
    if (!local) navigate("animation");
  });

  function finishFrame(keep = false) {
    if (!session) return;
    paths?.cancel();
    transform?.cancel();
    if (keep) void queueSave();
    else {
      const key = projectKey, id = frameId;
      saveQueue = saveQueue.then(() => removeFrameCopy(key, id)).catch(() => {
        if (key === projectKey) error(new Error("Could not clear the frame recovery copy."));
      });
    }
    frameDirty = false;
    frameId = "";
    clearTimers();
    strip.close();
    session.restore();
    session = undefined;
    input("layer-name").disabled = input("opacity").disabled = false;
    if (project) projectPanel.setProject(project);
    renderAll();
    error();
  }

  async function openFrame(id: string, box: Box, number: number) {
    if (session) {
      navigate("pixel-art");
      error(new Error("Apply or cancel the current frame before opening another."));
      return;
    }
    if (!ready || !project || gesture || transform?.pending || paths?.pending) {
      throw new Error("Finish the current Pixel Art edit before opening a frame.");
    }
    const revision = project.revision;
    const sheet = await readProjectArtwork(project, id);

    await queueSave();
    if (dirty || project?.revision !== revision || !root.hidden || session) {
      throw new Error("Could not switch safely. Check the Pixel Art draft and retry.");
    }
    beginFrames(sheet, box, number, revision, false);
  }

  function beginFrames(sheet: Artwork, box: Box, number: number, revision: number, local: boolean) {
    const frame = extractFrame(sheet, box);
    const grid = frameGrid(sheet, box);
    const index = grid.findIndex(cell => cell.x === box.x && cell.y === box.y);
    const previous = { art, history, zoom, selection, slice, tool, draft: el("draft").textContent };
    frameId = crypto.randomUUID();
    const working = cloneArtwork(sheet);
    const edits = new FrameEdits(working, index < 0 ? [box] : grid);
    session = { sheet: working, box, number: index < 0 ? number : index + 1, revision, grid, index: Math.max(0, index), local, original: sheet, edits, restore() {
      ({ art, history, zoom, selection, slice, tool } = previous);
      el("draft").textContent = previous.draft;
    } };
    ++fileRequest;
    history = new PaintHistory();
    selection = slice = undefined;
    art = frame;
    tool = "pen";
    strip.start(working, grid, index);
    el("draft").textContent = "Frame edits autosave locally";
    error();
    renderAll();
    if (!local) navigate("pixel-art");
    requestAnimationFrame(() => { if (session && !root.hidden) fit(); });
  }

  async function applyFrame() {
    const current = session;
    if (!current || !project || !ready) return;
    if (current.local) {
      const result = mergeFrame(current.sheet, art, current.box);
      const changed = hasFrameEdits();
      const key = projectKey, id = frameId;
      finishFrame(changed);
      if (changed) {
        const before = art;
        art = result;
        commit(before);
        void queueSave().then(() => {
          if (!dirty && projectKey === key) return removeFrameCopy(key, id);
        }).catch(() => error(new Error("Could not clear the frame recovery copy.")));
      }
      return;
    }
    ready = false;
    root.inert = true;
    try {
      const data = await saveFrame(current, art, draw);
      if (session !== current) return;
      finishFrame();
      options.onSaved(data, current.sheet.origin!.id);
      navigate("animation");
    } catch (cause) { error(cause); }
    finally { ready = true; root.inert = false; }
  }

  function error(value?: unknown) {
    el("error").hidden = value === undefined;
    el("error").textContent = value instanceof Error ? value.message : String(value ?? "");
  }
  function attempt(action: () => void, allowTransform = false) {
    if (!ready || gesture) return;
    if (transform?.pending && !allowTransform) { error(new Error("Apply or cancel the transform first.")); return; }
    if (paths?.pending && !allowTransform) { error(new Error("Finish or cancel the shape first.")); return; }
    try { error(); action(); } catch (cause) { error(cause); }
  }
  function clearTimers() {
    window.clearTimeout(timer);
    window.clearTimeout(deadline);
    timer = deadline = undefined;
  }
  function queueSave() {
    clearTimers();
    const key = projectKey, token = epoch;
    if (session && frameDirty) {
      frameDirty = false;
      const id = frameId, source = hasFrameEdits() ? encodeArtwork(session.sheet) : undefined;
      saveQueue = saveQueue.then(() => source ? saveCopy(key, source, "Frame sheet", id) : removeFrameCopy(key, id))
        .then(() => {
          if (frameId === id && !frameDirty) el("draft").textContent = source ? "Frame sheet saved locally" : "No pending frame edits";
        }).catch(() => {
          if (frameId === id) {
            frameDirty = true;
            el("draft").textContent = "Frame recovery unavailable · Apply to keep changes";
          }
        });
    }
    if (!dirty || !key) return saveQueue;
    const sequence = ++saveSequence, source = encodeArtwork(session?.original ?? gesture?.before ?? art);
    saveQueue = saveQueue.then(() => writePaintDraft(key, source)).then(() => {
      if (token === epoch && sequence === saveSequence) {
        dirty = false;
        if (!session) el("draft").textContent = "Autosaved locally · " + new Date().toLocaleTimeString();
      }
    }).catch(() => {
      if (token === epoch && sequence === saveSequence) {
        dirty = true;
        el("draft").textContent = "Draft not saved · Use Save Artwork";
      }
    });
    return saveQueue;
  }
  function scheduleSave() {
    if (session) frameDirty = true;
    else { dirty = true; ++saveSequence; }
    el("draft").textContent = "Autosaving…";
    window.clearTimeout(timer);
    timer = window.setTimeout(queueSave, 500);
    deadline ??= window.setTimeout(queueSave, 3000);
  }
  function commit(before: Artwork, replay?: FrameAction, targets = strip.targets()) {
    if (session) {
      try {
        session.edits.commit(session.index, before, art, targets, replay);
        if (targets.size > 1) strip.refresh(session.sheet);
      } catch (cause) {
        art = before;
        renderAll();
        error(cause);
        return;
      }
    } else history.push(before);
    scheduleSave();
    renderAll();
  }
  function edit(action: () => void, replay?: FrameAction) {
    attempt(() => { const before = cloneArtwork(art); action(); commit(before, replay); });
  }
  function fullBox(): Box { return { x: 0, y: 0, width: art.width, height: art.height }; }
  function editable() {
    if (currentLayer(art).group?.locked) throw new Error("Unlock the layer group before painting.");
    if (currentLayer(art).locked) throw new Error("Unlock the active layer before painting.");
    if (currentLayer(art).group?.hidden) throw new Error("Show the layer group before painting.");
    if (!currentLayer(art).visible) throw new Error("Show the active layer before painting.");
  }
  function chooseTool(id: Tool) {
    paths?.cancel();
    if ((id === "select" || id === "lasso" || id === "polygon-lasso") && tool === id) { selection = slice = undefined; tool = "pen"; selectionPanel.clearMessage(); }
    else tool = id;
    renderOverlay(); renderControls();
  }
  const modes = mountSelectionModes();
  const brushModes = mountBrushModes(renderOverlay, () => !!gesture || !!paths?.pending);
  const stamps = mountStamps(attempt, () => { selection = slice = undefined; selectionPanel.clearMessage(); chooseTool("stamp"); });
  const reference = mountReference();
  const tiles = mountTiles(canvas, () => !!gesture || !!paths?.pending);
  const brushOptions = () => ({ ...brushModes.mirrors(), wrap: tiles.wrapping() });
  const tone = mountTone();
  const gradient = mountGradient();
  const paintTools = mountPaintTools(id => attempt(() => chooseTool(id), Boolean(paths?.pending) || id === "hand"), () => { tone.preview(); gradient.sync(); });
  const chosenColor = paintTools.color, setColor = paintTools.setColor;
  mountEffects({ artwork: () => art, selection: () => selection, attempt,
    apply(next, replay) { const before = art; art = next; commit(before, replay); } });
  const loadPalettes = mountPalettes({ canvas, setColor, attempt, swap(source, target) {
    const before = cloneArtwork(art);
    swapColors(art, source, target, selection);
    commit(before);
  } });
  const layersPanel = mountPaintLayers({ refresh: renderAll, artwork: () => art, edit, select: id => attempt(() => { art.active = id; scheduleSave(); renderAll(); }) });
  setButtonIcon(button("animate"), "clapperboard", "Animate Saved Texture").onclick = () => {
    if (art.origin) options.onAnimate(art.origin.id, slice);
  };
  const slicerPanel = mountPaintSlicer({ slice: () => slice, clear: () => { slice = undefined; }, changed: () => { renderOverlay(); renderControls(); }, attempt, export: exportPNG, extract: box => edit(() => { art = cropArtwork(art, box); delete art.origin; selection = slice = undefined; }) });
  const exportPresets = mountExport({ attempt, source: () => {
    const [width, height] = slicerPanel.cellSize();
    const box = session?.box ?? { x: slice?.x ?? 0, y: slice?.y ?? 0, width, height };
    return { art: session?.sheet ?? art, box, project: projectKey, frame: !!session };
  } });
  const terrain = mountTerrain({ canvas, cellSize: slicerPanel.cellSize, slice: () => slice, attempt,
    apply: next => attempt(() => { if (!session) replaceArtwork(next); }) });
  const projectPanel = mountPaintProject({ artwork: () => art, project: () => project, ready: () => ready && !gesture && !transform?.pending && !paths?.pending, png: () => canvasPNG(canvas), replace: offerReplacement, saved: options.onSaved,
    originChanged: origin => { art.origin = origin; history.refreshOrigin(origin); scheduleSave(); renderAll(); }, error });
  const selectionPanel = mountPaintSelection({ artwork: () => art, selection: () => selection, attempt, edit,
    resized: box => { selection = box; slice = undefined; if (tool === "slice") tool = "select"; renderOverlay(); renderControls(); },
    pasted: box => { selection = box; slice = undefined; tool = "move"; } });
  const canvasPan = mountPaintPan({ viewport, stage: el("stage"), active: () => !root.hidden && !document.querySelector("dialog[open]"),
    enabled: () => ready && !gesture && !transform?.dragging, handSelected: () => tool === "hand" });
  const canvasViewport = mountPaintViewport({ canvas, viewport, stage: el("stage"), select: zoomInput, size: () => art, zoom: () => zoom,
    change: value => { zoom = value; zoomInput.value = String(value); renderOverlay(); renderControls(); }, canZoom: () => ready && !gesture && !canvasPan.isPanning() && !transform?.dragging });
  transform = mountPaintTransform({ artwork: () => art, selection: () => selection, zoom: () => zoom, active: () => !root.hidden && !document.querySelector("dialog[open]"),

    enabled: () => ready && !gesture && !paths?.pending && !canvasPan.isPanning(), showHandles: () => ["select", "wand", "move", "lasso", "polygon-lasso"].includes(tool), panning: canvasPan.wantsPan,
    preview: next => renderCanvas(next), changed: () => { renderOverlay(); renderControls(); }, error,
    apply: (before, next, box, replay) => { art = next; selection = box; slice = undefined; commit(before, replay); } });
  paths = mountPaintPaths({ mirrors: brushOptions, artwork: () => art, selection: () => selection, color: chosenColor,
    size: () => Math.max(1, Math.min(32, Math.floor(Number(input("size").value) || 1))), filled: () => el<HTMLSelectElement>("filled").value === "filled",
    preview: next => renderCanvas(next), changed: () => { renderOverlay(); renderControls(); }, error,
    selected: next => { selection = next; slice = undefined; selectionPanel.clearMessage(); renderOverlay(); renderControls(); },
    apply: (before, next) => { art = next; commit(before); } });
  for (const [id, icon, label] of [["new", "file-plus-2", "New Canvas"], ["resize", "scaling", "Resize Canvas"], ["open", "folder-open", "Open PNG Or Artwork"], ["save", "download", "Download Layered Artwork"], ["export", "image", "Export PNG"]]) setButtonIcon(button(id!), icon!, label!);

  function renderCanvas(source = art) { draw(source, canvas); tiles.render(); strip.update(canvas); }
  const cellSize = slicerPanel.cellSize;
  function renderOverlay() {
    reference.resize(art.width, art.height);
    brushModes.guides(tool, art.width, art.height);
    overlay.setAttribute("viewBox", `0 0 ${art.width} ${art.height}`);
    canvas.style.width = `${art.width * zoom}px`;
    canvas.style.height = `${art.height * zoom}px`;
    document.getElementById("paint-grid-path")!.setAttribute("stroke-width", String(1 / zoom));
    document.getElementById("paint-grid-lines")!.toggleAttribute("hidden", button("grid").getAttribute("aria-pressed") !== "true" || zoom < 4);
    const box = tool === "slice" ? slice : selection;
    const lasso = document.getElementById("paint-lasso-preview")!;
    const outline = gesture?.lasso ?? paths?.outline;
    lasso.toggleAttribute("hidden", !outline);
    if (outline) { lasso.setAttribute("d", lassoPreview(outline)); lasso.setAttribute("stroke-width", String(1.5 / zoom)); lasso.setAttribute("stroke-dasharray", `${4 / zoom} ${3 / zoom}`); }
    selectionRect.toggleAttribute("hidden", !box);
    if (box) {
      selectionRect.setAttribute("d", selectionPath(box));
      selectionRect.setAttribute("stroke-width", String(1.5 / zoom));
      selectionRect.setAttribute("stroke-dasharray", `${4 / zoom} ${3 / zoom}`);
    }
    const group = document.getElementById("paint-slice-lines")!;
    group.replaceChildren();
    if (tool === "slice") {
      const [width, height] = cellSize();
      const path = document.createElementNS(svgNS, "path");
      let d = "";
      // Keep the overlay light even for 1-pixel cells on a large sheet.
      if (width! * zoom >= 4) for (let x = width!; x < art.width; x += width!) d += `M${x} 0V${art.height}`;
      if (height! * zoom >= 4) for (let y = height!; y < art.height; y += height!) d += `M0 ${y}H${art.width}`;
      path.setAttribute("d", d); path.setAttribute("stroke-width", String(1 / zoom)); group.append(path);
    }
    transform?.render();
  }
  function renderControls() {
    button("undo").disabled = session ? !session.edits.canStep(session.index, false) : !history.canUndo;
    button("redo").disabled = session ? !session.edits.canStep(session.index, true) : !history.canRedo;
    button("crop").disabled = !selection;
    button("deselect").disabled = !selection && !slice;
    button("invert-selection").disabled = Boolean(transform?.pending || paths?.pending);
    const levels = zoomLevels();
    button("zoom-out").disabled = zoom <= levels[0]!;
    button("zoom-in").disabled = zoom >= levels.at(-1)!;
    paintTools.render(tool); slicerPanel.render(); selectionPanel.render(); canvasPan.sync();
    const pending = Boolean(transform?.pending || paths?.pending);
    strip.busy(pending || !!gesture);
    modes.render(tool, pending);
    brushModes.render(tool, pending);
    tone.render(tool);
    gradient.render(tool === "gradient");
    stamps.render(tool === "stamp", art, selection, pending);
    for (const node of el("tools").querySelectorAll<HTMLButtonElement>("button")) node.disabled = Boolean(transform?.pending) && node.dataset.paintTool !== "hand";
    const saved = art.origin;
    button("animate").disabled = pending || !saved || saved.project !== project?.project.root ||
      !project?.project.assets.some(a => a.id === saved.id && a.available && a.type === "texture");
    for (const id of ["new", "resize", "open", "save", "export", "publish"]) button(id).disabled = pending;
    for (const id of ["clear", "flip-x", "flip-y"]) button(id).disabled = pending;
    for (const id of ["name", "size", "filled", "tolerance", "selection-amount"]) input(id).disabled = pending;
    document.querySelector<HTMLElement>(".paint-inspector")!.inert = pending;
    if (pending) for (const id of ["undo", "redo", "deselect", "cut", "copy", "paste", "duplicate-selection", "clear", "crop", "flip-x", "flip-y", "selection-grow", "selection-shrink", "selection-border", "selection-smooth"]) button(id).disabled = true;
    el("info").textContent = `${art.width} × ${art.height} · ${tools.find(entry => entry[0] === tool)![1]}`;
    paths?.render(tool);
    button("recovery").disabled = !!session || pending;
    exportPresets.disabled = pending;
    terrain.disabled = !!session || pending;
    frameControls(session, pending);
  }
  function renderAll() {
    input("name").value = art.name;
    // At most 8192 CSS pixels on either side; the backing bitmap stays at native resolution.
    if (Math.max(art.width, art.height) * zoom > 8192) {
      zoom = [...zoomInput.options].map(option => Number(option.value)).filter(value => value * Math.max(art.width, art.height) <= 8192).at(-1)!;
    }
    zoomInput.value = String(zoom);
    renderCanvas(); renderOverlay(); layersPanel.render(); projectPanel.render(); renderControls();
  }
  function replaceArtwork(next: Artwork) {
    paths?.cancel();
    transform?.cancel();
    const before = cloneArtwork(art);
    art = next; selection = slice = undefined;
    commit(before); fit();
  }
  function offerReplacement(next: Artwork) {
    pendingReplacement = next;
    replace.open(document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
  }
  function fit() {
    canvasViewport.fit();
  }
  function zoomLevels() { return canvasViewport.levels(); }
  function setZoom() {
    const requested = Number(zoomInput.value), values = zoomLevels();
    canvasViewport.change(values.includes(requested) ? requested : values.at(-1)!);
  }
  for (const [id, direction, icon] of [["zoom-out", -1, "zoom-out"], ["zoom-in", 1, "zoom-in"]] as const) {
    setButtonIcon(button(id), icon, direction === 1 ? "Zoom In (+)" : "Zoom Out (-)").addEventListener("click", () => attempt(() => {
      canvasViewport.step(direction);
    }, true));
  }
  function point(event: PointerEvent): [number, number] {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * art.width);
    const y = Math.floor((event.clientY - rect.top) / rect.height * art.height);
    // Interpolate in continuous space, then wrap each plotted pixel at the seam.
    if (gesture && tiles.wrapping() && !["select", "wand", "move", "lasso", "slice"].includes(gesture.tool)) {
      return [Math.max(-art.width, Math.min(2 * art.width - 1, x)), Math.max(-art.height, Math.min(2 * art.height - 1, y))];
    }
    return [Math.max(0, Math.min(art.width - 1, x)), Math.max(0, Math.min(art.height - 1, y))];
  }
  function stroke(x: number, y: number) {
    if (!gesture) return;
    const g = gesture, pixels = currentLayer(art).pixels;
    const { pixel, stamp: plot } = g;
    if (g.tool === "gradient") plot(x, y);
    else if (g.tool === "stamp" || g.tool === "pen" || g.tool === "eraser" || g.tool === "dither" || g.tool === "shade") line(...g.last, x, y, plot);
    else if (g.tool === "spray") {
      let step = 0;
      const gap = Math.max(1, Math.floor(g.size / 3));
      line(...g.last, x, y, (px, py) => { if (step++ % gap === 0) sprayPattern(px, py, g.size, pixel); });
    }
    else if (g.tool === "line" || g.tool === "rectangle" || g.tool === "ellipse") {
      pixels.set(currentLayer(g.before).pixels);
      if (g.tool === "line") line(...g.start, x, y, plot);
      else shape(g.tool, boxBetween(...g.start, x, y), g.filled, g.filled ? pixel : plot);
    } else if (g.tool === "select" && g.dragged) selection = combineSelection(g.selection, modes.shape(boxBetween(...g.start, x, y)), g.selectionMode);
    else if (g.tool === "lasso" && g.dragged) appendLassoPoint(g.lasso!, [x, y]);
    else if (g.tool === "move" && g.selection) {
      const dx = Math.max(-g.selection.x, Math.min(art.width - g.selection.x - g.selection.width, x - g.start[0]));
      const dy = Math.max(-g.selection.y, Math.min(art.height - g.selection.y - g.selection.height, y - g.start[1]));
      movePixels(art, currentLayer(g.before).pixels, g.selection, dx, dy);
      selection = { ...g.selection, x: g.selection.x + dx, y: g.selection.y + dy };
    }
    g.last[0] = x; g.last[1] = y; renderCanvas(); renderOverlay();
  }
  function endGesture(cancel = false) {
    const g = gesture;
    if (!g) return;
    window.clearInterval(sprayTimer); sprayTimer = undefined;
    gesture = undefined;
    if (canvas.hasPointerCapture(g.id)) canvas.releasePointerCapture(g.id);
    if (cancel) { art = g.before; selection = g.selection; renderAll(); return; }
    if (g.tool === "select" || g.tool === "lasso") {
      const area = g.tool === "lasso" ? g.dragged ? lassoSelection(g.lasso!, art.width, art.height) : undefined : selectionAfterDrag(g.start, g.last, g.dragged);
      selection = area ? combineSelection(g.selection, g.tool === "select" ? modes.shape(area) : area, g.selectionMode) : g.selectionMode === "replace" ? undefined : g.selection;
      selectionPanel.clearMessage(); renderOverlay(); renderControls(); return;
    }
    if (g.replay || art.layers.some((layer, i) => layer.pixels.some((value, offset) => value !== g.before.layers[i]!.pixels[offset]))) commit(g.before, g.replay, g.targets);
    else renderControls();
  }
  el("surface").addEventListener("pointerdown", event => {
    if (!ready || gesture || event.button !== 0 || canvasPan.wantsPan() || transform?.pending) return;
    event.preventDefault(); canvas.focus({ preventScroll: true }); error();
    const [x, y] = point(event);
    try {
      if (tool === "eyedropper" || (event.altKey && !["select", "lasso", "polygon-lasso", "wand"].includes(tool))) {
        const rgba = ctx.getImageData(x, y, 1, 1).data;
        setColor(`#${Array.from(rgba.subarray(0, 3)).map(value => value.toString(16).padStart(2, "0")).join("")}`, rgba[3]);
        return;
      }
      if (tool === "slice") {
        const [width, height] = cellSize();
        const startX = Math.floor(x / width!) * width!, startY = Math.floor(y / height!) * height!;
        slice = { x: startX, y: startY, width: Math.min(width!, art.width - startX), height: Math.min(height!, art.height - startY) };
        renderOverlay(); renderControls(); return;
      }
      if (tool === "wand") {
        const tolerance = Math.max(0, Math.min(255, Math.floor(Number(input("tolerance").value) || 0)));
        input("tolerance").value = String(tolerance);
        const area = magicWand(art, x, y, tolerance, modes.contiguous());
        if (area) selection = combineSelection(selection, area, modes.mode(event));
        slice = undefined; selectionPanel.clearMessage(); renderOverlay(); renderControls(); return;
      }
      if (!["select", "lasso", "polygon-lasso"].includes(tool)) editable();
      if (tool === "curve" || tool === "polygon" || tool === "polygon-lasso") { paths!.click(tool, x, y, modes.mode(event)); return; }
      if ((tool === "move" || tool === "eraser") && currentLayer(art).alphaLocked) throw new Error("Unlock alpha to move or erase pixels.");
      if (tool === "move" && (!selection || !contains(selection, x, y))) throw new Error("Select an area first, then drag inside it with Move.");
      const mirrors = brushOptions();
      const color: Color = tool === "eraser" ? [0, 0, 0, 0] : chosenColor();
      if (tool === "bucket") {
        const fill = (target: Artwork) => reflect(target, mirrors, (px, py) => floodFill(target, px, py, color, selection, mirrors.wrap))(x, y);
        edit(() => fill(art), fill);
        return;
      }
      const size = Math.max(1, Math.min(32, Math.floor(Number(input("size").value) || 1)));
      const before = cloneArtwork(art);
      const makeMarks = (target: Artwork, source: Artwork) => {
        const marks = brush(target, mirrors, color, size, selection);
        if (tool === "gradient") marks.stamp = gradientStroke(target, source, selection, mirrors, x, y, gradient.options(color));
        if (tool === "stamp") marks.stamp = stamps.stroke(target, mirrors, selection, color);
        if (tool === "pen" && size === 1 && brushModes.perfect()) marks.stamp = perfectPen(target, mirrors, color, selection);
        if (tool === "dither" || tool === "shade") marks.stamp = tone.stamp(tool, target, source, mirrors, size, selection, color, event.shiftKey);
        return marks;
      };
      const marks = makeMarks(art, before);
      const targets = strip.targets();
      let replay: FrameAction | undefined;
      if (targets.size > 1) {
        if (tool === "gradient" || tool === "line" || tool === "rectangle" || tool === "ellipse") {
          const filled = el<HTMLSelectElement>("filled").value === "filled";
          replay = target => {
            const copy = makeMarks(target, cloneArtwork(target));
            if (tool === "gradient") copy.stamp(...last);
            else if (tool === "line") line(x, y, ...last, copy.stamp);
            else if (tool === "rectangle" || tool === "ellipse") shape(tool, boxBetween(x, y, ...last), filled, filled ? copy.pixel : copy.stamp);
          };
        } else if (tool === "move" && selection) {
          const box = selection;
          replay = target => movePixels(target, currentLayer(target).pixels.slice(), box, selection!.x - box.x, selection!.y - box.y);
        } else if (tool !== "lasso" && tool !== "select") {
          const points: number[] = [];
          const key = tool === "spray" ? "pixel" : "stamp";
          const plot = marks[key];
          marks[key] = (px, py) => { points.push(px, py); plot(px, py); };
          replay = target => {
            const draw = makeMarks(target, cloneArtwork(target))[key];
            for (let i = 0; i < points.length; i += 2) draw(points[i]!, points[i + 1]!);
          };
        }
      }
      const last: [number, number] = [x, y];
      gesture = { ...marks, replay, targets, size, id: event.pointerId, tool, before, start: [x, y], last, clientStart: [event.clientX, event.clientY], dragged: false, selection: selection && { ...selection }, selectionMode: modes.mode(event), lasso: tool === "lasso" ? [[x, y]] : undefined, filled: el<HTMLSelectElement>("filled").value === "filled" };
      canvas.setPointerCapture(event.pointerId); stroke(x, y);
      if (tool === "spray") sprayTimer = window.setInterval(() => { if (gesture?.tool === "spray") stroke(...gesture.last); }, 50);
    } catch (cause) { error(cause); endGesture(true); }
  });
  canvas.addEventListener("pointermove", event => {
    const [x, y] = point(event); el("position").textContent = `${x}, ${y}`;
    if (paths?.pending && !canvasPan.wantsPan() && !canvasPan.isPanning()) paths.hover(x, y);
    if (gesture?.id === event.pointerId) {
      gesture.dragged ||= Math.hypot(event.clientX - gesture.clientStart[0], event.clientY - gesture.clientStart[1]) >= 4;
      stroke(x, y);
    }
  });
  canvas.addEventListener("pointerup", event => { if (gesture?.id === event.pointerId) {
    gesture.dragged ||= Math.hypot(event.clientX - gesture.clientStart[0], event.clientY - gesture.clientStart[1]) >= 4;
    stroke(...point(event)); endGesture();
  } });
  canvas.addEventListener("pointercancel", event => { if (gesture?.id === event.pointerId) endGesture(true); });
  canvas.addEventListener("lostpointercapture", () => endGesture(true));
  canvas.addEventListener("pointerleave", () => { el("position").textContent = ""; });
  canvas.addEventListener("contextmenu", event => event.preventDefault());
  el("surface").addEventListener("dblclick", event => { if ((tool === "polygon" || tool === "polygon-lasso") && paths?.pending && !canvasPan.wantsPan()) { event.preventDefault(); paths.finish(); } });

  function undo(redo = false) {
    attempt(() => {
      if (session) {
        const restored = session.edits.step(session.index, redo);
        if (!restored) return;
        art = restored;
        strip.refresh(session.sheet);
      } else {
        if (redo ? !history.canRedo : !history.canUndo) return;
        art = redo ? history.redo(art) : history.undo(art);
      }
      selection = slice = undefined; scheduleSave(); renderAll();
    });
  }
  function filename() { return art.name.replace(/[^a-zA-Z0-9_.-]+/g, "-").slice(0, 80) || "artwork"; }
  function exportPNG(box?: Box) { downloadCanvasPNG(canvas, box ?? fullBox(), `${filename()}${box ? `-${box.x}-${box.y}` : ""}.png`, error); }
  button("undo").addEventListener("click", () => undo());
  button("redo").addEventListener("click", () => undo(true));
  button("fit").addEventListener("click", () => attempt(fit, true));
  zoomInput.addEventListener("change", () => attempt(setZoom, true));
  setButtonIcon(button("grid"), "grid-2x2", "Pixel Grid").addEventListener("click", () => {
    button("grid").setAttribute("aria-pressed", String(button("grid").getAttribute("aria-pressed") !== "true"));
    renderOverlay();
  });
  input("name").addEventListener("change", () => edit(() => { art.name = input("name").value.trim() || "Untitled"; }));
  button("save").addEventListener("click", () => attempt(() => {
    download(new Blob([encodeArtwork(art)], { type: "application/json" }), `${filename()}.dxpaint`);
    void queueSave();
  }));
  button("export").addEventListener("click", () => attempt(() => exportPNG()));
  function deselect() { selection = slice = undefined; selectionPanel.clearMessage(); renderOverlay(); renderControls(); }
  setButtonIcon(button("deselect"), "x", "Deselect (Ctrl/Cmd D)").addEventListener("click", () => attempt(deselect));
  setButtonIcon(button("invert-selection"), "square-dashed", "Invert Selection (Ctrl/Cmd Shift I)").addEventListener("click", () => attempt(() => {
    selection = invertSelection(selection, art.width, art.height); slice = undefined; tool = "select";
    selectionPanel.clearMessage(); renderOverlay(); renderControls();
  }));
  button("clear").addEventListener("click", () => edit(() => {
    editable(); clearPixels(art, selection ?? fullBox());
  }, target => clearPixels(target, selection ?? fullBox())));
  button("crop").addEventListener("click", () => edit(() => { if (selection) { art = cropArtwork(art, selection); selection = slice = undefined; } }));
  for (const [id, horizontal] of [["flip-x", true], ["flip-y", false]] as const) button(id).addEventListener("click", () => {
    const box = selection ?? fullBox();
    edit(() => { editable(); const flipped = flipPixels(art, box, horizontal); if (selection) selection = flipped; },
      target => { flipPixels(target, box, horizontal); });
  });
  for (const id of ["new", "resize"]) button(id).addEventListener("click", () => attempt(() => {
    resizeMode = id === "resize";
    (form.elements.namedItem("width") as HTMLInputElement).value = String(resizeMode ? art.width : 64);
    (form.elements.namedItem("height") as HTMLInputElement).value = String(resizeMode ? art.height : 64);
    el("document-help").textContent = resizeMode ? "Resize all layers without scaling pixels. Artwork stays anchored at the top left. Cropped pixels can be recovered with Undo." : "Create a transparent canvas. Save Artwork first to keep a separate copy of your current work. You can undo this change.";
    form.querySelector<HTMLElement>("[data-settings-error]")!.hidden = true;
    settings.open(button(id));
  }));
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!ready || gesture) return;
    try {
      const width = Number((form.elements.namedItem("width") as HTMLInputElement).value), height = Number((form.elements.namedItem("height") as HTMLInputElement).value);
      const next = resizeMode ? resizeArtwork(art, width, height) : newArtwork(width, height);
      replaceArtwork(next); settings.close(); error();
    } catch (cause) { const message = form.querySelector<HTMLElement>("[data-settings-error]")!; message.hidden = false; message.textContent = (cause as Error).message; }
  });
  button("replace-confirm").addEventListener("click", () => attempt(() => { if (pendingReplacement) replaceArtwork(pendingReplacement); replace.close(); }));
  replace.element.addEventListener("close", () => { pendingReplacement = undefined; });
  button("open").addEventListener("click", () => attempt(() => { input("file").value = ""; input("file").click(); }));
  input("file").addEventListener("change", () => {
    const file = input("file").files?.[0]; if (!file || !ready) return;
    const token = epoch, request = ++fileRequest;
    void (async () => {
      try {
        if (file.size > 32 * 1024 * 1024) throw new Error("Choose a file smaller than 32 MiB.");
        const next = file.name.toLowerCase().endsWith(".png") ? await artworkFromPNG(file, file.name.replace(/\.png$/i, "")) : decodeArtwork(await file.text());
        if (token === epoch && request === fileRequest) offerReplacement(next);
      } catch (cause) { if (token === epoch && request === fileRequest) error(cause); }
    })();
  });
  document.addEventListener("keydown", event => {
    if (root.hidden || !ready || event.defaultPrevented || document.querySelector("dialog[open]")) return;
    if (gesture?.tool === "lasso" && event.key === "Escape") { event.preventDefault(); endGesture(true); return; }
    if (paths?.pending && (event.key === "Escape" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z"))) { event.preventDefault(); paths.cancel(); return; }
    if (paths?.pending && !(event.target instanceof Element && event.target.closest("input, select, textarea, [contenteditable]"))) {
      if (event.key === "Enter") { event.preventDefault(); paths.finish(); return; }
      if (event.key === "Backspace" || event.key === "Delete") { event.preventDefault(); paths.back(); return; }
    }
    if (event.key === "Escape" && (gesture || selection || slice)) {
      event.preventDefault();
      if (gesture) endGesture(true);
      selection = slice = undefined; selectionPanel.clearMessage(); renderOverlay(); renderControls(); return;
    }
    if (event.target instanceof Element && event.target.closest("input, select, textarea, [contenteditable]")) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "d") {
      event.preventDefault(); endGesture(true); transform?.cancel(); paths?.cancel(); deselect(); return;
    }
    if (gesture) { if (event.key === "Escape") { event.preventDefault(); endGesture(true); } return; }
    const key = event.key.toLowerCase();
    if (transform?.pending || paths?.pending) {
      if (paths?.pending && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const next = tools.find(entry => entry[2].toLowerCase() === key);
        if (next) { event.preventDefault(); chooseTool(next[0]); return; }
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && key === "h") { event.preventDefault(); chooseTool("hand"); }
      else if (!event.ctrlKey && !event.metaKey && ["+", "=", "-"].includes(event.key)) { event.preventDefault(); button(event.key === "-" ? "zoom-out" : "zoom-in").click(); }
      else if ((event.ctrlKey || event.metaKey) && (["s", "a", "c", "v", "x", "j", "y"].includes(key) || (event.shiftKey && key === "i"))) event.preventDefault();
      return;
    }
    const offset = arrowNudge(event);
    if (offset && selection && tool !== "slice" && !canvasPan.wantsPan() && !canvasPan.isPanning()) {
      event.preventDefault();
      attempt(() => {
        const before = cloneArtwork(art), moved = nudgeSelection(art, selection!, offset.dx, offset.dy);
        if (moved === selection) return;
        selection = moved; slice = undefined; selectionPanel.clearMessage(); commit(before);
      });
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      if (key === "z" || key === "y") { event.preventDefault(); undo(key === "y" || event.shiftKey); }
      else if (key === "s") { event.preventDefault(); button(session ? "frame-apply" : "publish").click(); }
      else if (key === "i" && event.shiftKey && !event.altKey) { event.preventDefault(); button("invert-selection").click(); }
      else if (key === "c" && selection) { event.preventDefault(); button("copy").click(); }
      else if (key === "x" && selection) { event.preventDefault(); button("cut").click(); }
      else if (key === "j" && selection) { event.preventDefault(); button("duplicate-selection").click(); }
      else if (key === "v" && !button("paste").disabled) { event.preventDefault(); button("paste").click(); }
      else if (key === "a") { event.preventDefault(); selection = fullBox(); tool = "select"; renderOverlay(); renderControls(); }
      return;
    }
    if (event.altKey) return;
    if (event.key === "+" || event.key === "=" || event.key === "-") { event.preventDefault(); button(event.key === "-" ? "zoom-out" : "zoom-in").click(); return; }
    const found = tools.find(entry => entry[2].toLowerCase() === key);
    if (found) { event.preventDefault(); chooseTool(found[0]); }
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); button("clear").click(); }
    if (event.key === "Escape") { event.preventDefault(); button("deselect").click(); }
  });
  window.addEventListener("beforeunload", event => { if (dirty || hasFrameEdits() || gesture || transform?.pending || paths?.pending) { event.preventDefault(); void queueSave(); } });
  window.addEventListener("pagehide", () => { void queueSave(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { endGesture(true); paths?.cancel(); void queueSave(); } });
  window.addEventListener("blur", () => endGesture(true));
  window.addEventListener("hashchange", () => { if (root.hidden) { endGesture(true); paths?.cancel(); void queueSave(); } });
  renderAll();

  return {
    openFrame,
    openAsset(id: string) {
      if (session) return error(new Error("Apply or cancel the current frame first."));
      return projectPanel.openAsset(id);
    },
    async setProject(next: StudioProject) {
      if (projectKey !== next.project.root) paths?.cancel();
      if (projectKey !== next.project.root) transform?.cancel();
      if (session && projectKey !== next.project.root) finishFrame(true);
      project = next;
      projectPanel.setProject(next);
      reference.setProject(next, projectKey !== next.project.root);
      void loadPalettes(next);
      if (projectKey === next.project.root) { if (session) renderControls(); return; }
      canvasPan.reset();
      endGesture(true);
      void queueSave();
      const previousSaves = saveQueue;
      projectKey = next.project.root;
      stamps.load(projectKey);
      const token = ++epoch;
      ready = false; dirty = false; timer = undefined; root.inert = true;
      settings.close(); replace.close(); projectPanel.close(); recovery.close();
      el("draft").textContent = "Opening draft…"; error();
      try {
        await previousSaves;
        const draft = await readPaintDraft(projectKey);
        if (token !== epoch) return;
        art = draft ? decodeArtwork(draft) : newArtwork();
        el("draft").textContent = draft ? "Local Draft Restored" : "New canvas · changes save locally";
      } catch (cause) {
        if (token !== epoch) return;
        art = newArtwork();
        error(new Error("The local draft could not be loaded. Use Open File for a saved .dxpaint copy; changes may overwrite the local draft."));
        el("draft").textContent = "Use Save Artwork to keep a file copy";
      } finally {
        if (token === epoch) {
          ready = true; root.inert = false; selection = slice = undefined; history.reset(); renderAll();
          void recovery.check(projectKey).catch(() => {});
          if (!root.hidden) fit();
        }
      }
    },
  };
}
