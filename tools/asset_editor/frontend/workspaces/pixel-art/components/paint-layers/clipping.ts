import { blendChannel } from "./blend-model.js";
import type { Layer } from "../../paint-model.js";

// Source-atop in straight RGBA. The base supplies all coverage, including
// translucent edges. Apply its layer opacity once, after the stack is complete.
export function clipOnto(pixels: Uint8ClampedArray, detail: Layer) {
  if (detail.group?.hidden || !detail.visible || !detail.opacity) return;
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3] || !detail.pixels[i + 3]) continue;
    const amount = detail.pixels[i + 3]! / 255 * detail.opacity;
    for (let c = i; c < i + 3; c++) {
      const base = pixels[c]!, paint = detail.pixels[c]!;
      pixels[c] = detail.blend === "additive" ? base + paint * amount :
        base + (blendChannel(base, paint, detail.blend) - base) * amount;
    }
  }
}

export function* compositeLayers(layers: Layer[]) {
  for (let i = 0; i < layers.length; i++) {
    const base = layers[i]!;
    if (base.group?.hidden || base.clipped || !base.visible || !base.opacity) continue;
    const pixels = base.pixels.slice();
    while (layers[i + 1]?.clipped) clipOnto(pixels, layers[++i]!);
    yield { pixels, opacity: base.opacity, blend: base.blend };
  }
}

export function normalizeBase(layers: Layer[]) {
  if (layers[0]?.clipped) delete layers[0].clipped;
}
