import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { button, el, input } from "../../paint-dom.js";
import type { Artwork, Box, Color } from "../../paint-model.js";
import type { Mirrors } from "../paint-brush/brush-model.js";
import { captureStamp, decodeStamps, encodeStamps, stampBrush, type Stamp } from "./stamp-model.js";

export function mountStamps(attempt: (fn: () => void) => void, captured: () => void) {
  const list = el<HTMLSelectElement>("stamp-list"), name = input("stamp-name"), spacing = input("stamp-spacing");
  const preview = el<HTMLCanvasElement>("stamp-preview"), ctx = preview.getContext("2d")!;
  const create = setButtonIcon(button("stamp-create"), "stamp", "Create Brush");
  const tint = setButtonIcon(button("stamp-tint"), "palette", "Use current color");
  const update = setButtonIcon(button("stamp-save"), "save", "Save brush preset");
  const copy = setButtonIcon(button("stamp-copy"), "copy", "Save as new preset");
  attachTooltip(update, "Save spacing and color mode to this brush preset.");
  attachTooltip(copy, "Create a separate preset with these settings. Rename it in Brush name.");
  const remove = setButtonIcon(button("stamp-delete"), "trash-2", "Delete brush");
  const restore = setButtonIcon(button("stamp-restore"), "undo-2", "Restore brush");
  attachTooltip(create, "Save selected pixels from the active layer as a custom brush on this device.");
  attachTooltip(tint, "Use the paint color and keep the brush silhouette.");
  let items: Stamp[] = [], removed: Stamp | undefined, key = "";
  const selected = () => items[list.selectedIndex];
  const settings = () => ({
    spacing: Math.max(1, Math.min(256, Math.round(Number(spacing.value) || 1))),
    tint: tint.ariaPressed === "true"
  });
  function sync() {
    const item = selected(), draft = settings();
    update.disabled = !item || (draft.spacing === (item.spacing ?? Math.max(item.width, item.height)) && draft.tint === !!item.tint);
    copy.disabled = items.length >= 16;
  }
  function refresh(index: number) {
    list.replaceChildren(...items.map(item => new Option(item.name, item.name)));
    list.selectedIndex = index;
    const item = selected();
    el("stamp-help").hidden = !!item;
    el("stamp-library").hidden = !item;
    restore.hidden = !removed || items.length >= 16;
    if (!item) return;
    name.value = item.name;
    spacing.value = String(item.spacing ?? Math.max(item.width, item.height));
    tint.ariaPressed = String(!!item.tint);
    sync();
    const image = document.createElement("canvas");
    image.width = item.width; image.height = item.height;
    image.getContext("2d")!.putImageData(new ImageData(item.pixels.slice(), item.width, item.height), 0, 0);
    const factor = 38 / Math.max(item.width, item.height), w = item.width * factor, h = item.height * factor;
    ctx.clearRect(0, 0, 40, 40);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, (40 - w) / 2, (40 - h) / 2, w, h);
  }
  function save(next: Stamp[], index: number, deleted?: Stamp) {
    try { localStorage.setItem(key, encodeStamps(next)); }
    catch { throw new Error("Could not store brushes. Check browser storage space."); }
    items = next; removed = deleted; refresh(index);
  }
  list.onchange = () => refresh(list.selectedIndex);
  name.onchange = () => attempt(() => {
    const item = selected(), value = name.value.trim();
    if (!item) return;
    name.value = item.name;
    if (!value || value === item.name) return;
    if (items.some(other => other.name === value)) throw new Error("Choose a unique brush name.");
    const gap = spacing.value, mode = tint.ariaPressed;
    save(items.map(other => other === item ? { ...item, name: value } : other), list.selectedIndex, removed);
    spacing.value = gap; tint.ariaPressed = mode; sync();
  });
  name.onkeydown = event => { if (event.key === "Enter") name.blur(); };
  tint.onclick = () => { tint.ariaPressed = String(tint.ariaPressed !== "true"); sync(); };
  spacing.oninput = sync;
  update.onclick = () => attempt(() => {
    const item = selected();
    if (item) save(items.map(other => other === item ? { ...item, ...settings() } : other), list.selectedIndex, removed);
  });
  copy.onclick = () => attempt(() => {
    const item = selected();
    if (!item || items.length >= 16) return;
    const base = item.name.slice(0, 42).trimEnd();
    let n = 2;
    while (items.some(other => other.name === base + " " + n)) n++;
    save([...items, { ...item, ...settings(), name: base + " " + n }], items.length);
    name.select();
  });
  remove.onclick = () => attempt(() => {
    const index = list.selectedIndex;
    save(items.filter((_, i) => i !== index), Math.min(index, items.length - 2), selected());
  });
  restore.onclick = () => attempt(() => { if (removed) save([...items, removed], items.length); });
  return {
    load(root: string) {
      key = "doeville:brushes:" + root;
      removed = undefined;
      try { items = decodeStamps(localStorage.getItem(key) ?? "[]"); }
      catch { items = []; }
      refresh(0);
    },
    render(active: boolean, art: Artwork, box: Box | undefined, pending: boolean) {
      el("stamps").hidden = !active;
      create.disabled = !box || pending;
      create.onclick = () => attempt(() => {
        if (!box) return;
        if (items.length >= 16) throw new Error("Delete a brush before adding another. The limit is 16.");
        let n = 1;
        while (items.some(item => item.name === "Brush " + n)) n++;
        save([...items, captureStamp(art, box, "Brush " + n)], items.length);
        captured();
      });
    },
    stroke(art: Artwork, mirrors: Mirrors, clip: Box | undefined, color: Color) {
      const item = selected();
      if (!item) throw new Error("Select painted pixels and use Create Brush first.");
      const { spacing: gap, tint: recolor } = settings();
      spacing.value = String(gap);
      return stampBrush(art, mirrors, clip, item, gap, recolor ? color : undefined);
    }
  };
}
