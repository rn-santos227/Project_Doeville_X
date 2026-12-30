import { contains, type Artwork, type Box } from "../../paint-model.js";
import { effectLayers } from "./effects-model.js";

export interface Adjustments { hue: number; saturation: number; brightness: number; contrast: number }

export function adjustColors(art: Artwork, settings: Adjustments, all: boolean, selection?: Box) {
  const layers = effectLayers(art, all);
  const { hue, saturation, brightness, contrast } = settings;
  if (!hue && !saturation && !brightness && !contrast) return 0;
  const gain = 1 + contrast / 100;
  const slope = (1 - Math.abs(brightness) / 100) * gain;
  const offset = (Math.max(0, brightness) * 2.55 - 127.5) * gain + 127.5;
  const channel = (value: number) => Math.round(Math.max(0, Math.min(255, value * slope + offset)));
  let changed = 0;
  for (const { pixels } of layers) {
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3] || (selection && !contains(selection, i / 4 % art.width, Math.floor(i / 4 / art.width)))) continue;
      const r = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!;
      let red = r, green = g, blue = b;
      if (hue || saturation) {
        const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
        if (delta) {
          // HSL hue in six sectors. Keep lightness fixed and leave neutral grays neutral.
          const sector = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
          const h = (sector + hue / 60 + 6) % 6;
          const light = (max + min) / 2;
          const limit = 255 - Math.abs(2 * light - 255);
          const chroma = delta + (saturation < 0 ? delta : limit - delta) * saturation / 100;
          const low = light - chroma / 2;
          red = low + chroma * Math.max(0, Math.min(1, Math.abs(h - 3) - 1));
          green = low + chroma * Math.max(0, Math.min(1, 2 - Math.abs(h - 2)));
          blue = low + chroma * Math.max(0, Math.min(1, 2 - Math.abs(h - 4)));
        }
      }
      pixels[i] = channel(red);
      pixels[i + 1] = channel(green);
      pixels[i + 2] = channel(blue);
      if (pixels[i] !== r || pixels[i + 1] !== g || pixels[i + 2] !== b) changed++;
    }
  }
  return changed;
}
