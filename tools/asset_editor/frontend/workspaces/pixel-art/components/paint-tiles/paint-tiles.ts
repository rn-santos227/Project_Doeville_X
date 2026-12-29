import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el } from "../../paint-dom.js";

export function mountTiles(source: HTMLCanvasElement, busy: () => boolean) {
  const wrap = setButtonIcon(button("wrap"), "repeat", "Wrap edges");
  const tiled = setButtonIcon(button("tiled"), "grid-3x3", "Tiled preview");
  attachTooltip(wrap, "Continue strokes and fills across opposite edges of the canvas.");
  attachTooltip(tiled, "Show a live 3 by 3 repeat above Layers to check for seams.");
  const preview = el<HTMLCanvasElement>("tile-preview");
  const ctx = preview.getContext("2d")!;
  function render() {
    if (preview.hidden) return;
    const scale = Math.min(16, 192 / Math.max(source.width, source.height));
    const w = Math.max(1, Math.round(source.width * scale));
    const h = Math.max(1, Math.round(source.height * scale));
    if (preview.width !== w * 3) preview.width = w * 3;
    if (preview.height !== h * 3) preview.height = h * 3;
    ctx.clearRect(0, 0, preview.width, preview.height);
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 3; x++) ctx.drawImage(source, x * w, y * h, w, h);
    }
  }
  wrap.onclick = () => {
    if (!busy()) wrap.ariaPressed = String(wrap.ariaPressed !== "true");
  };
  tiled.onclick = () => {
    preview.hidden = !preview.hidden;
    tiled.ariaPressed = String(!preview.hidden);
    if (!preview.hidden) {
      preview.parentElement!.scrollTop = 0;
      render();
    }
  };
  return { render, wrapping: () => wrap.ariaPressed === "true" };
}
