import { checkSize, type Artwork } from "../../../pixel-art/paint-model.js";
import { dimensions, type Layout } from "./layout.js";

export function repack(sheet: Artwork, layout: Layout): Artwork {
  const { w, h, order } = layout;
  if (sheet.width !== layout.width || sheet.height !== layout.height) throw new Error("Reopen the changed sheet.");
  const { width, height } = dimensions(layout);
  checkSize(width, height, sheet.layers.length);
  const layers = sheet.layers.map(layer => {
    const pixels = new Uint8ClampedArray(width * height * 4);
    order.forEach((value, i) => {
      if (value === null) return;
      const from = value < 0 ? -value - 1 : value;
      const start = Math.floor(from * w / sheet.width) * h * sheet.width + from * w % sheet.width;
      const dest = Math.floor(i * w / width) * h * width + i * w % width;
      for (let row = 0; row < h; row++) {
        const offset = (start + row * sheet.width) * 4;
        pixels.set(layer.pixels.subarray(offset, offset + w * 4), (dest + row * width) * 4);
      }
    });
    return { ...layer, pixels };
  });
  return { ...sheet, width, height, layers };
}
