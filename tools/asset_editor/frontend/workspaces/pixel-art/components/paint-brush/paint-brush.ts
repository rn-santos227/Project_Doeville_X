import { createIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el, input } from "../../paint-dom.js";
import type { Tool } from "../paint-tools/paint-tools.js";

const drawing: Tool[] = ["gradient", "stamp", "pen", "dither", "shade", "eraser", "spray", "bucket", "line", "curve", "rectangle", "ellipse", "polygon"];

export function mountBrushModes(refresh: () => void, busy: () => boolean) {
  const horizontal = button("mirror-x"), vertical = button("mirror-y"), perfect = button("perfect");
  const modes = [horizontal, vertical, perfect];
  const size = input("size");
  for (const toggle of modes) {
    toggle.prepend(createIcon(toggle.dataset.icon!));
    toggle.onclick = () => {
      if (busy()) return;
      toggle.ariaPressed = String(toggle.ariaPressed !== "true");
      if (toggle === perfect && perfect.ariaPressed === "true") size.value = "1";
      refresh();
    };
  }
  size.addEventListener("input", () => {
    if (size.valueAsNumber > 1) perfect.ariaPressed = "false";
  });
  return {
    mirrors: () => ({ horizontal: horizontal.ariaPressed === "true", vertical: vertical.ariaPressed === "true" }),
    perfect: () => perfect.ariaPressed === "true",
    render(tool: Tool, pending: boolean) {
      el("brush-modes").hidden = !drawing.includes(tool);
      perfect.hidden = tool !== "pen";
      for (const mode of modes) mode.disabled = pending;
    },
    guides(tool: Tool, width: number, height: number) {
      const axis = el("mirror-guides");
      const x = drawing.includes(tool) && horizontal.ariaPressed === "true";
      const y = drawing.includes(tool) && vertical.ariaPressed === "true";
      axis.setAttribute("d", (x ? "M " + width / 2 + " 0 V " + height : "") +
        (y ? " M 0 " + height / 2 + " H " + width : ""));
    }
  };
}
