import { contains, currentLayer, type Artwork, type Box } from "../../paint-model.js";
import { sizeSelection } from "../paint-selection/selection-size.js";

function channels(hex: string) {
  if (!/^#[\da-f]{6}$/i.test(hex)) throw new Error("Enter a color like #b7ed9c.");
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, n >> 8 & 255, n & 255] as const;
}

export function effectLayers(art: Artwork, all: boolean) {
  const layers = (all ? art.layers : [currentLayer(art)]).filter(l => l.visible && !l.locked && !l.group?.hidden && !l.group?.locked);
  if (!layers.length) throw new Error("Choose a visible unlocked layer.");
  return layers;
}

export function replaceColor(art: Artwork, from: string, to: string, tolerance: number, all: boolean, selection?: Box) {
  if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 255) throw new Error("Use a tolerance from 0 to 255.");
  const [r, g, b] = channels(from), rgb = channels(to);
  const layers = effectLayers(art, all);

  let changed = 0;
  for (const { pixels } of layers) {
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3] || Math.abs(pixels[i]! - r) > tolerance || Math.abs(pixels[i + 1]! - g) > tolerance ||
          Math.abs(pixels[i + 2]! - b) > tolerance) continue;
      if (selection && !contains(selection, i / 4 % art.width, Math.floor(i / 4 / art.width))) continue;
      if (pixels[i] === rgb[0] && pixels[i + 1] === rgb[1] && pixels[i + 2] === rgb[2]) continue;
      pixels.set(rgb, i);
      changed++;
    }
  }
  return changed;
}

export function outline(art: Artwork, to: string, thickness: number, inside: boolean, selection?: Box, silhouette?: Uint8ClampedArray) {
  if (!Number.isInteger(thickness) || thickness < 1 || thickness > 32) throw new Error("Use 1–32 pixels for thickness.");
  const layer = currentLayer(art);
  if (layer.group?.locked || layer.group?.hidden || layer.locked || !layer.visible) throw new Error("Choose a visible unlocked layer.");
  if (layer.alphaLocked && !inside) throw new Error("Unlock alpha to add an outer outline.");
  const { width, height } = art, { pixels } = layer, rgb = channels(to);
  const mask = new Uint8Array(width * height);
  const source = silhouette ?? pixels;
  for (let i = 0; i < mask.length; i++) mask[i] = Number(!!source[i * 4 + 3]);
  const area = sizeSelection({ x: 0, y: 0, width, height, mask }, width, height, thickness, inside ? "shrink" : "grow");
  let changed = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!!mask[i] !== inside) continue;
    const x = i % width, y = Math.floor(i / width);
    if (!!(area && contains(area, x, y)) === inside || (selection && !contains(selection, x, y))) continue;
    const offset = i * 4;
    if (pixels[offset] === rgb[0] && pixels[offset + 1] === rgb[1] && pixels[offset + 2] === rgb[2] && pixels[offset + 3]) continue;
    pixels.set(rgb, offset);
    if (!inside) pixels[offset + 3] = 255;
    changed++;
  }
  return changed;
}
