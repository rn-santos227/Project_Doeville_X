import { readGroup, validateGroups, type LayerGroup } from "./components/paint-layers/groups.js";
import { clipOnto } from "./components/paint-layers/clipping.js";

export type Color = readonly [number, number, number, number];
export interface Layer { group?: LayerGroup; id: string; name: string; visible: boolean; locked: boolean; alphaLocked?: boolean; clipped?: boolean; opacity: number; pixels: Uint8ClampedArray; }
export interface AssetOrigin { project: string; id: string; sha256: string; source?: string; }
export interface Artwork { version: 1; name: string; width: number; height: number; active: string; layers: Layer[]; origin?: AssetOrigin; }
export interface Box { x: number; y: number; width: number; height: number; mask?: Uint8Array; }
export interface PixelRegion { width: number; height: number; pixels: Uint8ClampedArray; mask?: Uint8Array; }
export const MAX_LAYERS = 16;
export const MAX_PIXELS = 2_097_152; // Across all layers: at most 8 MiB per document.

export function checkSize(width: number, height: number, layers = 1) {
  if (![width, height, layers].every(Number.isInteger) || width < 1 || height < 1 || width > 2048 || height > 2048 || layers < 1 || layers > MAX_LAYERS || width * height * layers > MAX_PIXELS) {
    throw new Error("Use 1–2048 pixels per side, up to 16 layers, and at most 2 million pixels across all layers.");
  }
}
export function newLayer(width: number, height: number, name: string): Layer {
  return { id: crypto.randomUUID(), name, visible: true, locked: false, opacity: 1, pixels: new Uint8ClampedArray(width * height * 4) };
}
export function newArtwork(width = 64, height = 64, name = "Untitled") : Artwork {
  checkSize(width, height);
  const layer = newLayer(width, height, "Layer 1");
  return { version: 1, width, height, name, active: layer.id, layers: [layer] };
}
export function cloneArtwork(art: Artwork): Artwork {
  return { ...art, layers: art.layers.map(layer => ({ ...layer, pixels: layer.pixels.slice() })) };
}
export function currentLayer(art: Artwork) { return art.layers.find(layer => layer.id === art.active)!; }
export function boxBetween(x: number, y: number, endX: number, endY: number): Box {
  return { x: Math.min(x, endX), y: Math.min(y, endY), width: Math.abs(x - endX) + 1, height: Math.abs(y - endY) + 1 };
}
export function contains(box: Box, x: number, y: number): boolean {
  return x >= box.x && y >= box.y && x < box.x + box.width && y < box.y + box.height && (!box.mask || box.mask[(y - box.y) * box.width + x - box.x] === 1);
}
export function clearPixels(art: Artwork, box: Box) {
  if (currentLayer(art).alphaLocked) throw new Error("Unlock alpha before changing the layer silhouette.");
  const pixels = currentLayer(art).pixels;
  for (let y = box.y; y < box.y + box.height; y++) {
    if (!box.mask) pixels.fill(0, (y * art.width + box.x) * 4, (y * art.width + box.x + box.width) * 4);
    else for (let x = box.x; x < box.x + box.width; x++) if (contains(box, x, y)) putPixel(art, pixels, x, y, [0, 0, 0, 0]);
  }
}
export function selectionAfterDrag(start: readonly [number, number], end: readonly [number, number], dragged: boolean): Box | undefined {
  return dragged ? boxBetween(...start, ...end) : undefined;
}
export function copyPixels(art: Artwork, box: Box): PixelRegion {
  const pixels = new Uint8ClampedArray(box.width * box.height * 4), source = currentLayer(art).pixels;
  for (let row = 0; row < box.height; row++) {
    const offset = ((box.y + row) * art.width + box.x) * 4;
    if (!box.mask) pixels.set(source.subarray(offset, offset + box.width * 4), row * box.width * 4);
    else for (let col = 0; col < box.width; col++) if (box.mask[row * box.width + col]) pixels.set(source.subarray(offset + col * 4, offset + col * 4 + 4), (row * box.width + col) * 4);
  }
  return { width: box.width, height: box.height, pixels, ...(box.mask ? { mask: box.mask.slice() } : {}) };
}
export function pastePixels(art: Artwork, region: PixelRegion, x: number, y: number) {
  const pixels = currentLayer(art).pixels;
  for (let row = 0; row < region.height; row++) for (let col = 0; col < region.width; col++) {
    if (region.mask && !region.mask[row * region.width + col]) continue;
    const offset = (row * region.width + col) * 4;
    putPixel(art, pixels, x + col, y + row, [region.pixels[offset]!, region.pixels[offset + 1]!, region.pixels[offset + 2]!, region.pixels[offset + 3]!]);
  }
}
export function sprayPixels(art: Artwork, x: number, y: number, size: number, color: Color, clip?: Box, random = Math.random) {
  const pixels = currentLayer(art).pixels;
  sprayPattern(x, y, size, (px, py) => putPixel(art, pixels, px, py, color, clip), random);
}
export function sprayPattern(x: number, y: number, size: number, plot: (x: number, y: number) => void, random = Math.random) {
  const radius = Math.max(0, (size - 1) / 2);
  const count = Math.max(1, Math.ceil(size * size / 24));
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2, distance = Math.sqrt(random()) * radius;
    const dx = Math.round(Math.cos(angle) * distance), dy = Math.round(Math.sin(angle) * distance);
    plot(x + dx, y + dy);
  }
}

