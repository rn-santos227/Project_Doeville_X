import { blendModes, needsBackdrop, readBlend } from "./blend-model.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { groupRow } from "./group-row.js";
import { groupLayer, moveLayer } from "./groups.js";
import { normalizeBase } from "./clipping.js";
import { createButton } from "../../../../components/ui-button/ui-button.component.js";
import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el, input } from "../../paint-dom.js";
import { checkSize, currentLayer, MAX_LAYERS, MAX_PIXELS, mergeLayerDown, newLayer } from "../../paint-model.js";
import type { Artwork } from "../../paint-model.js";

interface Options { refresh(): void; artwork(): Artwork; edit(action: () => void): void; select(id: string): void; }
export function mountPaintLayers({ artwork, edit, select, refresh }: Options) {
  const list = el("layers");
  const blend = el<HTMLSelectElement>("layer-blend");
  const reset = setButtonIcon(button("blend-reset"), "rotate-ccw", "Reset blend mode");
  attachTooltip(reset, "Return the active layer to Normal without changing its pixels or opacity.");
  blend.replaceChildren(...blendModes.map(mode => new Option(mode[0]!.toUpperCase() + mode.slice(1), mode)));
  function changeBlend(value: string) {
    const layer = currentLayer(artwork()), mode = readBlend(value);
    if (layer.locked || layer.group?.locked || mode === (layer.blend ?? "normal")) return;
    edit(() => {
      if (mode === "normal") delete layer.blend;
      else layer.blend = mode;
    });
  }
  blend.onchange = () => changeBlend(blend.value);
  reset.onclick = () => changeBlend("normal");
  const collapsed = new Set<string>();
  const folder = button("layer-group");
  folder.onclick = () => edit(() => {
    const art = artwork();
    groupLayer(art, currentLayer(art));
    normalizeBase(art.layers);
  });
  let dragged: string | undefined;
  function reorder(from: string, to: string) {
    edit(() => moveLayer(artwork(), from, to));
  }
  button("layer-add").addEventListener("click", () => edit(() => {
    const art = artwork(); checkSize(art.width, art.height, art.layers.length + 1);
    const layer = newLayer(art.width, art.height, `Layer ${art.layers.length + 1}`);
    const group = currentLayer(art).group;
    if (group) { layer.group = group; collapsed.delete(group.id); }
    const insert = art.layers.findIndex(item => item.id === art.active) + 1;
    // A blank layer inserted inside a stack must not hide the details above it.
    if (art.layers[insert]?.clipped) layer.clipped = true;
    art.layers.splice(insert, 0, layer); art.active = layer.id;
  }));
  button("layer-copy").addEventListener("click", () => edit(() => {
    const art = artwork(); checkSize(art.width, art.height, art.layers.length + 1);
    const source = currentLayer(art), layer = { ...source, id: crypto.randomUUID(), name: `${source.name.slice(0, 90)} copy`, pixels: source.pixels.slice() };
    art.layers.splice(art.layers.indexOf(source) + 1, 0, layer); art.active = layer.id;
  }));
  button("layer-delete").addEventListener("click", () => edit(() => {
    const art = artwork(); if (art.layers.length === 1 || currentLayer(art).locked) return;
    const index = art.layers.findIndex(layer => layer.id === art.active); art.layers.splice(index, 1); normalizeBase(art.layers); art.active = art.layers[Math.max(0, index - 1)]!.id;
  }));
  for (const [id, delta] of [["layer-up", 1], ["layer-down", -1]] as const) button(id).addEventListener("click", () => {
    const art = artwork(), index = art.layers.findIndex(layer => layer.id === art.active), next = art.layers[index + delta];
    if (next) reorder(art.active, next.id);
  });
  button("layer-merge").addEventListener("click", () => edit(() => mergeLayerDown(artwork())));
  input("layer-name").addEventListener("change", () => edit(() => { currentLayer(artwork()).name = input("layer-name").value.trim() || "Layer"; }));
  input("opacity").addEventListener("input", () => { el("opacity-value").textContent = `${input("opacity").value}%`; });
  input("opacity").addEventListener("change", () => edit(() => { currentLayer(artwork()).opacity = Number(input("opacity").value) / 100; }));
  input("layer-filter").addEventListener("input", render);
  for (const [id, icon, label] of [["layer-add", "plus", "New Layer"], ["layer-copy", "copy", "Duplicate Layer"], ["layer-delete", "trash-2", "Delete Layer"], ["layer-up", "arrow-up", "Move Layer Up"], ["layer-down", "arrow-down", "Move Layer Down"], ["layer-merge", "merge", "Merge Down"]]) setButtonIcon(button(id!), icon!, label!);
  function render() {
    const art = artwork(), active = currentLayer(art), query = input("layer-filter").value.toLowerCase();
    setButtonIcon(folder, active.group ? "folder-minus" : "folder", active.group ? "Remove from Group" : "Group Layer");
    folder.disabled = !!active.group?.locked;
    const rows: HTMLElement[] = [];
    const seen = new Set<string>();
    for (const layer of [...art.layers].reverse()) {
      const group = layer.group;
      const heading = group && !seen.has(group.id);
      if (group && heading) {
        seen.add(group.id);
        if (!query || group.name.toLowerCase().includes(query) ||
            art.layers.some(item => item.group?.id === group.id && item.name.toLowerCase().includes(query))) {
          rows.push(groupRow(art, layer, active, collapsed, edit, refresh, () => dragged));
        }
      }
      if (group && !query && collapsed.has(group.id)) continue;
      if (query && !layer.name.toLowerCase().includes(query) && !group?.name.toLowerCase().includes(query)) continue;
      const row = document.createElement("div"); row.className = "paint-layer-row"; row.draggable = !group?.locked; row.dataset.grouped = String(!!group); row.dataset.active = String(layer.id === art.active);
      row.addEventListener("dragstart", event => { dragged = layer.id; event.dataTransfer?.setData("text/plain", layer.id); if (event.dataTransfer) event.dataTransfer.effectAllowed = "move"; });
      row.addEventListener("dragover", event => { if (dragged && dragged !== layer.id) { event.preventDefault(); row.classList.add("is-drop-target"); } });
      row.addEventListener("dragleave", () => row.classList.remove("is-drop-target"));
      row.addEventListener("dragend", () => { dragged = undefined; list.querySelectorAll(".is-drop-target").forEach(node => node.classList.remove("is-drop-target")); });
      row.addEventListener("drop", event => { event.preventDefault(); if (dragged) reorder(dragged, layer.id); dragged = undefined; });
      const visible = setButtonIcon(createButton({ variant: "quiet" }), layer.visible ? "eye" : "eye-off", `${layer.visible ? "Hide" : "Show"} ${layer.name}`);
      visible.setAttribute("aria-pressed", String(layer.visible)); visible.addEventListener("click", () => edit(() => { layer.visible = !layer.visible; }));
      const node = createButton({ variant: "quiet", className: "paint-layer-select" }); node.setAttribute("aria-pressed", String(layer.id === art.active));
      const thumb = document.createElement("canvas"); thumb.width = thumb.height = 40; thumb.className = "paint-layer-thumb"; thumb.setAttribute("aria-hidden", "true");
      const source = document.createElement("canvas"); source.width = art.width; source.height = art.height;
      source.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(layer.pixels), art.width, art.height), 0, 0);
      const drawing = thumb.getContext("2d")!, scale = Math.min(36 / art.width, 36 / art.height); drawing.imageSmoothingEnabled = false;
      drawing.drawImage(source, (40 - art.width * scale) / 2, (40 - art.height * scale) / 2, art.width * scale, art.height * scale);
      const label = document.createElement("span"); label.textContent = layer.name; node.append(thumb, label); node.addEventListener("click", () => select(layer.id));
      const lock = setButtonIcon(createButton({ variant: "quiet" }), layer.locked ? "lock-keyhole" : "lock-keyhole-open", `${layer.locked ? "Unlock" : "Lock"} ${layer.name}`);
      lock.setAttribute("aria-pressed", String(layer.locked)); lock.addEventListener("click", () => edit(() => { layer.locked = !layer.locked; }));
      const alpha = setButtonIcon(createButton({ variant: "quiet" }), "grid-2x2", "Alpha lock · " + layer.name);
      alpha.classList.add("paint-alpha-lock");
      attachTooltip(alpha, "Paint existing pixels while preserving transparency.");

      alpha.setAttribute("aria-pressed", String(!!layer.alphaLocked));
      alpha.addEventListener("click", () => edit(() => { layer.alphaLocked = !layer.alphaLocked; }));
      const clip = setButtonIcon(createButton({ variant: "quiet" }), "arrow-down", "Clipping mask · " + layer.name);
      clip.classList.add("paint-clip");
      const bottom = layer === art.layers[0];
      clip.disabled = bottom || layer.locked;
      clip.setAttribute("aria-pressed", String(!!layer.clipped));
      attachTooltip(clip, bottom ? "A mask needs a layer below." : layer.locked ? "Unlock this layer first." :
        layer.clipped ? "Release the mask to reveal all pixels." : "Show detail only inside the nearest unclipped layer below.");
      clip.onclick = () => edit(() => { layer.clipped = !layer.clipped; });
      if (group?.locked) clip.disabled = alpha.disabled = lock.disabled = true;
      row.append(visible, node, clip, alpha, lock);
      rows.push(row);
    }
    list.replaceChildren(...rows);
    if (!list.childElementCount) { const empty = document.createElement("p"); empty.className = "ui-help"; empty.textContent = "No matching layers."; list.append(empty); }
    blend.value = active.blend ?? "normal";
    blend.disabled = active.locked || !!active.group?.locked;
    reset.disabled = blend.disabled || blend.value === "normal";
    input("layer-name").disabled = input("opacity").disabled = !!active.group?.locked;
    input("layer-name").value = active.name; input("opacity").value = String(Math.round(active.opacity * 100)); el("opacity-value").textContent = `${input("opacity").value}%`;
    const index = art.layers.indexOf(active), below = art.layers[index - 1];
    button("layer-up").disabled = index === art.layers.length - 1; button("layer-down").disabled = index === 0;
    button("layer-delete").disabled = art.layers.length === 1 || active.locked;
    const dependent = needsBackdrop(art.layers, index);
    attachTooltip(button("layer-merge"), dependent ? "Merge lower layers first or reset blend modes to Normal." : "Combine with the layer below.");
    button("layer-merge").disabled = dependent || !below || active.group?.id !== below.group?.id || !!active.group?.hidden || !active.visible || !below.visible || active.locked || below.locked || !!active.alphaLocked || !!below.alphaLocked ||
      (!active.clipped && !!(below.clipped || art.layers[index + 1]?.clipped));
    const full = art.layers.length >= MAX_LAYERS || art.width * art.height * (art.layers.length + 1) > MAX_PIXELS;
    button("layer-add").disabled = button("layer-copy").disabled = full;
    if (active.group?.locked) for (const id of ["up", "down", "copy", "add", "delete", "merge"]) button("layer-" + id).disabled = true;
    el("layer-count").textContent = `${art.layers.length} / ${MAX_LAYERS}`;
  }
  return { render };
}
