import { referencePlacement, referenceScale } from "./reference-model.js";
import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { assetMediaUrl } from "../../../../services/studio-api.js";
import { button, el, input } from "../../paint-dom.js";
import type { StudioProject } from "../../../../../shared/contracts.js";

export function mountReference() {
  const panel = el("reference"), controls = el("ref-controls"), overlay = el("ref-overlay");
  const canvas = el<HTMLCanvasElement>("ref-canvas"), status = el("ref-status");
  const defaultStatus = status.textContent;
  const assets = el<HTMLSelectElement>("ref-asset"), file = input("ref-file");
  const x = input("ref-x"), y = input("ref-y"), scale = input("ref-scale"), opacity = input("ref-opacity");
  let width = 1, height = 1, revision = 0, request = 0;
  let drag: { id: number; x: number; y: number; left: number; top: number } | undefined;
  function icon(id: string, symbol: string) {
    const node = button("ref-" + id);
    return setButtonIcon(node, symbol, node.textContent!);
  }
  const toggle = icon("toggle", "image"), eye = icon("eye", "eye"), move = icon("move", "move");
  const load = icon("load", "download");
  attachTooltip(toggle, "Trace a project image or local file without changing the artwork.");
  attachTooltip(move, "Drag on the canvas to position the reference. Turn off to draw.");
  attachTooltip(icon("reset", "scaling"), "Restore original size at the canvas origin and 40% opacity.");
  function moving(on: boolean) {
    move.ariaPressed = String(on);
    overlay.classList.toggle("is-moving", on);
    if (!on) drag = undefined;
  }
  function open(on: boolean) {
    panel.hidden = !on;
    toggle.ariaExpanded = String(on);
    toggle.ariaPressed = String(on);
    if (!on) moving(false);
  }
  toggle.onclick = () => open(panel.hidden);
  move.onclick = () => moving(move.ariaPressed !== "true");
  function visible(on: boolean) {
    overlay.hidden = !on;
    eye.ariaPressed = String(!overlay.hidden);
    move.disabled = overlay.hidden;
    moving(false);
    setButtonIcon(eye, overlay.hidden ? "eye-off" : "eye", "Show reference");
  }
  eye.onclick = () => visible(overlay.hidden);
  function render() {
    const factor = referenceScale(scale.valueAsNumber);
    canvas.style.width = canvas.width * factor / width + "%";
    canvas.style.height = canvas.height * factor / height + "%";
    canvas.style.left = Math.round(Number(x.value)) * 100 / width + "%";
    canvas.style.top = Math.round(Number(y.value)) * 100 / height + "%";
    canvas.style.opacity = String(Number(opacity.value) / 100);
    el("ref-percent").textContent = opacity.value + "%";
  }
  function position(fit: boolean) {
    const placement = referencePlacement(width, height, canvas.width, canvas.height, fit);
    scale.value = String(placement.scale);
    x.value = String(placement.x);
    y.value = String(placement.y);
    render();
  }
  for (const field of [x, y, scale, opacity]) {
    field.oninput = render;
    field.onchange = () => {
      if (field === scale) scale.value = String(referenceScale(scale.valueAsNumber));
      if (field === x || field === y) field.value = String(Math.round(Number(field.value)));
      render();
    };
  }
  icon("fit", "maximize").onclick = () => position(true);
  button("ref-reset").onclick = () => { opacity.value = "40"; position(false); };
  function clear() {
    ++request;
    moving(false);
    controls.hidden = overlay.hidden = true;
    canvas.width = canvas.height = 1;
    status.textContent = defaultStatus;
  }
  icon("remove", "trash-2").onclick = clear;
  async function show(source: File | string) {
    const token = ++request;
    status.textContent = "Loading reference…";
    try {
      let blob: Blob;
      if (typeof source === "string") {
        const response = await fetch(assetMediaUrl(source, revision));
        if (!response.ok) throw new Error();
        blob = await response.blob();
      } else blob = source;
      if (blob.size > 32 * 1024 * 1024) throw new Error();
      const bitmap = await createImageBitmap(blob);
      try {
        if (token !== request) return;
        if (bitmap.width * bitmap.height > 16777216 || Math.max(bitmap.width, bitmap.height) > 8192) throw new Error();
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
      } finally { bitmap.close(); }
      status.textContent = (typeof source === "string" ? source : source.name) + " · " + canvas.width + " × " + canvas.height + " · Preview only";
      controls.hidden = false;
      visible(true);
      opacity.value = "40";
      position(canvas.width > width || canvas.height > height);
    } catch {
      if (token === request) status.textContent = "Cannot open reference. Use an image up to 32 MiB, 16 MP and 8192 px per side.";
    }
  }
  load.onclick = () => void show(assets.value);
  icon("local", "folder-open").onclick = () => file.click();
  file.onchange = () => { if (file.files?.[0]) void show(file.files[0]); file.value = ""; };
  overlay.onpointerdown = event => {
    if (event.button !== 0 || drag) return;
    event.stopPropagation();
    event.preventDefault();
    overlay.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: Number(x.value), top: Number(y.value) };
  };
  overlay.onpointermove = event => {
    if (drag?.id !== event.pointerId) return;
    const rect = overlay.getBoundingClientRect();
    x.value = String(drag.left + Math.round((event.clientX - drag.x) * width / rect.width));
    y.value = String(drag.top + Math.round((event.clientY - drag.y) * height / rect.height));
    render();
  };
  overlay.onlostpointercapture = () => { drag = undefined; };
  return {
    resize(w: number, h: number) {
      if (width === w && height === h) return;
      width = w; height = h; render();
    },
    setProject(data: StudioProject, changed: boolean) {
      if (changed) { clear(); open(false); }
      revision = data.revision;
      const previous = assets.value;
      assets.replaceChildren(...data.project.assets.filter(a => a.available && ["texture", "tileset"].includes(a.type))
        .map(a => new Option(a.id, a.id)));
      if ([...assets.options].some(option => option.value === previous)) assets.value = previous;
      load.disabled = !assets.value;
    }
  };
}
