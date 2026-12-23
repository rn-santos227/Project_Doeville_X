import type { StudioProject } from "../../../shared/contracts.js";
import { createButton } from "../../components/ui-button/ui-button.component.js";
import { createModal } from "../../components/ui-modal/ui-modal.component.js";
import { assetMediaUrl } from "../../services/studio-api.js";
import { readPaintDraft, writePaintDraft } from "../../services/paint-drafts.js";
import { boxBetween, checkSize, cloneArtwork, contains, cropArtwork, currentLayer, decodeArtwork, encodeArtwork, flipPixels, floodFill, line, MAX_LAYERS, MAX_PIXELS, movePixels, newArtwork, newLayer, PaintHistory, putPixel, resizeArtwork, shape } from "./paint-model.js";
import type { Artwork, Box, Color } from "./paint-model.js";

type Tool = "pen" | "eraser" | "bucket" | "eyedropper" | "line" | "rectangle" | "ellipse" | "select" | "move" | "slice";
const tools: [Tool, string, string][] = [["pen", "Pen", "B"], ["eraser", "Eraser", "E"], ["bucket", "Bucket", "G"], ["eyedropper", "Pick Color", "I"], ["line", "Line", "L"], ["rectangle", "Rectangle", "R"], ["ellipse", "Ellipse", "O"], ["select", "Select", "S"], ["move", "Move", "V"], ["slice", "Slice", "C"]];
const svgNS = "http://www.w3.org/2000/svg";

