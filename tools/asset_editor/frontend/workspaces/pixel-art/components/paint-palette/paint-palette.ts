import type { StudioProject } from "../../../../../shared/contracts.js";
import { maxColors, validatePalette, type Palette, type PaletteResponse } from "./palettes.js";
import { swatches } from "./swatches.js";
import { createIcon, setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { createModal } from "../../../../components/ui-modal/ui-modal.component.js";
import { projectPalettes } from "../../../../services/studio-api.js";
import { button, el, input } from "../../paint-dom.js";
import { readProjectArtwork } from "../paint-project/paint-project.js";
import { createRenderer } from "../../paint-render.js";
import { extractColors, parsePalette, ramp } from "./palette-model.js";

interface Options {
  canvas: HTMLCanvasElement;
  setColor(hex: string, alpha: number): void;
  attempt(action: () => void): void;
  swap(source: string[], target: string[]): void;
}

export function mountPalettes(options: Options) {
  const trigger = button("manage-palettes");
  button("add-color").title = "Keep color in local swatches";
  trigger.prepend(createIcon("palette"));
  const modal = createModal({ id: "palette-manager", title: "Manage palettes", content: el<HTMLTemplateElement>("palette-template") });
  const root = modal.element.querySelector<HTMLElement>(".palette-editor")!;
  for (const b of root.querySelectorAll<HTMLButtonElement>("button[data-icon]")) {
    if (b.title) setButtonIcon(b, b.dataset.icon!, b.title);
    else b.prepend(createIcon(b.dataset.icon!));
  }
  const select = (id: string) => el<HTMLSelectElement>("palette-" + id);
  const choice = select("choice"), source = select("source"), original = select("original");
  const btn = (id: string) => button("palette-" + id);
  const name = input("palette-name"), color = input("palette-color"), hex = input("palette-hex");
  const status = el("palette-status"), file = input("palette-file");
  const storage = "doeville-paint-palette";
  let local = ["#101415", "#ffffff", "#b7ed9c", "#638b5a", "#ffd6a5", "#e67575", "#9f456a", "#654567", "#7ccbe8", "#4778ad", "#363c7d", "#d8b3ef", "#f2d56b", "#ba854f", "#78634c", "#a7b1ad"];
  try {
    local = validatePalette({ name: "Local", colors: JSON.parse(localStorage.getItem(storage) ?? "null") }).colors;
  } catch { /* Use defaults when no browser palette is available. */ }
  let project: StudioProject | undefined, data: PaletteResponse | undefined;
  let colors: string[] = [], index = 0, loadError = "";
  const preference = () => storage + ":" + project?.project.root;
  function remember() {
    try { localStorage.setItem(preference(), choice.value); } catch { /* Session only. */ }
  }
  const library = () => data?.library.palettes ?? [];
  const active = () => library().find(p => p.name === choice.value);
  const entries = () => library().map(p => new Option(p.name, p.name));
  function render(selected = "") {
    choice.replaceChildren(new Option("Local swatches", ""), ...entries());
    choice.value = selected;
    if (!active()) choice.value = "";
    const list = active()?.colors ?? local;
    swatches(el("palette"), list, i => options.setColor(list[i]!, 255));
  }
  function use(list: string[]) {
    local = [...list];
    try { localStorage.setItem(storage, JSON.stringify(local)); } catch { /* Session only. */ }
    render();
    remember();
  }
  choice.onchange = () => { render(choice.value); remember(); };
  button("add-color").onclick = () => {
    const list = local, next = input("color").value;
    if (list.includes(next)) { render(); remember(); return; }
    if (list.length >= maxColors) return alert("Remove a swatch before adding another color.");
    use([...list, next]);
  };

  function message(text: string, error = false) {
    status.textContent = text;
    status.dataset.error = String(error);
  }
  function pick(value: string) { color.value = hex.value = value; }
  function refresh(i: number) {
    index = Math.min(Math.max(0, i), colors.length - 1);
    pick(colors[index] ?? input("color").value);
    swatches(el("palette-draft"), colors, refresh, index);
    btn("left").disabled = index <= 0;
    btn("right").disabled = index < 0 || index === colors.length - 1;
    btn("remove").disabled = btn("replace").disabled = index < 0;
    btn("delete").disabled = !active() || name.value !== active()?.name;
    btn("save").disabled = !data || !colors.length;
    message(loadError || colors.length + " / " + maxColors + " colors · Edit a swatch and choose Replace.", !!loadError);
  }
  function run(action: () => void | Promise<void>) {
    return async () => {
      modal.setBusy(true);
      root.inert = true;
      try { await action(); }
      catch (error) { message((error as Error).message, true); }
      finally { root.inert = false; modal.setBusy(false); }
    };
  }
  trigger.onclick = () => options.attempt(() => {
    name.value = active()?.name ?? "";
    colors = [...(active()?.colors ?? local)];
    original.replaceChildren(new Option("Local swatches", ""), ...entries());
    original.value = choice.value;
    source.replaceChildren(new Option("Current artwork", ""), ...(project?.project.assets ?? [])
      .filter(a => a.available && (a.type === "texture" || a.type === "tileset")).map(a => new Option(a.id, a.id)));
    root.querySelector("details")!.open = false;
    refresh(0);
    modal.open(trigger);
    el("palette-draft").scrollTop = 0;
  });
  name.oninput = () => { btn("delete").disabled = !active() || name.value !== active()?.name; };
  color.oninput = () => { hex.value = color.value; };
  hex.oninput = () => { if (/^#[a-f0-9]{6}$/i.test(hex.value)) color.value = hex.value; };
  btn("new").onclick = () => { name.value = ""; colors = []; refresh(0); name.focus(); };
  function append(list: string[]) {
    if (colors.length + list.length > maxColors) throw new Error("A palette holds up to 256 colors.");
    colors.push(...list);
    refresh(colors.length - 1);
    el("palette-draft").lastElementChild?.scrollIntoView({ block: "nearest" });
  }
  for (const id of ["add", "replace"]) btn(id).onclick = run(() => {
    if (!/^#[a-f0-9]{6}$/i.test(hex.value)) throw new Error("Enter a swatch color like #131d31.");
    const value = hex.value.toLowerCase();
    if (id === "add") append([value]);
    else { colors[index] = value; refresh(index); }
  });
  for (const [id, delta] of [["left", -1], ["right", 1]] as const) btn(id).onclick = () => {
    colors.splice(index + delta, 0, colors.splice(index, 1)[0]!);
    refresh(index + delta);
  };
  btn("remove").onclick = () => { colors.splice(index, 1); refresh(index); };
  btn("ramp").onclick = run(() => append(ramp(input("ramp-from").value, input("ramp-to").value, input("ramp-steps").valueAsNumber)));
  btn("extract").onclick = run(async () => {
    let canvas = options.canvas;
    if (source.value && project) {
      canvas = document.createElement("canvas");
      createRenderer()(await readProjectArtwork(project, source.value), canvas);
    }
    colors = extractColors(canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data);
    if (source.value && !name.value.trim()) name.value = source.value.slice(0, 64);
    refresh(0);
    message(colors.length + " colors extracted · Most frequent first, up to 256.");
  });
  btn("import").onclick = () => { file.value = ""; file.click(); };
  file.onchange = run(async () => {
    const selected = file.files?.[0];
    if (!selected) return;
    if (selected.size > 65536) throw new Error("Choose a palette file under 64 KB.");
    const parsed = parsePalette(await selected.text(), selected.name.replace(/\.[^.]+$/, "").slice(0, 64));
    colors = parsed.colors; name.value = parsed.name;
    refresh(0);
  });
  btn("export").onclick = run(() => {
    const palette = validatePalette({ name: name.value.trim() || "Palette", colors });
    const json = select("format").value === "JSON";
    const blob = new Blob([json ? JSON.stringify(palette, null, 2) : colors.join("\n") + "\n"]);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = palette.name.replace(/[^\w.-]/g, "_") + (json ? ".json" : ".hex");
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  btn("swap").onclick = run(() => {
    const from = library().find(p => p.name === original.value)?.colors ?? local;
    options.swap(from, colors);
    modal.close();
  });
  btn("use").onclick = run(() => {
    use(validatePalette({ name: "Local", colors }).colors);
    modal.close();
  });
  async function save(remove: boolean) {
    if (!data || !project) throw new Error("Reload the project palettes first.");
    const next: Palette = validatePalette({ name: name.value, colors: remove ? active()!.colors : colors });
    const palettes = [...library()];
    const i = palettes.findIndex(p => p.name.toLowerCase() === next.name.toLowerCase());
    if (i >= 0) {
      if (!confirm((remove ? "Delete" : "Replace") + " project palette “" + palettes[i]!.name + "”?")) return;
      if (remove) palettes.splice(i, 1);
      else palettes[i] = next;
    } else if (!remove) palettes.push(next);
    data = await projectPalettes(project.revision, { token: data.token, library: { version: 1, palettes } });
    render(remove ? "" : next.name);
    remember();
    modal.close();
  }
  btn("delete").onclick = run(() => save(true));
  btn("save").onclick = run(() => save(false));
  render();
  return async (next: StudioProject) => {
    const same = project?.project.root === next.project.root;
    project = next;
    if (same && data) return;
    data = undefined; loadError = "";
    render();
    trigger.disabled = true;
    try {
      const result = await projectPalettes(next.revision);
      if (project === next) {
        data = result;
        let selected = "";
        try { selected = localStorage.getItem(preference()) ?? ""; } catch { /* Session only. */ }
        render(selected);
      }
    } catch (error) {
      if (project === next) loadError = (error as Error).message;
    } finally { if (project === next) trigger.disabled = false; }
  };
}
