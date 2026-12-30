import { operation } from "./components/paint-layers/blend-model.js";
import { compositeLayers } from "./components/paint-layers/clipping.js";
import type { Artwork } from "./paint-model.js";

export function createRenderer() {
  const scratch = document.createElement("canvas"), scratchContext = scratch.getContext("2d")!;
  return function draw(source: Artwork, target: HTMLCanvasElement) {
    const ctx = target.getContext("2d")!;
    if (target.width !== source.width || target.height !== source.height) {
      target.width = scratch.width = source.width;
      target.height = scratch.height = source.height;
    }
    if (scratch.width !== source.width || scratch.height !== source.height) { scratch.width = source.width; scratch.height = source.height; }
    ctx.clearRect(0, 0, source.width, source.height);
    for (const layer of compositeLayers(source.layers)) {
      scratchContext.putImageData(new ImageData(layer.pixels, source.width, source.height), 0, 0);
      ctx.globalAlpha = layer.opacity;
      ctx.globalCompositeOperation = operation(layer.blend);
      ctx.drawImage(scratch, 0, 0);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }
}
