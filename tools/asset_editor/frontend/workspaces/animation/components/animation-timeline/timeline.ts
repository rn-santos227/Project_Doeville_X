import type { Frame } from "../../clip.js";
import { describe } from "../animation-events/events.js";
import { createButton } from "../../../../components/ui-button/ui-button.component.js";
import { createIcon, setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import type { Layer } from "./model.js";

export function mountTimeline(track: HTMLElement, seek: (frame: number, layer?: number) => void,
    visibility: (layer: number) => void, rename: (layer: number, name: string) => void) {
  const ruler = document.createElement("div");
  ruler.className = "anim-ruler";
  ruler.setAttribute("role", "slider");
  ruler.setAttribute("aria-label", "Playhead");
  ruler.setAttribute("aria-valuemin", "1");
  const head = document.createElement("div");
  head.className = "anim-head";
  let count = 0, current = 0;
  let selected: HTMLElement | undefined;
  let pointer: number | undefined;

  function scrub(event: PointerEvent) {
    if (!count) return;
    const bounds = ruler.getBoundingClientRect();
    const frame = Math.floor((event.clientX - bounds.left) * count / bounds.width);
    seek(Math.max(0, Math.min(frame, count - 1)));
  }
  ruler.onpointerdown = event => {
    if (event.button !== 0 || !count) return;
    pointer = event.pointerId;
    ruler.setPointerCapture(pointer);
    scrub(event);
  };
  ruler.onpointermove = event => { if (event.pointerId === pointer) scrub(event); };
  ruler.onlostpointercapture = () => { pointer = undefined; };
  ruler.onkeydown = event => {
    if (!count) return;
    const target = new Map([["ArrowLeft", current - 1], ["ArrowRight", current + 1], ["Home", 0], ["End", count - 1]]).get(event.key);
    if (target === undefined) return;
    event.preventDefault();
    seek(Math.max(0, Math.min(count - 1, target)));
  };

  function build(layers: Layer[], frames: Frame[]) {
    count = frames.length;
    const grid = document.createElement("div");
    grid.className = "anim-grid-track";
    grid.style.setProperty("--frames", String(Math.max(count, 1)));
    const corner = document.createElement("strong");
    corner.className = "anim-label";
    corner.textContent = "Layers";
    ruler.replaceChildren();
    ruler.tabIndex = count ? 0 : -1;
    ruler.setAttribute("aria-valuemax", String(Math.max(1, count)));
    for (let i = 1; i <= count; i++) {
      const tick = document.createElement("span");
      tick.textContent = i === 1 || i % 5 === 0 ? String(i) : "";
      const events = frames[i - 1]?.events;
      if (events?.length) {
        tick.className = "has-event";
        tick.title = "Frame " + i + " · " + describe(events);
        tick.append(createIcon("flag"));
      }
      ruler.append(tick);
    }
    grid.append(corner, ruler);
    for (let n = layers.length - 1; n >= 0; n--) {
      const layer = layers[n]!;
      const label = document.createElement("div");
      label.className = "anim-label";
      label.dataset.layer = String(n);
      const eye = setButtonIcon(createButton({ size: "small", variant: "quiet" }),
        layer.visible ? "eye" : "eye-off", "Show " + layer.name);
      eye.setAttribute("aria-pressed", String(layer.visible));
      eye.onclick = () => visibility(n);
      const name = createButton({ size: "small", variant: "quiet" });
      name.textContent = layer.name;
      name.title = "Select layer · double-click to rename";
      name.onclick = () => seek(current, n);
      name.ondblclick = () => {
        const value = prompt("Layer name", layer.name)?.trim();
        if (value) rename(n, value.slice(0, 48));
      };
      label.append(eye, name);
      const row = document.createElement("div");
      row.className = "anim-cells";
      row.dataset.layer = String(n);
      row.classList.toggle("muted", !layer.visible);
      let filled = false, tween = false;
      layer.keys.forEach((key, i) => {
        if (key !== null) { filled = !!key; if (!key || !key.spriteOnly) tween = !!key && !!key.tween; }
        const cell = document.createElement("button");
        cell.type = "button";
        cell.tabIndex = -1;
        cell.className = filled ? "exposed" : "";
        cell.classList.toggle("tween", tween);
        const kind = key === null ? (tween ? "Motion tween" : "Hold") : key ? (key.spriteOnly && tween ? "Sprite in motion tween" : "Keyframe") : "Blank keyframe";
        cell.title = layer.name + " · " + (i + 1) + " · " + kind;
        cell.setAttribute("aria-label", cell.title);
        if (key !== null) cell.append(createIcon(key ? "diamond" : "circle"));
        cell.onclick = () => seek(i, n);
        row.append(cell);
      });
      grid.append(label, row);
    }
    if (!count) ruler.textContent = "Click a sprite cell to start";
    grid.append(head);
    track.replaceChildren(grid);
  }

  function position(index: number, layer: number) {
    current = index;
    head.hidden = !count;
    ruler.setAttribute("aria-valuenow", String(index + 1));
    selected?.classList.remove("selected");
    for (const el of track.querySelectorAll<HTMLElement>("[data-layer]")) {
      el.classList.toggle("active", Number(el.dataset.layer) === layer);
    }
    selected = track.querySelector<HTMLElement>(".anim-cells.active")?.children[index] as HTMLElement | undefined;
    selected?.classList.add("selected");
    if (!count) return;
    const step = ruler.offsetWidth / count;
    ruler.style.setProperty("--cursor", step * (index + .5) + "px");
    head.style.left = ruler.offsetLeft + step * (index + .5) + "px";
    const x = step * index - track.scrollLeft;
    const available = track.clientWidth - ruler.offsetLeft;
    if (x < 0 || x + step > available) track.scrollLeft += x < 0 ? x : x + step - available;
  }
  return { build, position };
}