export function putPixel(art: Artwork, pixels: Uint8ClampedArray, x: number, y: number, color: Color, clip?: Box) {
  if (x < 0 || y < 0 || x >= art.width || y >= art.height || (clip && !contains(clip, x, y))) return;
  const offset = (y * art.width + x) * 4;
  if (currentLayer(art).alphaLocked) {
    if (!pixels[offset + 3] || !color[3]) return;
    pixels[offset] = color[0];
    pixels[offset + 1] = color[1];
    pixels[offset + 2] = color[2];
  } else pixels.set(color, offset);
}
export function line(x: number, y: number, endX: number, endY: number, plot: (x: number, y: number) => void) {
  const dx = Math.abs(endX - x), dy = -Math.abs(endY - y), sx = x < endX ? 1 : -1, sy = y < endY ? 1 : -1;
  let error = dx + dy;
  for (;;) {
    plot(x, y);
    if (x === endX && y === endY) break;
    const twice = 2 * error;
    if (twice >= dy) { error += dy; x += sx; }
    if (twice <= dx) { error += dx; y += sy; }
  }
}
export function shape(kind: "rectangle" | "ellipse", box: Box, filled: boolean, plot: (x: number, y: number) => void) {
  const { x, y, width, height } = box;
  if (kind === "rectangle") {
    for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
      if (filled || row === 0 || col === 0 || row === height - 1 || col === width - 1) plot(x + col, y + row);
    }
    return;
  }
  // Pixel-center ellipse; an outline contains the boundary pixels of the filled ellipse.
  const rx = width / 2, ry = height / 2;
  const inside = (col: number, row: number) => ((col + .5 - rx) / rx) ** 2 + ((row + .5 - ry) / ry) ** 2 <= 1;
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    if (inside(col, row) && (filled || !inside(col - 1, row) || !inside(col + 1, row) || !inside(col, row - 1) || !inside(col, row + 1))) plot(x + col, y + row);
  }
}
export function wrapCoordinate(value: number, length: number) {
  return ((value % length) + length) % length;
}