export function mountPaintWorkspace() {
  const el = <T extends HTMLElement>(id: string) => document.getElementById(`paint-${id}`) as T;
  const input = (id: string) => el<HTMLInputElement>(id);
  const button = (id: string) => el<HTMLButtonElement>(id);
  const root = document.getElementById("view-pixel-art")!;
  const canvas = el<HTMLCanvasElement>("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const scratch = document.createElement("canvas"), scratchContext = scratch.getContext("2d")!;
  const overlay = document.getElementById("paint-overlay")!;
  const selectionRect = document.getElementById("paint-selection")!;
  const layerList = el("layers"), viewport = el("viewport");
  const zoomInput = el<HTMLSelectElement>("zoom");
  const projectImages = el<HTMLSelectElement>("project-image");
  const settings = createModal({ id: "paint-settings", title: "Canvas Size", content: el<HTMLTemplateElement>("document-form") });
  const replace = createModal({ id: "paint-replace", title: "Replace Canvas?", content: el<HTMLTemplateElement>("replace-form") });
  const form = document.getElementById("paint-document-settings") as HTMLFormElement;
  const history = new PaintHistory();
  let art = newArtwork(), tool: Tool = "pen", zoom = 8;
  let selection: Box | undefined, slice: Box | undefined;
  let project: StudioProject | undefined, projectKey = "", epoch = 0, fileRequest = 0;
  let ready = false, dirty = false, timer: number | undefined, saveSequence = 0;
  let saveQueue = Promise.resolve();
  let resizeMode = false, pendingReplacement: Artwork | undefined;
  let gesture: { id: number; tool: Tool; before: Artwork; start: [number, number]; last: [number, number]; selection?: Box; color: Color; size: number; filled: boolean } | undefined;
  const palette = ["#101415", "#ffffff", "#b7ed9c", "#638b5a", "#ffd6a5", "#e67575", "#9f456a", "#654567", "#7ccbe8", "#4778ad", "#363c7d", "#d8b3ef", "#f2d56b", "#ba854f", "#78634c", "#a7b1ad"];
  try {
    const saved: unknown = JSON.parse(localStorage.getItem("doeville-paint-palette") ?? "null");
    if (Array.isArray(saved) && saved.length > 0 && saved.length <= 32 && saved.every(value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value))) palette.splice(0, palette.length, ...saved);
  } catch { /* The default palette also works when browser storage is disabled. */ }

  function error(value?: unknown) {
    el("error").hidden = value === undefined;
    el("error").textContent = value instanceof Error ? value.message : String(value ?? "");
  }
  function attempt(action: () => void) {
    if (!ready || gesture) return;
    try { error(); action(); } catch (cause) { error(cause); }
  }
  function queueSave() {
    window.clearTimeout(timer);
    timer = undefined;
    if (!dirty || !projectKey) return saveQueue;
    const key = projectKey, token = epoch, sequence = ++saveSequence, source = encodeArtwork(art);
    saveQueue = saveQueue.catch(() => {}).then(() => writePaintDraft(key, source)).then(() => {
      if (token === epoch && sequence === saveSequence && !timer) {
        dirty = false;
        el("draft").textContent = "Draft saved on this computer";
      }
    }).catch(() => {
      if (token === epoch) { dirty = true; el("draft").textContent = "Draft not saved — use Save Artwork"; }
    });
    return saveQueue;
  }
  function scheduleSave() {
    dirty = true;
    ++saveSequence;
    el("draft").textContent = "Saving draft…";
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { timer = undefined; void queueSave(); }, 500);
  }
  function commit(before: Artwork) {
    history.push(before);
    scheduleSave();
    renderAll();
  }
  function edit(action: () => void) {
    attempt(() => { const before = cloneArtwork(art); action(); commit(before); });
  }
  function fullBox(): Box { return { x: 0, y: 0, width: art.width, height: art.height }; }
  function editable() {
    if (!currentLayer(art).visible) throw new Error("Show the active layer before painting.");
  }
  function chosenColor(): Color {
    const hex = input("color").value;
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), Number(input("alpha").value)];
  }
  function setColor(hex: string, alpha = Number(input("alpha").value)) {
    input("color").value = hex;
    input("hex").value = hex;
    input("hex").setCustomValidity("");
    input("alpha").value = String(alpha);
    el("alpha-value").textContent = `${Math.round(alpha / 255 * 100)}%`;
  }
  function renderPalette() {
    el("palette").replaceChildren(...palette.map(hex => {
      const swatch = createButton({ className: "paint-swatch" });
      swatch.style.backgroundColor = hex;
      swatch.setAttribute("aria-label", `Use ${hex}`);
      swatch.title = hex;
      swatch.addEventListener("click", () => setColor(hex, 255));
      return swatch;
    }));
  }
  for (const [id, label, shortcut] of tools) {
    const node = createButton({ size: "small" });
    node.dataset.paintTool = id;
    node.textContent = label;
    node.title = `${label} (${shortcut})`;
    node.addEventListener("click", () => attempt(() => { tool = id; renderOverlay(); renderControls(); }));
    el("tools").append(node);
  }

  function renderCanvas() {
    if (canvas.width !== art.width || canvas.height !== art.height) {
      canvas.width = scratch.width = art.width;
      canvas.height = scratch.height = art.height;
    }
    if (scratch.width !== art.width || scratch.height !== art.height) { scratch.width = art.width; scratch.height = art.height; }
    ctx.clearRect(0, 0, art.width, art.height);
    for (const layer of art.layers) {
      if (!layer.visible || !layer.opacity) continue;
      scratchContext.putImageData(new ImageData(new Uint8ClampedArray(layer.pixels), art.width, art.height), 0, 0);
      ctx.globalAlpha = layer.opacity;
      ctx.drawImage(scratch, 0, 0);
    }
    ctx.globalAlpha = 1;
  }
  function cellSize() {
    return [Math.max(1, Math.min(2048, Math.floor(Number(input("cell-width").value) || 16))), Math.max(1, Math.min(2048, Math.floor(Number(input("cell-height").value) || 16)))];
  }
  function renderOverlay() {
    overlay.setAttribute("viewBox", `0 0 ${art.width} ${art.height}`);
    canvas.style.width = `${art.width * zoom}px`;
    canvas.style.height = `${art.height * zoom}px`;
    document.getElementById("paint-grid-path")!.setAttribute("stroke-width", String(1 / zoom));
    document.getElementById("paint-grid-lines")!.toggleAttribute("hidden", !input("grid").checked || zoom < 4);
    const box = tool === "slice" ? slice : selection;
    selectionRect.toggleAttribute("hidden", !box);
    if (box) {
      for (const [key, value] of Object.entries(box)) selectionRect.setAttribute(key, String(value));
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
  }
  function renderControls() {
    button("undo").disabled = !history.canUndo;
    button("redo").disabled = !history.canRedo;
    button("crop").disabled = !selection;
    button("deselect").disabled = !selection && !slice;
    button("slice-export").disabled = !slice;
    button("slice-extract").disabled = !slice;
    const index = art.layers.findIndex(layer => layer.id === art.active);
    button("layer-up").disabled = index === art.layers.length - 1;
    button("layer-down").disabled = index === 0;
    button("layer-delete").disabled = art.layers.length === 1;
    const full = art.layers.length >= MAX_LAYERS || art.width * art.height * (art.layers.length + 1) > MAX_PIXELS;
    button("layer-add").disabled = button("layer-copy").disabled = full;
    root.querySelectorAll<HTMLButtonElement>("[data-paint-tool]").forEach(node => node.setAttribute("aria-pressed", String(node.dataset.paintTool === tool)));
    el("info").textContent = `${art.width} × ${art.height} · ${tools.find(entry => entry[0] === tool)![1]}`;
    el("cell-info").textContent = slice ? `Cell at ${slice.x}, ${slice.y} · ${slice.width} × ${slice.height}` : "No cell selected.";
  }
  function renderLayers() {
    layerList.replaceChildren(...[...art.layers].reverse().map(layer => {
      const row = document.createElement("div"); row.className = "paint-layer-row";
      const visible = document.createElement("input"); visible.type = "checkbox"; visible.className = "ui-checkbox";
      visible.checked = layer.visible; visible.setAttribute("aria-label", `Show ${layer.name}`);
      visible.addEventListener("change", () => edit(() => { layer.visible = visible.checked; }));
      const node = createButton({ size: "small" }); node.textContent = layer.name;
      node.setAttribute("aria-pressed", String(layer.id === art.active));
      node.addEventListener("click", () => attempt(() => { art.active = layer.id; scheduleSave(); renderLayers(); renderControls(); }));
      row.append(visible, node); return row;
    }));
    input("layer-name").value = currentLayer(art).name;
    input("opacity").value = String(Math.round(currentLayer(art).opacity * 100));
    el("opacity-value").textContent = `${input("opacity").value}%`;
  }
  function renderAll() {
    input("name").value = art.name;
    // At most 8192 CSS pixels on either side; the backing bitmap stays at native resolution.
    if (Math.max(art.width, art.height) * zoom > 8192) {
      zoom = [...zoomInput.options].map(option => Number(option.value)).filter(value => value * Math.max(art.width, art.height) <= 8192).at(-1)!;
    }
    zoomInput.value = String(zoom);
    renderCanvas(); renderOverlay(); renderLayers(); renderControls();
  }
  function replaceArtwork(next: Artwork) {
    const before = cloneArtwork(art);
    art = next; selection = slice = undefined;
    commit(before); fit();
  }
  function offerReplacement(next: Artwork) {
    pendingReplacement = next;
    replace.open(document.activeElement instanceof HTMLElement ? document.activeElement : undefined);
  }
  function fit() {
    const availableWidth = Math.max(64, viewport.clientWidth - 48), availableHeight = Math.max(64, viewport.clientHeight - 48);
    zoom = [...zoomInput.options].map(option => Number(option.value)).filter(value => art.width * value <= availableWidth && art.height * value <= availableHeight).at(-1) ?? .25;
    zoomInput.value = String(zoom); viewport.scrollTo(0, 0); renderOverlay();
  }
  function setZoom() { zoom = Number(zoomInput.value); renderAll(); }
  function point(event: PointerEvent): [number, number] {
    const rect = canvas.getBoundingClientRect();
    return [Math.max(0, Math.min(art.width - 1, Math.floor((event.clientX - rect.left) / rect.width * art.width))), Math.max(0, Math.min(art.height - 1, Math.floor((event.clientY - rect.top) / rect.height * art.height)))];
  }
  function stroke(x: number, y: number) {
    if (!gesture) return;
    const g = gesture, pixels = currentLayer(art).pixels;
    const color: Color = g.tool === "eraser" ? [0, 0, 0, 0] : g.color;
    const plot = (px: number, py: number) => {
      const first = -Math.floor(g.size / 2);
      for (let row = first; row < first + g.size; row++) for (let col = first; col < first + g.size; col++) putPixel(art, pixels, px + col, py + row, color, selection);
    };
    if (g.tool === "pen" || g.tool === "eraser") line(...g.last, x, y, plot);
    else if (g.tool === "line" || g.tool === "rectangle" || g.tool === "ellipse") {
      pixels.set(currentLayer(g.before).pixels);
      if (g.tool === "line") line(...g.start, x, y, plot);
      else shape(g.tool, boxBetween(...g.start, x, y), g.filled, g.filled ? (px, py) => putPixel(art, pixels, px, py, color, selection) : plot);
    } else if (g.tool === "select") selection = boxBetween(...g.start, x, y);
    else if (g.tool === "move" && g.selection) {
      const dx = Math.max(-g.selection.x, Math.min(art.width - g.selection.x - g.selection.width, x - g.start[0]));
      const dy = Math.max(-g.selection.y, Math.min(art.height - g.selection.y - g.selection.height, y - g.start[1]));
      movePixels(art, currentLayer(g.before).pixels, g.selection, dx, dy);
      selection = { ...g.selection, x: g.selection.x + dx, y: g.selection.y + dy };
    }
    g.last = [x, y]; renderCanvas(); renderOverlay();
  }
  function endGesture(cancel = false) {
    const g = gesture;
    if (!g) return;
    gesture = undefined;
    if (canvas.hasPointerCapture(g.id)) canvas.releasePointerCapture(g.id);
    if (cancel) { art = g.before; selection = g.selection; renderAll(); return; }
    if (g.tool === "select") { renderControls(); return; }
    if (art.layers.some((layer, i) => layer.pixels.some((value, offset) => value !== g.before.layers[i]!.pixels[offset]))) commit(g.before);
    else renderControls();
  }
  canvas.addEventListener("pointerdown", event => {
    if (!ready || gesture || event.button !== 0) return;
    event.preventDefault(); canvas.focus({ preventScroll: true }); error();
    const [x, y] = point(event);
    try {
      if (tool === "eyedropper" || event.altKey) {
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
      if (tool !== "select") editable();
      if (tool === "move" && (!selection || !contains(selection, x, y))) throw new Error("Select an area first, then drag inside it with Move.");
      if (tool === "bucket") { edit(() => floodFill(art, x, y, chosenColor(), selection)); return; }
      gesture = { id: event.pointerId, tool, before: cloneArtwork(art), start: [x, y], last: [x, y], selection: selection && { ...selection }, color: chosenColor(), size: Math.max(1, Math.min(32, Math.floor(Number(input("size").value) || 1))), filled: input("filled").checked };
      canvas.setPointerCapture(event.pointerId); stroke(x, y);
    } catch (cause) { error(cause); endGesture(true); }
  });
  canvas.addEventListener("pointermove", event => {
    const [x, y] = point(event); el("position").textContent = `${x}, ${y}`;
    if (gesture?.id === event.pointerId) stroke(x, y);
  });
  canvas.addEventListener("pointerup", event => { if (gesture?.id === event.pointerId) { stroke(...point(event)); endGesture(); } });
  canvas.addEventListener("pointercancel", event => { if (gesture?.id === event.pointerId) endGesture(true); });
  canvas.addEventListener("lostpointercapture", () => endGesture(true));
  canvas.addEventListener("pointerleave", () => { el("position").textContent = ""; });
  canvas.addEventListener("contextmenu", event => event.preventDefault());

  function undo(redo = false) {
    attempt(() => {
      if (redo ? !history.canRedo : !history.canUndo) return;
      art = redo ? history.redo(art) : history.undo(art);
      selection = slice = undefined; scheduleSave(); renderAll();
    });
  }
  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  function filename() { return art.name.replace(/[^a-zA-Z0-9_.-]+/g, "-").slice(0, 80) || "artwork"; }
  function exportPNG(box?: Box) {
    const output = document.createElement("canvas"), area = box ?? fullBox();
    output.width = area.width; output.height = area.height;
    output.getContext("2d")!.drawImage(canvas, area.x, area.y, area.width, area.height, 0, 0, area.width, area.height);
    const name = `${filename()}${box ? `-${box.x}-${box.y}` : ""}.png`;
    output.toBlob(blob => { if (blob) download(blob, name); else error(new Error("PNG export failed. Try a smaller canvas.")); }, "image/png");
  }
  async function artworkFromPNG(blob: Blob, name: string): Promise<Artwork> {
    if (blob.size > 32 * 1024 * 1024) throw new Error("Choose a PNG smaller than 32 MiB.");
    const header = new DataView(await blob.slice(0, 24).arrayBuffer());
    if (header.byteLength < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a || header.getUint32(12) !== 0x49484452) throw new Error("Choose a valid PNG image or a .dxpaint artwork file.");
    checkSize(header.getUint32(16), header.getUint32(20));
    const image = await createImageBitmap(blob);
    try {
      checkSize(image.width, image.height);
      const next = newArtwork(image.width, image.height, name.slice(0, 100));
      const source = document.createElement("canvas"); source.width = image.width; source.height = image.height;
      const sourceContext = source.getContext("2d")!;
      sourceContext.drawImage(image, 0, 0);
      currentLayer(next).pixels.set(sourceContext.getImageData(0, 0, image.width, image.height).data);
      return next;
    } finally { image.close(); }
  }
  button("undo").addEventListener("click", () => undo());
  button("redo").addEventListener("click", () => undo(true));
  button("fit").addEventListener("click", () => attempt(fit));
  zoomInput.addEventListener("change", () => attempt(setZoom));
  input("grid").addEventListener("change", renderOverlay);
  input("color").addEventListener("input", () => setColor(input("color").value));
  input("hex").addEventListener("change", () => {
    if (/^#[0-9a-f]{6}$/i.test(input("hex").value)) setColor(input("hex").value);
    else { input("hex").setCustomValidity("Enter a color like #b7ed9c."); input("hex").reportValidity(); }
  });
  input("hex").addEventListener("input", () => input("hex").setCustomValidity(""));
  input("alpha").addEventListener("input", () => setColor(input("color").value));
  button("add-color").addEventListener("click", () => {
    const hex = input("color").value;
    if (!palette.includes(hex)) {
      if (palette.length >= 32) palette.shift(); palette.push(hex); renderPalette();
      try { localStorage.setItem("doeville-paint-palette", JSON.stringify(palette)); } catch { /* Palette remains available for this session. */ }
    }
  });
  input("name").addEventListener("change", () => edit(() => { art.name = input("name").value.trim() || "Untitled"; }));
  button("save").addEventListener("click", () => attempt(() => {
    download(new Blob([encodeArtwork(art)], { type: "application/json" }), `${filename()}.dxpaint`);
    void queueSave();
  }));
  button("export").addEventListener("click", () => attempt(() => exportPNG()));
  button("deselect").addEventListener("click", () => attempt(() => { selection = slice = undefined; renderOverlay(); renderControls(); }));
  button("clear").addEventListener("click", () => edit(() => {
    editable(); const box = selection ?? fullBox();
    for (let row = box.y; row < box.y + box.height; row++) currentLayer(art).pixels.fill(0, (row * art.width + box.x) * 4, (row * art.width + box.x + box.width) * 4);
  }));
  button("crop").addEventListener("click", () => edit(() => { if (selection) { art = cropArtwork(art, selection); selection = slice = undefined; } }));
  for (const [id, horizontal] of [["flip-x", true], ["flip-y", false]] as const) button(id).addEventListener("click", () => edit(() => { editable(); flipPixels(art, selection ?? fullBox(), horizontal); }));
  for (const id of ["cell-width", "cell-height"]) input(id).addEventListener("change", () => attempt(() => {
    const [width, height] = cellSize(); input("cell-width").value = String(width); input("cell-height").value = String(height);
    slice = undefined; renderOverlay(); renderControls();
  }));
  button("slice-export").addEventListener("click", () => attempt(() => { if (slice) exportPNG(slice); }));
  button("slice-extract").addEventListener("click", () => edit(() => { if (slice) { art = cropArtwork(art, slice); selection = slice = undefined; } }));
  button("layer-add").addEventListener("click", () => edit(() => {
    checkSize(art.width, art.height, art.layers.length + 1);
    const layer = newLayer(art.width, art.height, `Layer ${art.layers.length + 1}`);
    art.layers.splice(art.layers.findIndex(item => item.id === art.active) + 1, 0, layer); art.active = layer.id;
  }));
  button("layer-copy").addEventListener("click", () => edit(() => {
    checkSize(art.width, art.height, art.layers.length + 1);
    const source = currentLayer(art), layer = { ...source, id: crypto.randomUUID(), name: `${source.name.slice(0, 90)} copy`, pixels: source.pixels.slice() };
    art.layers.splice(art.layers.indexOf(source) + 1, 0, layer); art.active = layer.id;
  }));
  button("layer-delete").addEventListener("click", () => edit(() => {
    if (art.layers.length === 1) return;
    const index = art.layers.findIndex(layer => layer.id === art.active);
    art.layers.splice(index, 1); art.active = art.layers[Math.max(0, index - 1)]!.id;
  }));
  for (const [id, delta] of [["layer-up", 1], ["layer-down", -1]] as const) button(id).addEventListener("click", () => edit(() => {
    const index = art.layers.findIndex(layer => layer.id === art.active), next = index + delta;
    if (next >= 0 && next < art.layers.length) [art.layers[index], art.layers[next]] = [art.layers[next]!, art.layers[index]!];
  }));
  input("layer-name").addEventListener("change", () => edit(() => { currentLayer(art).name = input("layer-name").value.trim() || "Layer"; }));
  input("opacity").addEventListener("input", () => { el("opacity-value").textContent = `${input("opacity").value}%`; });
  input("opacity").addEventListener("change", () => edit(() => { currentLayer(art).opacity = Number(input("opacity").value) / 100; }));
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
  button("project-open").addEventListener("click", () => {
    if (!ready || !project || !projectImages.value || gesture) return;
    const token = epoch, request = ++fileRequest, asset = project.project.assets.find(item => item.id === projectImages.value)!;
    const revision = project.revision;
    button("project-open").disabled = true;
    void (async () => {
      try {
        const response = await fetch(assetMediaUrl(asset.id, revision));
        if (!response.ok) throw new Error("Could not open this project image. Refresh the project and try again.");
        const next = await artworkFromPNG(await response.blob(), asset.id);
        if (token === epoch && request === fileRequest) {
          if (asset.tileSize) { input("cell-width").value = String(asset.tileSize[0]); input("cell-height").value = String(asset.tileSize[1]); }
          offerReplacement(next);
        }
      } catch (cause) { if (token === epoch && request === fileRequest) error(cause); }
      finally { if (token === epoch && request === fileRequest) button("project-open").disabled = !projectImages.value; }
    })();
  });

  document.addEventListener("keydown", event => {
    if (root.hidden || !ready || event.defaultPrevented || document.querySelector("dialog[open]") || (event.target instanceof Element && event.target.closest("input, select, textarea, [contenteditable]"))) return;
    if (gesture) { if (event.key === "Escape") { event.preventDefault(); endGesture(true); } return; }
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key === "z" || key === "y") { event.preventDefault(); undo(key === "y" || event.shiftKey); }
      else if (key === "s") { event.preventDefault(); button("save").click(); }
      else if (key === "a") { event.preventDefault(); selection = fullBox(); tool = "select"; renderOverlay(); renderControls(); }
      return;
    }
    if (event.altKey) return;
    const found = tools.find(entry => entry[2].toLowerCase() === key);
    if (found) { event.preventDefault(); tool = found[0]; renderOverlay(); renderControls(); }
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); button("clear").click(); }
    if (event.key === "Escape") { event.preventDefault(); button("deselect").click(); }
  });
  window.addEventListener("beforeunload", event => { if (dirty || gesture) { event.preventDefault(); void queueSave(); } });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { endGesture(true); void queueSave(); } });
  window.addEventListener("hashchange", () => { if (root.hidden) { endGesture(true); void queueSave(); } });
  renderPalette(); renderAll();

  return {
    async setProject(next: StudioProject) {
      project = next;
      const selected = projectImages.value;
      projectImages.replaceChildren(...next.project.assets.filter(asset => asset.available && (asset.type === "texture" || asset.type === "tileset")).map(asset => {
        const option = document.createElement("option"); option.value = asset.id; option.textContent = asset.id; return option;
      }));
      if ([...projectImages.options].some(option => option.value === selected)) projectImages.value = selected;
      button("project-open").disabled = !projectImages.value;
      if (projectKey === next.project.root) return;
      endGesture(true);
      void queueSave();
      const previousSaves = saveQueue;
      projectKey = next.project.root;
      const token = ++epoch;
      ready = false; dirty = false; timer = undefined; root.inert = true;
      settings.close(); replace.close();
      el("draft").textContent = "Opening draft…"; error();
      try {
        await previousSaves;
        const draft = await readPaintDraft(projectKey);
        if (token !== epoch) return;
        art = draft ? decodeArtwork(draft) : newArtwork();
        el("draft").textContent = draft ? "Local draft restored" : "New canvas · changes save locally";
      } catch (cause) {
        if (token !== epoch) return;
        art = newArtwork();
        error(new Error("The local draft could not be loaded. Use Open File for a saved .dxpaint copy; changes may overwrite the local draft."));
        el("draft").textContent = "Use Save Artwork to keep a file copy";
      } finally {
        if (token === epoch) {
          ready = true; root.inert = false; selection = slice = undefined; history.reset(); renderAll();
          if (!root.hidden) fit();
        }
      }
    },
  };
}
