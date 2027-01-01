import { createModal } from "../../../../components/ui-modal/ui-modal.component.js";
import { createIcon, setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { button, el, input } from "../../paint-dom.js";
import type { Artwork, Box } from "../../paint-model.js";
import { createRenderer } from "../../paint-render.js";
import { canvasPNG, download } from "../paint-files/paint-files.js";
import { frameGrid } from "../paint-frame/strip-model.js";
import { planExport, type Preset } from "./export-model.js";
import { archive } from "./zip.js";

interface Options {
  attempt(fn: () => void): void;
  source(): { art: Artwork; box: Box; project: string; frame: boolean };
}

export function mountExport(options: Options) {
  const modal = createModal({ id: "paint-export-modal", title: "Export Presets", content: el<HTMLTemplateElement>("export-content") });
  const open = button("export-presets"), list = el<HTMLSelectElement>("presets"), name = input("preset-name");
  const save = setButtonIcon(button("preset-save"), "save", "Save Preset");
  const remove = setButtonIcon(button("preset-delete"), "trash-2", "Delete Preset");
  const format = el<HTMLSelectElement>("output"), scale = input("output-scale"), frame = input("output-frame");
  const columns = input("output-columns"), gap = input("output-gap"), meta = button("output-meta");
  const submit = button("output-download"), info = el("output-info");
  const preview = el<HTMLCanvasElement>("output-preview"), source = document.createElement("canvas");
  const draw = createRenderer();
  open.prepend(createIcon("sliders-horizontal"));
  submit.prepend(createIcon("download"));
  meta.prepend(createIcon("layers-2"));
  attachTooltip(open, "Export the canvas, a frame, a sprite sheet or a numbered PNG sequence.");
  attachTooltip(save, "Save these settings locally for this project. Use a new name to keep a variant.");
  attachTooltip(remove, "Delete the selected local preset.");
  attachTooltip(meta, "Include frame names and pixel coordinates in a JSON file inside the ZIP.");
  let key = "", base = "", cells: Box[] = [], defaults: Preset;
  let presets = new Map<string, Preset>();
  const settings = (): Preset => ({
    format: format.value as Preset["format"], scale: scale.valueAsNumber, columns: format.value === "sheet" ? columns.valueAsNumber : defaults.columns,
    gap: format.value === "sheet" ? gap.valueAsNumber : 0, metadata: meta.ariaPressed === "true"
  });
  const plan = () => planExport(source.width, source.height, cells, frame.valueAsNumber-1, settings(), base);
  function paint(out: HTMLCanvasElement, data: ReturnType<typeof plan>, sequenceIndex = 0) {
    out.width = data.width; out.height = data.height;
    const ctx = out.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    const sequence = format.value === "sequence";
    const start = sequence ? sequenceIndex : 0;
    for (let i = start; i < (sequence ? start+1 : data.frames.length); i++) {
      const a = data.source[i]!, b = data.frames[i]!;
      ctx.drawImage(source, a.x, a.y, a.width, a.height, b.x, b.y, b.width, b.height);
    }
  }
  function refresh() {
    frame.parentElement!.hidden = format.value !== "frame";
    columns.parentElement!.hidden = gap.parentElement!.hidden = format.value !== "sheet";
    remove.disabled = !list.value;
    try {
      const data = plan();
      paint(preview, data);
      preview.hidden = submit.disabled = save.disabled = false;
      const seq = format.value === "sequence", zip = seq || settings().metadata;
      info.textContent = data.frames.length + (data.frames.length === 1 ? " frame" : " frames") +
        " · " + data.width + " × " + data.height + " px" + (seq ? " each · Previewing first" : "") +
        " · " + (zip ? base + ".zip" : data.frames[0]!.file);
    } catch (error) {
      preview.hidden = submit.disabled = save.disabled = true;
      info.textContent = (error as Error).message;
    }
  }
  function load() {
    const p = presets.get(list.value) ?? defaults;
    name.value = list.value;
    format.value = p.format;
    scale.value = String(p.scale); columns.value = String(p.columns); gap.value = String(p.gap);
    meta.ariaPressed = String(p.metadata);
    refresh();
  }
  function populate(selected: string) {
    list.replaceChildren(new Option("Default", ""), ...Array.from(presets.keys(), n => new Option(n,n)));
    list.value = selected;
    load();
  }
  function persist(next: Map<string, Preset>, selected: string) {
    try { localStorage.setItem(key, JSON.stringify([...next])); }
    catch { info.textContent = "Could not save presets. Check browser storage."; return; }
    presets = next;
    populate(selected);
  }
  save.onclick = () => {
    const label = name.value.trim();
    if (!label) { name.focus(); info.textContent = "Enter a preset name."; return; }
    if (presets.has(label) && label !== list.value) { info.textContent = "Select that preset before updating it."; return; }
    persist(new Map(presets).set(label, settings()), label);
  };
  remove.onclick = () => {
    if (!list.value || !confirm("Delete preset “" + list.value + "”?")) return;
    const next = new Map(presets);
    next.delete(list.value);
    persist(next, "");
  };
  list.onchange = load;
  for (const field of [format, scale, columns, gap, frame]) field.oninput = refresh;
  meta.onclick = () => { meta.ariaPressed = String(!settings().metadata); refresh(); };
  open.onclick = () => options.attempt(() => {
    const { art, box, project, frame: editing } = options.source();
    key = "doeville:export-presets:" + project;
    try { presets = new Map(JSON.parse(localStorage.getItem(key) ?? "[]")); }
    catch { presets = new Map(); }
    base = art.name.replace(/[^a-zA-Z0-9_.-]+/g, "-").slice(0,80) || "artwork";
    draw(art, source);
    cells = frameGrid(art, box);
    if (editing && !cells.length) cells = [box];
    frame.max = String(cells.length);
    frame.value = String(Math.max(1, cells.findIndex(c => c.x === box.x && c.y === box.y)+1));
    defaults = { format: editing ? "frame" : "canvas", scale: 1, columns: cells.length ? Math.min(cells.length, Math.floor(art.width/box.width)) : 1, gap: 0, metadata: false };
    populate("");
    modal.open(open);
  });
  modal.element.onclose = () => { preview.width = source.width = 0; };
  submit.onclick = async () => {
    const p = settings(), data = plan(), files = new Map<string, Blob>();
    const out = document.createElement("canvas");
    modal.setBusy(true);
    const controls = modal.element.querySelectorAll<HTMLInputElement>("input, select, button:not([data-modal-dismiss])");
    controls.forEach(control => control.disabled = true);
    try {
      const count = p.format === "sequence" ? data.frames.length : 1;
      for (let i=0; i<count; i++) {
        info.textContent = "Encoding PNG " + (i+1) + " / " + count;
        paint(out, data, i);
        files.set(data.frames[i]!.file, await canvasPNG(out));
      }
      if (p.metadata) {
        const json = { version: 1, format: p.format, scale: p.scale, columns: data.columns, spacing: data.gap,
          width: data.width, height: data.height, frames: data.frames };
        files.set(base + ".json", new Blob([JSON.stringify(json, null, 2)], { type: "application/json" }));
      }
      const file = data.frames[0]!.file;
      if (p.metadata || p.format === "sequence") download(await archive(files), base + ".zip");
      else download(files.get(file)!, file);
      modal.close();
    } catch (error) { info.textContent = "Export failed. " + String(error); }
    finally {
      modal.setBusy(false);
      controls.forEach(control => control.disabled = false);
      remove.disabled = !list.value;
    }
  };
  return open;
}
