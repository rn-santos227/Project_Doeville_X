import { copyPixels, currentLayer, putPixel, type Artwork, type Box, type Color } from "../../paint-model.js";
import { reflect, type Mirrors, type Plot } from "../paint-brush/brush-model.js";

export interface Stamp { spacing?: number; tint?: boolean; name: string; width: number; height: number; pixels: Uint8ClampedArray }

export function captureStamp(art: Artwork, box: Box, name: string): Stamp {
  if (box.width > 128 || box.height > 128) throw new Error("Select up to 128 × 128 pixels for a brush.");
  const { width, height, pixels } = copyPixels(art, box);
  if (!pixels.some((v, i) => i % 4 === 3 && v)) throw new Error("Select painted pixels on the active layer.");
  return { name, width, height, pixels };
}

export function stampBrush(art: Artwork, mirrors: Mirrors, clip: Box | undefined, stamp: Stamp, spacing: number, tint?: Color): Plot {
  const target = currentLayer(art).pixels;
  const dots: [number, number, Color][] = [];
  const { width, height, pixels } = stamp;
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3]!;
    if (!alpha) continue;
    const color: Color = tint ? [tint[0], tint[1], tint[2], Math.round(alpha * tint[3] / 255)] :
      [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!, alpha];
    if (color[3]) dots.push([i / 4 % width - Math.floor(width / 2), Math.floor(i / 4 / width) - Math.floor(height / 2), color]);
  }
  let ink: Color;
  const pixel = reflect(art, mirrors, (x, y) => putPixel(art, target, x, y, ink, clip));
  // Line segments share their endpoint. Count each traversed pixel just once.
  let lastX = NaN, lastY = NaN, step = 0;
  return (x, y) => {
    if (x === lastX && y === lastY) return;
    lastX = x; lastY = y;
    if (step++ % spacing) return;
    for (const [dx, dy, color] of dots) {
      ink = color;
      pixel(x + dx, y + dy);
    }
  };
}

export function encodeStamps(items: Stamp[]) {
  return JSON.stringify(items.map(item => {
    let raw = "";
    for (const byte of item.pixels) raw += String.fromCharCode(byte);
    return { ...item, pixels: btoa(raw) };
  }));
}

export function decodeStamps(raw: string): Stamp[] {
  const items = JSON.parse(raw);
  if (!Array.isArray(items) || items.length > 16) throw new Error("Invalid brush library.");
  return items.map(({ name, width, height, pixels, spacing, tint }) => {
    if (typeof name !== "string" || !name.trim() || name.length > 48 ||
        ![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 128) ||
        typeof pixels !== "string" || pixels.length !== 4 * Math.ceil(width * height * 4 / 3)) throw new Error("Invalid brush.");
    const gap = Number.isInteger(spacing) && spacing >= 1 && spacing <= 256 ? spacing : Math.max(width, height);
    const data = atob(pixels);
    if (data.length !== width * height * 4) throw new Error("Invalid brush pixels.");
    return { name, width, height, spacing: gap, tint: tint === true, pixels: Uint8ClampedArray.from(data, c => c.charCodeAt(0)) };
  });
}
