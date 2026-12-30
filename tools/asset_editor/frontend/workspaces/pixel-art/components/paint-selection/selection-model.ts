import { checkSize, clearPixels, copyPixels, currentLayer, newLayer, pastePixels } from "../../paint-model.js";
import { selectionFromMask } from "./selection-geometry.js";
import type { Artwork, Box, PixelRegion } from "../../paint-model.js";

export interface SelectionClipboard { region: PixelRegion; x: number; y: number; name: string; opacity: number; }
export function copySelection(art: Artwork, box: Box): SelectionClipboard {
  const layer = currentLayer(art);
  return { region: copyPixels(art, box), x: box.x, y: box.y, name: layer.name, opacity: layer.opacity };
}
export function cutSelection(art: Artwork, box: Box): SelectionClipboard {
  const layer = currentLayer(art);
  if (layer.group?.locked || layer.group?.hidden || layer.locked || !layer.visible) throw new Error("Cut needs a visible, unlocked layer.");
  const copied = copySelection(art, box);
  clearPixels(art, box);
  return copied;
}
export function pasteSelection(art: Artwork, copied: SelectionClipboard, suffix = "pasted"): Box | undefined {
  checkSize(art.width, art.height, art.layers.length + 1);
  const layer = newLayer(art.width, art.height, `${copied.name.slice(0, 88)} ${suffix}`);
  const group = currentLayer(art).group;
  if (group?.locked || group?.hidden) throw new Error("Choose a visible unlocked group before pasting.");
  if (group) layer.group = group;
  layer.opacity = copied.opacity;
  const index = art.layers.findIndex(item => item.id === art.active);
  art.layers.splice(index + 1, 0, layer); art.active = layer.id;
  const { region } = copied;
  const x = Math.max(0, Math.min(copied.x, art.width - region.width)), y = Math.max(0, Math.min(copied.y, art.height - region.height));
  pastePixels(art, region, x, y);
  const box = { x, y, width: Math.min(region.width, art.width), height: Math.min(region.height, art.height) };
  if (!region.mask) return box;
  const mask = new Uint8Array(box.width * box.height);
  for (let row = 0; row < box.height; row++) mask.set(region.mask.subarray(row * region.width, row * region.width + box.width), row * box.width);
  return selectionFromMask(box, mask);
}
