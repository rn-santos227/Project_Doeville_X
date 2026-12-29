import { createIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el, input } from "../../paint-dom.js";
import type { Artwork, Box, Color } from "../../paint-model.js";
import type { Mirrors } from "../paint-brush/brush-model.js";
import type { Tool } from "../paint-tools/paint-tools.js";
import { ditherBrush, ditherPixel, shadeBrush } from "./tone-model.js";

export function mountTone() {
  const reverse = button("reverse-pattern"), two = button("two-colors");
  const light = button("lighten"), dark = button("darken");
  const density = el<HTMLSelectElement>("density"), second = input("second-color"), strength = input("strength");
  const ctx = el<HTMLCanvasElement>("pattern").getContext("2d")!;
  const pressed = (b: HTMLButtonElement) => b.ariaPressed === "true";
  const amount = () => Math.max(1, Math.min(100, Math.round(strength.valueAsNumber || 1)));
  function preview() {
    second.hidden = !pressed(two);
    ctx.clearRect(0, 0, 8, 8);
    ctx.globalAlpha = Number(input("alpha").value) / 255;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const front = ditherPixel(x, y, Number(density.value), pressed(reverse));
      if (!front && !pressed(two)) continue;
      ctx.fillStyle = front ? input("color").value : second.value;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  strength.onchange = () => { strength.value = String(amount()); };
  density.onchange = second.oninput = preview;
  for (const b of [reverse, two, light, dark]) {
    b.prepend(createIcon(b.dataset.icon!));
    b.onclick = () => {
      if (b === light || b === dark) {
        light.ariaPressed = String(b === light);
        dark.ariaPressed = String(b === dark);
      } else {
        b.ariaPressed = String(!pressed(b));
        preview();
      }
    };
  }
  return {
    preview,
    render(tool: Tool) {
      el("dither-options").hidden = tool !== "dither";
      el("shade-options").hidden = tool !== "shade";
      if (tool === "dither") preview();
    },
    stamp(tool: "shade" | "dither", art: Artwork, before: Artwork, mirrors: Mirrors,
        size: number, clip: Box | undefined, color: Color, shift: boolean) {
      if (tool === "shade") return shadeBrush(art, before, mirrors, size, clip, pressed(light) !== shift, amount());
      const n = parseInt(second.value.slice(1), 16);
      return ditherBrush(art, mirrors, size, clip, color, Number(density.value), pressed(reverse) !== shift,
        pressed(two) ? [n >> 16, n >> 8 & 255, n & 255, color[3]] : undefined);
    }
  };
}
