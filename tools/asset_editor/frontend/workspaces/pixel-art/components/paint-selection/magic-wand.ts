import { currentLayer } from "../../paint-model.js";
import type { Artwork, Box } from "../../paint-model.js";
import { selectionFromMask } from "./selection-geometry.js";

export function magicWand(art: Artwork, x: number, y: number, tolerance = 0, contiguous = true): Box | undefined {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= art.width || y >= art.height) return;
  const pixels = currentLayer(art).pixels, seed = y * art.width + x, start = seed * 4;
  const limit = Math.max(0, Math.min(255, Number.isFinite(tolerance) ? tolerance : 0));
  // Compare visible color and alpha; invisible RGB values do not split transparent areas.
  const alpha = pixels[start + 3]!, target = [0, 1, 2].map(c => pixels[start + c]! * alpha / 255);
  const matches = (index: number) => {
    const i = index * 4, a = pixels[i + 3]!;
    return Math.abs(a - alpha) <= limit && target.every((value, c) => Math.abs(pixels[i + c]! * a / 255 - value) <= limit);
  };
  const mask = new Uint8Array(art.width * art.height);
  if (!contiguous) {
    for (let i = 0; i < mask.length; i++) if (matches(i)) mask[i] = 1;
  } else {
    const queue = new Int32Array(mask.length); let head = 0, tail = 1;
    queue[0] = seed; mask[seed] = 1;
    const visit = (index: number) => { if (!mask[index] && matches(index)) { mask[index] = 1; queue[tail++] = index; } };
    while (head < tail) {
      const index = queue[head++]!, col = index % art.width;
      if (col) visit(index - 1);
      if (col + 1 < art.width) visit(index + 1);
      if (index >= art.width) visit(index - art.width);
      if (index + art.width < mask.length) visit(index + art.width);
    }
  }
  return selectionFromMask({ x: 0, y: 0, width: art.width, height: art.height }, mask);
}
