import { createModal } from "../../../../components/ui-modal/ui-modal.component.js";
import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el } from "../../paint-dom.js";

export function mountPaintHelp() {
  setButtonIcon(button("help"), "circle-help", "Pixel Art Help");
  return createModal({ id: "paint-help-modal", title: "Pixel Art Help", content: el<HTMLTemplateElement>("help-content") });
}
