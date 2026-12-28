import { createButton } from "../../../../components/ui-button/ui-button.component.js";

export function swatches(container: HTMLElement, colors: string[], choose: (i: number) => void, selected?: number) {
  container.replaceChildren(...colors.map((hex, i) => {
    const b = createButton({ className: "paint-swatch" });
    b.style.backgroundColor = hex;
    b.title = hex;
    b.setAttribute("aria-label", selected === undefined ? "Use " + hex : "Swatch " + (i + 1) + " " + hex);
    if (selected !== undefined) b.ariaPressed = String(i === selected);
    b.onclick = () => choose(i);
    return b;
  }));
}

