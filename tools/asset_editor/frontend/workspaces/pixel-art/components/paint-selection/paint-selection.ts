import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el } from "../../paint-dom.js";
import { currentLayer, MAX_LAYERS, MAX_PIXELS } from "../../paint-model.js";
import type { Artwork, Box } from "../../paint-model.js";
import { copySelection, cutSelection, pasteSelection } from "./selection-model.js";
import type { SelectionClipboard } from "./selection-model.js";
import { borderSelection, sizeSelection } from "./selection-size.js";

interface Options {
  artwork(): Artwork; selection(): Box | undefined;
  attempt(action: () => void): void; edit(action: () => void): void;
  pasted(box: Box | undefined): void;
  resized(box: Box | undefined): void;
}
export function mountPaintSelection(options: Options) {
  let clipboard: SelectionClipboard | undefined;
  for (const [operation, icon, label] of [["grow", "plus", "Grow Selection"], ["shrink", "minus", "Shrink Selection"], ["border", "square", "Border Selection"], ["smooth", "circle", "Smooth Selection"]] as const) {
    setButtonIcon(button(`selection-${operation}`), icon, label).addEventListener("click", () => options.attempt(() => {
      const box = options.selection(); if (!box) return;
      const field = el<HTMLInputElement>("selection-amount");
      if (!field.value || !field.validity.valid) { field.reportValidity(); return; }
      const amount = field.valueAsNumber, art = options.artwork();
      const next = operation === "border" ? borderSelection(box, art.width, art.height, amount) : sizeSelection(box, art.width, art.height, amount, operation);
      options.resized(next);
      el("selection-info").textContent = operation === "smooth" ? next ? `Smoothed selection with a ${amount} px radius` : "Smoothing cleared the selection." : operation === "border" ? `Selected a ${amount} px inner border` : next ? `${operation === "grow" ? "Grew" : "Shrank"} selection by ${amount} px` : "Shrinking cleared the selection.";
    }));
  }
  setButtonIcon(button("copy"), "copy", "Copy Selected Pixels (Ctrl/Cmd C)").addEventListener("click", () => options.attempt(() => {
    const box = options.selection(); if (!box) return;
    clipboard = copySelection(options.artwork(), box);
    el("selection-info").textContent = `Copied ${box.width} × ${box.height} pixels`; render();
  }));
  setButtonIcon(button("cut"), "scissors", "Cut Selected Pixels (Ctrl/Cmd X)").addEventListener("click", () => {
    const box = options.selection(); if (!box) return;
    options.edit(() => {
      clipboard = cutSelection(options.artwork(), box);
      el("selection-info").textContent = `Cut ${box.width} × ${box.height} pixels · paste with Ctrl/Cmd V`;
    });
  });
  setButtonIcon(button("duplicate-selection"), "layers-2", "Duplicate Selection (Ctrl/Cmd J)").addEventListener("click", () => {
    const box = options.selection(); if (!box) return;
    options.edit(() => {
      const art = options.artwork();
      options.pasted(pasteSelection(art, copySelection(art, box), "copy"));
      el("selection-info").textContent = "Duplicated on a new layer · drag with Move";
    });
  });
  setButtonIcon(button("paste"), "clipboard-paste", "Paste as New Layer (Ctrl/Cmd V)").addEventListener("click", () => options.edit(() => {
    if (!clipboard) return;
    options.pasted(pasteSelection(options.artwork(), clipboard));
    el("selection-info").textContent = "Pasted on a new layer · drag with Move";
  }));
  function render() {
    const box = options.selection(), art = options.artwork(), layer = currentLayer(art);
    const full = art.layers.length >= MAX_LAYERS || art.width * art.height * (art.layers.length + 1) > MAX_PIXELS;
    button("copy").disabled = !box;
    for (const operation of ["grow", "shrink", "border", "smooth"]) button(`selection-${operation}`).disabled = !box;
    button("cut").disabled = !box || !!layer.alphaLocked || layer.group?.locked || layer.group?.hidden || layer.locked || !layer.visible;
    button("duplicate-selection").disabled = !box || full;
    button("paste").disabled = !clipboard || full;
  }
  return { render, clearMessage() { el("selection-info").textContent = ""; } };
}