export function floodFill(art: Artwork, x: number, y: number, color: Color, clip?: Box, wrap = false) {
  const pixels = currentLayer(art).pixels;
  if (clip && !contains(clip, x, y)) return;
  const offset = (y * art.width + x) * 4;
  const target = Array.from(pixels.subarray(offset, offset + 4));
  if (currentLayer(art).alphaLocked) {
    if (!target[3] || !color[3]) return;
    color = [color[0], color[1], color[2], target[3]];
  }
  if (target.every((channel, i) => channel === color[i])) return;
  const visited = new Uint8Array(art.width * art.height);
  const queue = new Int32Array(art.width * art.height);
  let head = 0, tail = 0;
  const visit = (px: number, py: number) => {
    if (wrap) { px = wrapCoordinate(px, art.width); py = wrapCoordinate(py, art.height); }
    if (px < 0 || py < 0 || px >= art.width || py >= art.height || (clip && !contains(clip, px, py))) return;
    const index = py * art.width + px;
    if (visited[index]) return;
    visited[index] = 1;
    if (!target.every((channel, i) => pixels[index * 4 + i] === channel)) return;
    pixels.set(color, index * 4);
    queue[tail++] = index;
  };
  visit(x, y);
  while (head < tail) {
    const index = queue[head++]!, px = index % art.width, py = Math.floor(index / art.width);
    visit(px - 1, py); visit(px + 1, py); visit(px, py - 1); visit(px, py + 1);
  }
}
export function cropArtwork(art: Artwork, box: Box): Artwork {
  const next = { ...art, width: box.width, height: box.height, layers: art.layers.map(layer => {
    const pixels = new Uint8ClampedArray(box.width * box.height * 4);
    for (let row = 0; row < box.height; row++) {
      const start = ((row + box.y) * art.width + box.x) * 4;
      pixels.set(layer.pixels.subarray(start, start + box.width * 4), row * box.width * 4);
    }
    return { ...layer, pixels };
  }) };
  return next;
}
export function resizeArtwork(art: Artwork, width: number, height: number): Artwork {
  checkSize(width, height, art.layers.length);
  const next = { ...art, width, height, layers: art.layers.map(layer => ({ ...layer, pixels: new Uint8ClampedArray(width * height * 4) })) };
  for (let i = 0; i < art.layers.length; i++) for (let row = 0; row < Math.min(height, art.height); row++) {
    next.layers[i]!.pixels.set(art.layers[i]!.pixels.subarray(row * art.width * 4, (row * art.width + Math.min(width, art.width)) * 4), row * width * 4);
  }
  return next;
}
export function movePixels(art: Artwork, original: Uint8ClampedArray, box: Box, dx: number, dy: number) {
  const pixels = currentLayer(art).pixels;
  pixels.set(original);
  clearPixels(art, box);
  for (let y = box.y; y < box.y + box.height; y++) for (let x = box.x; x < box.x + box.width; x++) {
    if (!contains(box, x, y)) continue;
    const i = (y * art.width + x) * 4;
    putPixel(art, pixels, x + dx, y + dy, [original[i]!, original[i + 1]!, original[i + 2]!, original[i + 3]!]);
  }
}
export function nudgeSelection(art: Artwork, box: Box, dx: number, dy: number): Box {
  const layer = currentLayer(art);
  if (layer.group?.locked || layer.group?.hidden || layer.locked || !layer.visible) throw new Error("Nudging needs a visible, unlocked layer.");
  const x = Math.max(0, Math.min(art.width - box.width, box.x + dx)), y = Math.max(0, Math.min(art.height - box.height, box.y + dy));
  if (x === box.x && y === box.y) return box;
  movePixels(art, layer.pixels.slice(), box, x - box.x, y - box.y);
  return { ...box, x, y };
}
export function flipPixels(art: Artwork, box: Box, horizontal: boolean) {
  const pixels = currentLayer(art).pixels, original = pixels.slice();
  const mask = box.mask && new Uint8Array(box.width * box.height);
  clearPixels(art, box);
  for (let row = 0; row < box.height; row++) for (let col = 0; col < box.width; col++) {
    if (!contains(box, box.x + col, box.y + row)) continue;
    const i = ((box.y + row) * art.width + box.x + col) * 4;
    const x = horizontal ? box.width - 1 - col : col, y = horizontal ? row : box.height - 1 - row;
    putPixel(art, pixels, box.x + x, box.y + y, [original[i]!, original[i + 1]!, original[i + 2]!, original[i + 3]!]);
    if (mask) mask[y * box.width + x] = 1;
  }
  return { ...box, ...(mask ? { mask } : {}) };
}

