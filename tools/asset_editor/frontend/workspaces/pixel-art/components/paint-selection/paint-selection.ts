import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el } from "../../paint-dom.js";
import { checkSize, copyPixels, currentLayer, MAX_LAYERS, MAX_PIXELS, newLayer, pastePixels } from "../../paint-model.js";
import type { Artwork, Box, PixelRegion } from "../../paint-model.js";

interface Options {
  artwork(): Artwork; selection(): Box | undefined;
  attempt(action: () => void): void; edit(action: () => void): void;
  pasted(box: Box): void;
}
export function mountPaintSelection(options: Options) {
  let clipboard: { region: PixelRegion; x: number; y: number; name: string; opacity: number } | undefined;
  setButtonIcon(button("copy"), "copy", "Copy Selected Pixels (Ctrl/Cmd C)").addEventListener("click", () => options.attempt(() => {
    const box = options.selection(); if (!box) return;
    const art = options.artwork(), layer = currentLayer(art);
    clipboard = { region: copyPixels(art, box), x: box.x, y: box.y, name: layer.name, opacity: layer.opacity };
    el("selection-info").textContent = `Copied ${box.width} × ${box.height} pixels`; render();
  }));
  setButtonIcon(button("paste"), "clipboard-paste", "Paste as New Layer (Ctrl/Cmd V)").addEventListener("click", () => options.edit(() => {
    if (!clipboard) return;
    const art = options.artwork(), { region } = clipboard;
    checkSize(art.width, art.height, art.layers.length + 1);
    const layer = newLayer(art.width, art.height, `${clipboard.name.slice(0, 88)} pasted`);
    layer.opacity = clipboard.opacity;
    const index = art.layers.findIndex(item => item.id === art.active);
    art.layers.splice(index + 1, 0, layer); art.active = layer.id;
    const x = Math.max(0, Math.min(clipboard.x, art.width - region.width)), y = Math.max(0, Math.min(clipboard.y, art.height - region.height));
    pastePixels(art, region, x, y);
    options.pasted({ x, y, width: Math.min(region.width, art.width), height: Math.min(region.height, art.height) });
    el("selection-info").textContent = "Pasted on a new layer · drag with Move";
  }));
  function render() {
    button("copy").disabled = !options.selection();
    const art = options.artwork();
    button("paste").disabled = !clipboard || art.layers.length >= MAX_LAYERS || art.width * art.height * (art.layers.length + 1) > MAX_PIXELS;
  }
  return { render, clearMessage() { el("selection-info").textContent = ""; } };
}
