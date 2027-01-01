import type { Layer } from "../../paint-model.js";

export const blendModes = ["normal", "multiply", "screen", "overlay", "additive"] as const;
export type BlendMode = typeof blendModes[number];

export function readBlend(value: unknown): BlendMode {
  if (value === undefined) return "normal";
  if (!blendModes.includes(value as BlendMode)) throw new Error("Invalid layer blend mode.");
  return value as BlendMode;
}

export function operation(mode: BlendMode = "normal"): GlobalCompositeOperation {
  return mode === "normal" ? "source-over" : mode === "additive" ? "lighter" : mode;
}

export function blendChannel(base: number, paint: number, mode: BlendMode = "normal") {
  switch (mode) {
    case "multiply": return base * paint / 255;
    case "screen": return 255 - (255 - base) * (255 - paint) / 255;
    case "overlay": return base < 128 ? 2 * base * paint / 255 : 255 - 2 * (255 - base) * (255 - paint) / 255;
    case "additive": return Math.min(255, base + paint);
    default: return paint;
  }
}

// A clipped detail can always be baked into its base. Other non-normal blends
// need an isolated pair, since a backdrop farther down could change the result.
export function needsBackdrop(layers: Layer[], index: number) {
  const top = layers[index], below = layers[index - 1];
  if (!top || !below || (top.clipped && !below.clipped)) return false;
  return index > 1 && [top, below].some(layer => (layer.blend ?? "normal") !== "normal");
}

export function mergePixels(top: Layer, below: Layer) {
  const pixels = new Uint8ClampedArray(top.pixels.length);
  const additive = top.blend === "additive";
  for (let i = 0; i < pixels.length; i += 4) {
    const a = top.pixels[i + 3]! / 255 * top.opacity, b = below.pixels[i + 3]! / 255 * below.opacity;
    const alpha = additive ? Math.min(1, a + b) : a + b * (1 - a);
    if (!alpha) continue;
    for (let j = i; j < i + 3; j++) {
      const paint = top.pixels[j]!, base = below.pixels[j]!;
      const mixed = additive ? paint * a + base * b :
        paint * a * (1 - b) + blendChannel(base, paint, top.blend) * a * b + base * b * (1 - a);
      pixels[j] = mixed / alpha;
    }
    pixels[i + 3] = alpha * 255;
  }
  return pixels;
}