export function encodeArtwork(art: Artwork): string {
  return JSON.stringify({ ...art, layers: art.layers.map(layer => {
    let binary = "";
    for (let i = 0; i < layer.pixels.length; i += 8192) binary += String.fromCharCode(...layer.pixels.subarray(i, i + 8192));
    return { ...layer, pixels: btoa(binary) };
  }) });
}
export function decodeArtwork(source: string): Artwork {
  if (source.length > 12_000_000) throw new Error("The artwork file is too large.");
  const data = JSON.parse(source);
  if (!data || data.version !== 1 || typeof data.name !== "string" || data.name.length > 100 || !Array.isArray(data.layers)) throw new Error("This is not a supported Doeville artwork file.");
  checkSize(data.width, data.height, data.layers.length);
  const ids = new Set<string>();
  const layers = data.layers.map((layer: Record<string, unknown>): Layer => {
    if (!layer || typeof layer.id !== "string" || layer.id.length > 100 || ids.has(layer.id) || typeof layer.name !== "string" || layer.name.length > 100 || typeof layer.visible !== "boolean" || typeof layer.opacity !== "number" || !Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1 || typeof layer.pixels !== "string" || layer.pixels.length !== 4 * Math.ceil(data.width * data.height * 4 / 3) || !/^[A-Za-z0-9+/]*={0,2}$/.test(layer.pixels)) throw new Error("The artwork contains an invalid layer.");
    const binary = atob(layer.pixels);
    if (binary.length !== data.width * data.height * 4) throw new Error("The layer size does not match the canvas.");
    ids.add(layer.id);
    if (layer.clipped !== undefined && (typeof layer.clipped !== "boolean" || (layer.clipped && layer === data.layers[0]))) throw new Error("Invalid clipping mask.");
    if (layer.alphaLocked !== undefined && typeof layer.alphaLocked !== "boolean") throw new Error("Invalid alpha lock.");
    if (layer.locked !== undefined && typeof layer.locked !== "boolean") throw new Error("Invalid layer lock.");
    const group = readGroup(layer.group);
    return { ...(group ? { group } : {}), id: layer.id, name: layer.name, visible: layer.visible, locked: layer.locked === true, ...(layer.clipped ? { clipped: true } : {}), ...(layer.alphaLocked ? { alphaLocked: true } : {}), opacity: layer.opacity, pixels: Uint8ClampedArray.from(binary, char => char.charCodeAt(0)) };
  });
  validateGroups(layers);
  if (!ids.has(data.active)) throw new Error("The active layer is missing.");
  let origin: AssetOrigin | undefined;
  if (data.origin !== undefined) {
    const value = data.origin;
    if (!value || typeof value.project !== "string" || value.project.length > 4096 || typeof value.id !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(value.id) || typeof value.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.sha256)) throw new Error("Invalid artwork origin.");
    if (value.source !== undefined && (typeof value.source !== "string" || value.source.length > 4096)) throw new Error("Invalid artwork source.");
    origin = { project: value.project, id: value.id, sha256: value.sha256, ...(value.source ? { source: value.source } : {}) };
  }
  return { version: 1, width: data.width, height: data.height, name: data.name, active: data.active, layers, ...(origin ? { origin } : {}) };
}

export function mergeLayerDown(art: Artwork) {
  const index = art.layers.findIndex(layer => layer.id === art.active);
  const top = art.layers[index], below = art.layers[index - 1];
  if (!top || !below || top.group?.id !== below.group?.id || top.group?.hidden || top.group?.locked || !top.visible || !below.visible || top.locked || below.locked || top.alphaLocked || below.alphaLocked) throw new Error("Merge needs two visible, unlocked layers.");
  if (top.clipped && !below.clipped) {
    clipOnto(below.pixels, top);
    art.layers.splice(index, 1);
    art.active = below.id;
    return;
  }
  if (!top.clipped && (below.clipped || art.layers[index + 1]?.clipped)) {
    throw new Error("Merge the clipped details into their base first.");
  }
  const pixels = new Uint8ClampedArray(top.pixels.length);
  for (let i = 0; i < pixels.length; i += 4) {
    const a = top.pixels[i + 3]! / 255 * top.opacity, b = below.pixels[i + 3]! / 255 * below.opacity, alpha = a + b * (1 - a);
    if (!alpha) continue;
    for (let c = 0; c < 3; c++) pixels[i + c] = (top.pixels[i + c]! * a + below.pixels[i + c]! * b * (1 - a)) / alpha;
    pixels[i + 3] = alpha * 255;
  }
  art.layers.splice(index - 1, 2, { ...below, opacity: 1, pixels }); art.active = below.id;
}

export class PaintHistory {
  private undoStack: Artwork[] = [];
  private redoStack: Artwork[] = [];
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  reset() { this.undoStack = []; this.redoStack = []; }
  refreshOrigin(origin: AssetOrigin) {
    for (const art of [...this.undoStack, ...this.redoStack]) if (art.origin?.id === origin.id && art.origin.project === origin.project) art.origin = { ...origin };
  }
  push(before: Artwork) {
    this.undoStack.push(before); this.redoStack = [];
    let bytes = this.undoStack.reduce((total, art) => total + art.width * art.height * art.layers.length * 4, 0);
    while (this.undoStack.length > 1 && (bytes > 32 * 1024 * 1024 || this.undoStack.length > 40)) {
      const removed = this.undoStack.shift()!;
      bytes -= removed.width * removed.height * removed.layers.length * 4;
    }
  }
  undo(current: Artwork) { const previous = this.undoStack.pop(); if (previous) this.redoStack.push(current); return previous ?? current; }
  redo(current: Artwork) { const next = this.redoStack.pop(); if (next) this.undoStack.push(current); return next ?? current; }
}
