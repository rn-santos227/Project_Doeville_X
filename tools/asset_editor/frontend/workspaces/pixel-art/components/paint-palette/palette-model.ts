import { maxColors, validatePalette, type Palette } from "./palettes.js";
import { contains, currentLayer, type Artwork, type Box } from "../../paint-model.js";

const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
const rgb = (p: Uint8ClampedArray, i: number) => p[i]! * 65536 + p[i + 1]! * 256 + p[i + 2]!;
const number = (s: string) => parseInt(s.slice(1), 16);

export function extractColors(pixels: Uint8ClampedArray) {
  const counts = new Map<number, number>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const color = rgb(pixels, i);
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  if (!counts.size) throw new Error("No visible pixels to extract.");
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!).slice(0, maxColors).map(hex);
}

export function ramp(start: string, end: string, steps: number) {
  if (!Number.isInteger(steps) || steps < 2 || steps > 32) throw new Error("Use 2–32 ramp steps.");
  const a = number(start), b = number(end);
  return Array.from({ length: steps }, (_, i) => {
    const t = i / (steps - 1);
    const channel = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
    return hex(channel(16) * 65536 + channel(8) * 256 + channel(0));
  });
}

export function parsePalette(text: string, name: string): Palette {
  const raw = text.trim();
  if (/^[{\[]/.test(raw)) {
    const data = JSON.parse(raw);
    return validatePalette(Array.isArray(data) ? { colors: data, name } : data);
  }
  const colors: string[] = [];
  const gpl = raw.startsWith("GIMP Palette");
  for (const line of raw.split(/\r?\n/).map(s => s.trim())) {
    if (!line) continue;
    if (gpl) {
      if (line.startsWith("Name:")) { name = line.slice(5).trim(); continue; }
      if (/^(GIMP Palette|Columns:|#)/.test(line)) continue;
      const [r, g, b] = line.split(/\s+/);
      if (![r, g, b].every(n => n && /^\d+$/.test(n) && Number(n) <= 255)) throw new Error("Invalid GIMP color.");
      colors.push(hex(Number(r) * 65536 + Number(g) * 256 + Number(b)));
    } else colors.push(line.startsWith("#") ? line : "#" + line);
  }
  return validatePalette({ name, colors });
}

export function swapColors(art: Artwork, source: string[], target: string[], selection?: Box) {
  if (!source.length || source.length !== target.length || new Set(source).size !== source.length)
    throw new Error("Use matching palette sizes and unique source colors.");
  const layer = currentLayer(art);
  if (layer.group?.locked || layer.group?.hidden || layer.locked || !layer.visible) throw new Error("Select a visible unlocked layer first.");
  const map = new Map(source.map((s, i) => [number(s), number(target[i]!)]));
  const pixels = layer.pixels;
  let changed = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3] || (selection && !contains(selection, i / 4 % art.width, Math.floor(i / 4 / art.width)))) continue;
    const color = rgb(pixels, i), next = map.get(color);
    if (next === undefined || color === next) continue;
    pixels[i] = next >> 16;
    pixels[i + 1] = (next >> 8) & 255;
    pixels[i + 2] = next & 255;
    changed++;
  }
  if (!changed) throw new Error("No matching pixels would change on the active layer.");
  return changed;
}
