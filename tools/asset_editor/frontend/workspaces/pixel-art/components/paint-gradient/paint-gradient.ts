import { createIcon, setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { button, el, input } from "../../paint-dom.js";
import type { Color } from "../../paint-model.js";

export function mountGradient() {
  const start = input("gradient-start"), end = input("gradient-end");
  const linear = button("gradient-linear"), radial = button("gradient-radial"), dither = button("gradient-dither");
  function mode(node: HTMLButtonElement, icon: string, tip: string) {
    node.prepend(createIcon(icon));
    attachTooltip(node, tip);
  }
  mode(linear, "move-right", "Drag from the first color to the last across the layer or selection.");
  mode(radial, "target", "Drag from the center to set the radius.");
  mode(dither, "grid-3x3", "Blend with a repeating pattern of the two endpoint colors.");
  for (const node of [linear, radial]) node.onclick = () => {
    linear.ariaPressed = String(node === linear);
    radial.ariaPressed = String(node === radial);
  };
  dither.onclick = () => { dither.ariaPressed = String(dither.ariaPressed !== "true"); };
  function sync() { start.value = input("color").value; }
  function setStart() {
    input("color").value = start.value;
    input("color").dispatchEvent(new Event("input"));
  }
  start.oninput = setStart;
  const swap = setButtonIcon(button("gradient-swap"), "arrow-left-right", "Swap gradient colors");
  swap.onclick = () => {
    const first = start.value;
    start.value = end.value;
    end.value = first;
    setStart();
  };
  return {
    sync,
    render(active: boolean) {
      el("gradient-options").hidden = !active;
      if (active) sync();
    },
    options(color: Color) {
      const rgb = parseInt(end.value.slice(1), 16);
      const second: Color = [rgb >> 16, (rgb >> 8) & 255, rgb & 255, color[3]];
      return { start: color, end: second, radial: radial.ariaPressed === "true", dither: dither.ariaPressed === "true" };
    }
  };
}
