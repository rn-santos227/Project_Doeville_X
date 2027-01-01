import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { AnimationHistory } from "./history.js";

export function mountHistory(root: HTMLElement, restore: (text: string) => void) {
  const history = new AnimationHistory();
  const undo = setButtonIcon(root.querySelector<HTMLButtonElement>("#anim-undo")!, "undo-2", "Undo (Ctrl/Cmd Z)");
  const redo = setButtonIcon(root.querySelector<HTMLButtonElement>("#anim-redo")!, "redo-2", "Redo (Ctrl/Cmd Shift Z Or Ctrl Y)");
  function update() {
    undo.disabled = !history.canUndo;
    redo.disabled = !history.canRedo;
  }
  function step(direction: -1 | 1) {
    const text = history.step(direction);
    if (text !== undefined) restore(text);
    update();
  }
  undo.onclick = () => step(-1);
  redo.onclick = () => step(1);
  root.addEventListener("focusout", () => history.finishGroup());
  document.addEventListener("keydown", event => {
    if (root.hidden || event.defaultPrevented || event.isComposing || event.altKey ||
        !(event.ctrlKey || event.metaKey) || document.querySelector("dialog[open]")) return;
    if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    if (!root.querySelector(":active")) step(key === "y" || event.shiftKey ? 1 : -1);
  });
  update();
  return {
    reset(text?: string) { history.reset(text); update(); },
    save(text: string, navigation: boolean, group?: string) {
      if (navigation) history.navigate(text);
      else history.record(text, group);
      update();
    }
  };
}
