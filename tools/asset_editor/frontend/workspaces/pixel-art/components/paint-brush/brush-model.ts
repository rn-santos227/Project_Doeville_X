import { wrapCoordinate, currentLayer, putPixel, type Artwork, type Box, type Color } from "../../paint-model.js";

export interface Mirrors { horizontal: boolean; vertical: boolean; wrap?: boolean }
export type Plot = (x: number, y: number) => void;

export function reflect({ width, height }: Artwork, mirrors: Mirrors, plot: Plot): Plot {
  if (mirrors.wrap) {
    const paint = plot;
    plot = (x, y) => paint(wrapCoordinate(x, width), wrapCoordinate(y, height));
  }
  if (!mirrors.horizontal && !mirrors.vertical) return plot;
  return (x, y) => {
    const mx = width - 1 - x, my = height - 1 - y;
    plot(x, y);
    if (mirrors.horizontal && mx !== x) plot(mx, y);
    if (mirrors.vertical && my !== y) {
      plot(x, my);
      if (mirrors.horizontal && mx !== x) plot(mx, my);
    }
  };
}

export function brush(art: Artwork, mirrors: Mirrors, color: Color, size: number, clip?: Box) {
  const pixels = currentLayer(art).pixels;
  const pixel = reflect(art, mirrors, (x, y) => putPixel(art, pixels, x, y, color, clip));
  return { pixel, stamp: squareStamp(size, pixel) };
}

export function squareStamp(size: number, pixel: Plot): Plot {
  const first = -Math.floor(size / 2);
  return size === 1 ? pixel : (x, y) => {
    for (let row = first; row < first + size; row++) {
      for (let col = first; col < first + size; col++) pixel(x + col, y + row);
    }
  };
}

// Keep the last dot provisional. Restore its exact previous RGBA on an L turn,
// including earlier passes of this same stroke and any reflected copies.
export function perfectPen(art: Artwork, mirrors: Mirrors, color: Color, clip?: Box): Plot {
  const pixels = currentLayer(art).pixels;
  const words = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.length / 4);
  const backup = new Map<number, number>();
  const dot = reflect(art, mirrors, (x, y) => {
    const i = y * art.width + x;
    backup.set(i, words[i]!);
    putPixel(art, pixels, x, y, color, clip);
  });
  let ax = NaN, ay = NaN, bx = NaN, by = NaN;
  return (x, y) => {
    if (x === bx && y === by) return;
    if (Math.abs(ax - x) === 1 && Math.abs(ay - y) === 1 &&
        ((ax === bx && by === y) || (ay === by && bx === x))) {
      for (const [i, value] of backup) words[i] = value;
    } else {
      ax = bx; ay = by;
    }
    backup.clear();
    dot(x, y);
    bx = x; by = y;
  };
}
