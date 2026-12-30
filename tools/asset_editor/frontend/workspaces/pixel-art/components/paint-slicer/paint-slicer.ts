import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el, input } from "../../paint-dom.js";
import type { Box } from "../../paint-model.js";

interface Options { slice(): Box | undefined; clear(): void; changed(): void; attempt(action: () => void): void; export(box: Box): void; extract(box: Box): void; }
export function mountPaintSlicer(options: Options) {
  function cellSize(): [number, number] {
    return [Math.max(1, Math.min(2048, Math.floor(Number(input("cell-width").value) || 16))), Math.max(1, Math.min(2048, Math.floor(Number(input("cell-height").value) || 16)))];
  }
  for (const id of ["cell-width", "cell-height"]) input(id).addEventListener("change", () => options.attempt(() => {
    const [width, height] = cellSize(); input("cell-width").value = String(width); input("cell-height").value = String(height); options.clear(); options.changed();
  }));
  setButtonIcon(button("slice-export"), "download", "Export Selected Cell").addEventListener("click", () => options.attempt(() => { const box = options.slice(); if (box) options.export(box); }));
  setButtonIcon(button("slice-extract"), "scissors", "Extract Cell to Canvas").addEventListener("click", () => options.attempt(() => { const box = options.slice(); if (box) options.extract(box); }));
  return {
    cellSize,
    render() {
      const box = options.slice();
      button("slice-export").disabled = button("slice-extract").disabled = !box;
      el("cell-info").hidden = !box;
      el("cell-info").textContent = box ? `Cell at ${box.x}, ${box.y} · ${box.width} × ${box.height}` : "";
    },
  };
}
