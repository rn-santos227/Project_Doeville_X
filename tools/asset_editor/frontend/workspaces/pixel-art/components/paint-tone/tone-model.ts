import { wrapCoordinate, contains, currentLayer, putPixel, type Artwork, type Box, type Color } from "../../paint-model.js";
import { reflect, squareStamp, type Mirrors, type Plot } from "../paint-brush/brush-model.js";

// A 4 x 4 Bayer tile keeps density changes nested and gives a checkerboard at 50%.
const threshold = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function ditherPixel(x: number, y: number, levels: number, reverse: boolean) {
  const rank = threshold[(y & 3) * 4 + (x & 3)]!;
  return (reverse ? 15 - rank : rank) < levels;
}

export function ditherBrush(art: Artwork, mirrors: Mirrors, size: number, clip: Box | undefined,
    color: Color, levels: number, reverse: boolean, second?: Color) {
  const pixels = currentLayer(art).pixels;
  const plot = (ink: Color) => reflect(art, mirrors, (x, y) => putPixel(art, pixels, x, y, ink, clip));
  const foreground = plot(color), background = second && plot(second);
  return squareStamp(size, (x, y) => {
    if (mirrors.wrap) {
      x = wrapCoordinate(x, art.width);
      y = wrapCoordinate(y, art.height);
    }
    // Use one pattern phase on both sides, even when the stamp crosses an axis.
    const px = mirrors.horizontal ? Math.min(x, art.width - x - 1) : x;
    const py = mirrors.vertical ? Math.min(y, art.height - y - 1) : y;
    if (ditherPixel(px, py, levels, reverse)) foreground(x, y);
    else background?.(x, y);
  });
}

export function shadeBrush(art: Artwork, before: Artwork, mirrors: Mirrors, size: number,
    clip: Box | undefined, lighten: boolean, percent: number): Plot {
  const pixels = currentLayer(art).pixels, original = currentLayer(before).pixels;
  const amount = Math.max(1, Math.min(100, percent)) / 100;
  const target = lighten ? 255 : 0;
  return squareStamp(size, reflect(art, mirrors, (x, y) => {
    if (x < 0 || y < 0 || x >= art.width || y >= art.height || (clip && !contains(clip, x, y))) return;
    const offset = (y * art.width + x) * 4;
    if (!original[offset + 3]) return;
    for (let i = offset; i < offset + 3; i++) {
      const channel = original[i]!;
      pixels[i] = Math.round(channel + (target - channel) * amount);
    }
  }));
}
