import type { Artwork, Box } from "../../paint-model.js";

export function frameGrid(sheet: Artwork, box: Box) {
  const { width, height } = box;
  const columns = sheet.width / width, rows = sheet.height / height;
  if (![columns, rows].every(Number.isInteger) || columns * rows > 512 ||
      box.x % width || box.y % height) return [];
  return Array.from({ length: columns * rows }, (_, i) => ({
    x: i % columns * width, y: Math.floor(i / columns) * height, width, height
  }));
}

export function tintGhost(pixels: Uint8ClampedArray, previous: boolean) {
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const light = (pixels[i]! + pixels[i + 1]! + pixels[i + 2]!) / 6;
    pixels[i] = previous ? 170 + light : light;
    pixels[i + 1] = previous ? 42 + light : 125 + light;
    pixels[i + 2] = previous ? 64 + light : 180 + light;
  }
}

export function playbackFrame(elapsedMs: number, fps: number, count: number, loop: boolean) {
  const index = Math.floor(elapsedMs * fps / 1000);
  return { index: loop ? index % count : Math.min(index, count - 1), ended: !loop && index >= count };
}
