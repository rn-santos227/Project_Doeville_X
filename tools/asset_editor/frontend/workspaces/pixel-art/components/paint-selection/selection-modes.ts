import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { button, el } from "../../paint-dom.js";
import { ellipseSelection, type SelectionMode } from "./selection-geometry.js";
import type { Box } from "../../paint-model.js";

export function mountSelectionModes() {
  let mode: SelectionMode = "replace";
  const controls: HTMLButtonElement[] = [];
  function control(id: string, label: string, pressed: boolean) {
    const node = button("mode-" + id);
    setButtonIcon(node, node.dataset.icon!, label);
    attachTooltip(node, label);
    node.ariaPressed = String(pressed);
    node.onclick = () => { node.ariaPressed = String(node.ariaPressed !== "true"); };
    controls.push(node);
    return node;
  }
  const labels = { replace: "Replace selection", add: "Add to selection (Shift)", subtract: "Subtract from selection (Alt)", intersect: "Intersect selection (Shift + Alt)" };
  for (const id of Object.keys(labels) as SelectionMode[]) {
    const node = control(id, labels[id], mode === id);
    node.onclick = () => {
      button("mode-" + mode).ariaPressed = "false";
      mode = id;
      node.ariaPressed = "true";
    };
  }
  const ellipse = control("ellipse", "Elliptical selection", false);
  const contiguous = control("contiguous", "Select connected pixels only", true);
  return {
    render(tool: string, pending: boolean) {
      el("modes").hidden = !["select", "wand", "lasso", "polygon-lasso"].includes(tool);
      ellipse.hidden = tool !== "select";
      for (const node of controls) node.disabled = pending;
    },
    mode(event: PointerEvent): SelectionMode {
      if (event.altKey) return event.shiftKey ? "intersect" : "subtract";
      return event.shiftKey ? "add" : mode;
    },
    shape: (box: Box) => ellipse.ariaPressed === "true" ? ellipseSelection(box) : box,
    contiguous: () => contiguous.ariaPressed === "true"
  };
}
