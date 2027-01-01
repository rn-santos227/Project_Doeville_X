// Keep descriptions on the controls so recreated buttons need no cleanup.
export function attachTooltip(trigger: HTMLElement, description: string) {
  trigger.dataset.tooltip = description;
  trigger.removeAttribute("title");
}

export function mountEditorTooltips() {
  const tip = document.createElement("div");
  tip.className = "ui-tooltip";
  tip.id = "editor-tooltip";
  tip.setAttribute("role", "tooltip");
  tip.popover = "manual";
  const label = document.createElement("strong");
  let active: HTMLButtonElement | undefined;

  function hide() {
    if (!active) return;
    tip.hidePopover();
    if (active.getAttribute("aria-describedby") === tip.id) active.removeAttribute("aria-describedby");
    active = undefined;
    document.removeEventListener("keydown", escape, true);
    document.removeEventListener("scroll", hide, true);
    window.removeEventListener("resize", hide);
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    hide();
  }
  function show(event: PointerEvent | FocusEvent) {
    const trigger = event.target instanceof Element && event.target.closest("button");
    if (!trigger || trigger === active || !(trigger.matches(".ui-button--icon") || trigger.querySelector(".ui-icon"))) return;
    const dialog = trigger.closest("dialog");
    if (!trigger.closest("#view-pixel-art, #view-animation, #studio-help-open") &&
        !(dialog && ["#animation", "#pixel-art"].includes(location.hash))) return;
    if (event instanceof PointerEvent ? event.pointerType === "touch" || event.buttons : !trigger.matches(":focus-visible")) return;

    const name = trigger.getAttribute("aria-label") || trigger.textContent?.trim() || trigger.title;
    if (!name) return;
    if (trigger.title) {
      trigger.dataset.tooltip = trigger.title === name ? "" : trigger.title;
      trigger.removeAttribute("title");
    }
    hide();
    active = trigger;
    const description = trigger.dataset.tooltip || "";
    label.textContent = name;
    label.ariaHidden = String(!!description);
    tip.replaceChildren(label, description);
    if (description && !trigger.hasAttribute("aria-describedby")) trigger.setAttribute("aria-describedby", tip.id);
    (dialog || document.body).append(tip);
    const rect = trigger.getBoundingClientRect();
    tip.showPopover();
    const center = rect.left + rect.width / 2;
    const left = Math.max(8, Math.min(center - tip.offsetWidth / 2, innerWidth - tip.offsetWidth - 8));
    const below = rect.top < tip.offsetHeight + 16;
    tip.classList.toggle("ui-tooltip--below", below);
    tip.style.left = left + "px";
    tip.style.top = (below ? rect.bottom + 9 : rect.top - tip.offsetHeight - 9) + "px";
    tip.style.setProperty("--arrow-x", center - left + "px");
    document.addEventListener("keydown", escape, true);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
  }
  document.addEventListener("pointerover", show);
  document.addEventListener("focusin", show);
  document.addEventListener("pointerout", event => {
    if (active?.contains(event.target as Node) && !active.contains(event.relatedTarget as Node | null)) hide();
  });
  document.addEventListener("focusout", event => { if (event.target === active) hide(); });
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("click", hide, true);
  document.addEventListener("close", hide, true);
  window.addEventListener("hashchange", hide);
}
