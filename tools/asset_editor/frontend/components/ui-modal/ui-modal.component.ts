interface ModalOptions {
  id: string;
  title: string;
  description?: string;
  content: HTMLTemplateElement;
}

export function createModal({ id, title, description, content }: ModalOptions) {
  const template = document.querySelector<HTMLTemplateElement>("#studio-modal-template")!;
  const dialog = template.content.firstElementChild!.cloneNode(true) as HTMLDialogElement;
  const heading = dialog.querySelector<HTMLElement>("[data-modal-title]")!;
  const intro = dialog.querySelector<HTMLElement>("[data-modal-description]")!;
  const body = dialog.querySelector<HTMLElement>("[data-modal-body]")!;

  dialog.id = id;
  heading.id = `${id}-title`;
  heading.textContent = title;
  dialog.setAttribute("aria-labelledby", heading.id);
  if (description) {
    intro.id = `${id}-description`;
    intro.textContent = description;
    dialog.setAttribute("aria-describedby", intro.id);
  } else {
    intro.remove();
  }
  body.append(content.content.cloneNode(true));
  document.body.append(dialog);

  let busy = false;
  let pressedBackdrop = false;

  function isBackdrop(event: MouseEvent) {
    if (event.target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  }

  function open(trigger?: HTMLElement) {
    if (dialog.open || busy) return;
    // Record the trigger for the browser even when clicking a button does not focus it.
    trigger?.focus({ preventScroll: true });
    dialog.showModal();
  }

  dialog.addEventListener("pointerdown", event => { pressedBackdrop = isBackdrop(event); });
  dialog.addEventListener("click", event => {
    const dismiss = event.target instanceof Element && event.target.closest("[data-modal-dismiss]");
    if (!busy && (dismiss || (pressedBackdrop && isBackdrop(event)))) dialog.close();
    pressedBackdrop = false;
  });
  dialog.addEventListener("cancel", event => {
    if (busy) event.preventDefault();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-modal-open]").forEach(trigger => {
    if (trigger.dataset.modalOpen === id) trigger.addEventListener("click", () => open(trigger));
  });

  return {
    element: dialog,
    open,
    close() { if (dialog.open) dialog.close(); },
    setBusy(value: boolean) {
      busy = value;
      for (const button of dialog.querySelectorAll<HTMLButtonElement>("[data-modal-dismiss]")) button.disabled = busy;
    },
  };
}
