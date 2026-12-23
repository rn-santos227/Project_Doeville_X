import { createModal } from "../../components/ui-modal/ui-modal.component.js";

export function mountGallery() {
  const gallery = document.getElementById("view-components")!;
  const actionOutput = document.getElementById("component-action-output")!;
  const form = document.querySelector<HTMLFormElement>("#component-form")!;
  const name = document.querySelector<HTMLInputElement>("#component-name")!;
  const formOutput = document.getElementById("component-form-output")!;
  const dialogTrigger = gallery.querySelector<HTMLButtonElement>('[data-modal-open="component-example"]')!;

  createModal({
    id: "component-example",
    title: "Dialog preview",
    description: "A shared container for focused actions.",
    content: document.querySelector<HTMLTemplateElement>("#component-example-content")!,
  });
  dialogTrigger.disabled = false;

  gallery.addEventListener("click", event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-component-action]");
    if (button) actionOutput.textContent = `${button.dataset.componentAction} button activated.`;
  });

  name.addEventListener("input", () => name.setCustomValidity(""));
  form.addEventListener("reset", () => {
    name.setCustomValidity("");
    formOutput.hidden = true;
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const values = new FormData(form);
    const asset = String(values.get("name") ?? "").trim();
    if (!asset) {
      name.setCustomValidity("Enter an asset name.");
      name.reportValidity();
      return;
    }
    formOutput.textContent = `Preview validated: ${asset} (${values.get("type")}).`;
    formOutput.hidden = false;
  });
}
