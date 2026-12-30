import { contains, currentLayer, type Artwork, type Box, type Color } from "../../paint-model.js";
import type { Mirrors, Plot } from "../paint-brush/brush-model.js";
import { ditherPixel } from "../paint-tone/tone-model.js";

interface Gradient {
  start: Color;
  end: Color;
  radial: boolean;
  dither: boolean;
}

function fold(value: number, size: number, origin: number) {
  const opposite = size - value - 1;
  return origin < size / 2 ? Math.min(value, opposite) : Math.max(value, opposite);
}

export function gradientStroke(art: Artwork, before: Artwork, clip: Box | undefined, mirrors: Mirrors,
    x0: number, y0: number, { start, end, radial, dither }: Gradient): Plot {
  const layer = currentLayer(art), pixels = layer.pixels, original = currentLayer(before).pixels;
  const area = clip ?? { x: 0, y: 0, width: art.width, height: art.height };
  return (x1, y1) => {
    const dx = x1 - x0, dy = y1 - y0, length2 = dx * dx + dy * dy;
    // Reset the live preview if the pointer returns to its starting pixel.
    if (!length2) { pixels.set(original); return; }
    for (let y = area.y; y < area.y + area.height; y++) {
      const py = mirrors.vertical ? fold(y, art.height, y0) : y;
      const v = py - y0;
      for (let x = area.x; x < area.x + area.width; x++) {
        const i = (y * art.width + x) * 4;
        if ((clip && !contains(clip, x, y)) || (layer.alphaLocked && !original[i + 3])) continue;
        const px = mirrors.horizontal ? fold(x, art.width, x0) : x;
        const u = px - x0;
        const distance = radial ? Math.sqrt((u * u + v * v) / length2) : (u * dx + v * dy) / length2;
        const t = Math.max(0, Math.min(1, distance));
        const mix = dither ? Number(ditherPixel(px, py, Math.round(t * 16), false)) : t;
        for (let c = 0; c < (layer.alphaLocked ? 3 : 4); c++) {
          pixels[i + c] = Math.round(start[c]! + (end[c]! - start[c]!) * mix);
        }
      }
    }
  };
}
