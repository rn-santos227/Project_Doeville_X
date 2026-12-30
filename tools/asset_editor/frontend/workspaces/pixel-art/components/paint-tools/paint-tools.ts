import { createButton } from "../../../../components/ui-button/ui-button.component.js";
import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el, input } from "../../paint-dom.js";
import type { Color } from "../../paint-model.js";

export type Tool = "gradient" | "stamp" | "pen" | "dither" | "shade" | "spray" | "eraser" | "bucket" | "eyedropper" | "line" | "rectangle" | "ellipse" | "select" | "move" | "slice" | "hand" | "wand" | "curve" | "polygon" | "lasso" | "polygon-lasso";
export const tools: [Tool, string, string, string][] = [["pen", "Pen", "B", "pencil"], ["gradient", "Gradient", "M", "blend"], ["stamp", "Custom Brush", "U", "stamp"], ["spray", "Spray", "A", "spray-can"], ["dither", "Dither", "D", "grid-3x3"], ["shade", "Shade", "T", "sun-moon"], ["eraser", "Eraser", "E", "eraser"], ["bucket", "Bucket", "G", "paint-bucket"], ["eyedropper", "Pick Color", "I", "pipette"], ["line", "Line", "L", "minus"], ["curve", "Curve", "Q", "spline"], ["polygon", "Polygon", "P", "pentagon"], ["rectangle", "Rectangle", "R", "square"], ["ellipse", "Ellipse", "O", "circle"], ["select", "Select", "S", "square-dashed"], ["lasso", "Lasso", "F", "lasso"], ["polygon-lasso", "Polygonal Lasso", "K", "lasso-select"], ["wand", "Magic Wand", "W", "wand-sparkles"], ["move", "Move", "V", "move"], ["slice", "Slice", "C", "scissors"], ["hand", "Hand", "H", "hand"]];

export function mountPaintTools(onTool: (tool: Tool) => void, colorChanged?: () => void) {
  function setColor(hex: string, alpha = Number(input("alpha").value)) {
    input("color").value = hex; input("hex").value = hex; input("hex").setCustomValidity("");
    input("alpha").value = String(alpha); colorChanged?.(); el("alpha-value").textContent = `${Math.round(alpha / 255 * 100)}%`;
  }
  for (const [id, label, shortcut, icon] of tools) {
    const node = setButtonIcon(createButton(), icon, `${label} (${shortcut})`);
    node.dataset.paintTool = id; node.addEventListener("click", () => onTool(id)); el("tools").append(node);
  }
  input("color").addEventListener("input", () => setColor(input("color").value));
  input("hex").addEventListener("change", () => {
    if (/^#[0-9a-f]{6}$/i.test(input("hex").value)) setColor(input("hex").value);
    else { input("hex").setCustomValidity("Enter a color like #b7ed9c."); input("hex").reportValidity(); }
  });
  input("hex").addEventListener("input", () => input("hex").setCustomValidity(""));
  input("alpha").addEventListener("input", () => setColor(input("color").value));
  for (const [id, icon, label] of [["add-color", "plus", "Keep Color"], ["undo", "undo-2", "Undo (Ctrl/Cmd Z)"], ["redo", "redo-2", "Redo (Ctrl/Cmd Shift Z)"], ["fit", "maximize", "Fit Canvas"], ["deselect", "x", "Deselect"], ["clear", "eraser", "Clear Pixels"], ["crop", "crop", "Crop to Selection"], ["flip-x", "flip-horizontal-2", "Flip Horizontal"], ["flip-y", "flip-vertical-2", "Flip Vertical"]]) setButtonIcon(button(id!), icon!, label!);
  return {
    setColor,
    color(): Color { const hex = input("color").value; return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), Number(input("alpha").value)]; },
    render(tool: Tool) {
      for (const node of el("tools").querySelectorAll<HTMLButtonElement>("button")) node.setAttribute("aria-pressed", String(node.dataset.paintTool === tool));
      el("wand-options").hidden = tool !== "wand";
      input("size").parentElement!.hidden = ["gradient", "stamp", "wand", "select", "lasso", "polygon-lasso", "move", "slice", "hand", "eyedropper"].includes(tool);
      el<HTMLSelectElement>("filled").parentElement!.hidden = !["rectangle", "ellipse", "polygon"].includes(tool);
    },
  };
}
