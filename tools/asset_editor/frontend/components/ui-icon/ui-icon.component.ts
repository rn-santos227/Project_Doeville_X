const namespace = "http://www.w3.org/2000/svg";
export function createIcon(name: string) {
  const icon = document.createElementNS(namespace, "svg");
  icon.classList.add("ui-icon"); icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("fill", "none"); icon.setAttribute("stroke", "currentColor"); icon.setAttribute("stroke-width", "2");
  icon.setAttribute("stroke-linecap", "round"); icon.setAttribute("stroke-linejoin", "round");
  icon.setAttribute("aria-hidden", "true"); icon.setAttribute("focusable", "false");
  const use = document.createElementNS(namespace, "use"); use.setAttribute("href", `#${name}`); icon.append(use);
  return icon;
}
export function setButtonIcon(button: HTMLButtonElement, name: string, label: string) {
  button.replaceChildren(createIcon(name)); button.classList.add("ui-button--icon");
  button.setAttribute("aria-label", label); button.title = label;
  return button;
}
