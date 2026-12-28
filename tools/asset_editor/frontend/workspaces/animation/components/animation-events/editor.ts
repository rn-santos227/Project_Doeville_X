import { createModal } from "../../../../components/ui-modal/ui-modal.component.js";
import { createButton } from "../../../../components/ui-button/ui-button.component.js";
import { createIcon, setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import type { Frame } from "../../clip.js";
import { describe, maxEvents, namePattern, type FrameEvent } from "./events.js";

export function mountEvents(trigger: HTMLButtonElement, summary: HTMLElement, commit: () => void) {
  const modal = createModal({ id: "frame-events", title: "Frame events",
    description: "Events fire in list order when playback enters this frame. Values are optional text.",
    content: document.querySelector<HTMLTemplateElement>("#anim-event-template")! });
  const root = modal.element.querySelector<HTMLElement>(".frame-events")!;
  const list = root.querySelector<HTMLElement>("[data-list]")!;
  const error = root.querySelector<HTMLElement>("[role=alert]")!;
  const add = root.querySelector<HTMLButtonElement>("[data-icon=plus]")!;
  const apply = root.querySelector<HTMLButtonElement>("[data-icon=check]")!;
  for (const b of [add, apply]) b.prepend(createIcon(b.dataset.icon!));
  let frame: Frame | undefined, number = 0;

  function append(event?: FrameEvent) {
    const row = document.createElement("div");
    row.className = "event-row";
    function field(label: string, value: string, placeholder: string, limit: number) {
      const wrapper = document.createElement("label");
      wrapper.className = "ui-field";
      const input = document.createElement("input");
      input.className = "ui-control";
      input.maxLength = limit;
      input.placeholder = placeholder;
      input.value = value;
      wrapper.append(label, input);
      row.append(wrapper);
      return input;
    }
    const name = field("Event name", event?.name ?? "", "footstep", 64);
    field("Value", event?.value ?? "", "left", 256);
    const remove = setButtonIcon(createButton({ size: "icon" }), "trash-2", "Remove event");
    remove.onclick = () => { row.remove(); add.disabled = false; error.textContent = ""; };
    row.append(remove);
    list.append(row);
    add.disabled = list.childElementCount >= maxEvents;
    return name;
  }
  add.onclick = () => append().focus();
  trigger.onclick = () => {
    if (!frame) return;
    list.replaceChildren();
    error.textContent = "";
    root.querySelector("[data-frame]")!.textContent = "Frame " + number + " · " + frame.duration + " ms";
    if (frame.events?.length) frame.events.forEach(append);
    else append();
    modal.open(trigger);
    list.querySelector("input")?.focus();
  };
  apply.onclick = () => {
    if (!frame) return;
    const events: FrameEvent[] = [];
    for (const row of list.children) {
      const inputs = row.querySelectorAll("input");
      const name = inputs[0]!.value.trim(), value = inputs[1]!.value;
      if (!namePattern.test(name)) {
        error.textContent = "Start each name with a letter or underscore. Use letters, numbers, dots, underscores and hyphens.";
        inputs[0]!.focus();
        return;
      }
      events.push(value ? { name, value } : { name });
    }
    if (events.length) frame.events = events;
    else delete frame.events;
    modal.close();
    commit();
  };
  return {
    sync(current: Frame | undefined, index: number, playing: boolean) {
      frame = current;
      number = index + 1;
      trigger.disabled = playing || !current;
      if (!playing) summary.textContent = current?.events?.length ? describe(current.events) : "";
    },
    start() { summary.textContent = ""; },
    fire(index: number, events: FrameEvent[]) {
      summary.textContent = "Frame " + (index + 1) + " · " + describe(events);
      for (const event of events) trigger.dispatchEvent(new CustomEvent("animation-frame-event", {
        bubbles: true, detail: { ...event, frame: index + 1 }
      }));
    }
  };
}
