import type { StudioProject } from "../../../../../shared/contracts.js";
import { createModal } from "../../../../components/ui-modal/ui-modal.component.js";
import { createIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { readProjectArtwork } from "../../../pixel-art/components/paint-project/paint-project.js";
import { saveSheetArtwork } from "../../../pixel-art/components/paint-frame/paint-frame.js";
import { createRenderer } from "../../../pixel-art/paint-render.js";
import { draftKey, type AnimationDocument } from "../../document.js";
import { limit } from "../../clip.js";
import { dimensions, remap, type Layout } from "./layout.js";
import { repack } from "./repack.js";

export function mountManager(trigger: HTMLButtonElement, saved: (data: StudioProject) => void) {
  const modal = createModal({ id: "sprite-manager", title: "Manage Sprites",
    description: "Select a sprite to change the source sheet. Applying updates the project clips and current draft.",
    content: document.querySelector<HTMLTemplateElement>("#sprite-manager-template")! });
  const tools = modal.element.querySelector("fieldset")!;
  const grid = tools.querySelector<HTMLElement>(".sprite-grid")!;
  const status = tools.querySelector<HTMLElement>("[role=status]")!;
  const actions = [...tools.querySelectorAll<HTMLButtonElement>("button[data-icon]")];
  for (const action of actions) action.prepend(createIcon(action.dataset.icon!));
  const [blank, copy, left, right, remove, apply] = actions;

  return (project: StudioProject, image: HTMLImageElement, doc: AnimationDocument) => {
    const { width, height, w, h, asset } = doc;
    if (width % w || height % h) throw new Error("Choose cell sizes that divide the whole sheet.");
    const layout: Layout = { width, height, w, h, order: Array.from({ length: width / w * (height / h) }, (_, i) => i) };
    const { order } = layout;
    dimensions(layout);
    let selected = 0;
    const thumbs = order.map((_, i) => {
      const thumb = document.createElement("canvas");
      thumb.width = w;
      thumb.height = h;
      thumb.getContext("2d")!.drawImage(image, i * w % width, Math.floor(i * w / width) * h, w, h, 0, 0, w, h);
      return thumb;
    });
    function render() {
      grid.replaceChildren(...order.map((value, i) => {
        const tile = document.createElement("button");
        tile.className = "ui-button";
        tile.ariaPressed = String(i === selected);
        tile.onclick = () => { selected = i; render(); };
        const preview = document.createElement("canvas");
        const scale = Math.min(1, 96 / Math.max(w, h));
        preview.width = Math.max(1, Math.round(w * scale));
        preview.height = Math.max(1, Math.round(h * scale));
        if (value != null) preview.getContext("2d")!.drawImage(thumbs[value < 0 ? -value - 1 : value]!, 0, 0, preview.width, preview.height);
        tile.append(preview, String(i + 1));
        return tile;
      }));
      grid.children[selected]?.scrollIntoView({ block: "nearest" });
      blank!.disabled = copy!.disabled = order.length >= limit;
      left!.disabled = selected === 0;
      right!.disabled = selected === order.length - 1;
      remove!.disabled = order.length <= 1;
      apply!.disabled = true;
      try {
        const size = dimensions(layout);
        const padding = size.width / w * (size.height / h) - order.length;
        status.textContent = "Sprite " + (selected + 1) + " of " + order.length + " · " + size.width + " × " + size.height +
          (padding ? " · " + padding + " empty cells at end" : "");
        apply!.disabled = size.width === width && size.height === height && order.length === thumbs.length && order.every((v,i) => v === i);
      } catch (error) { status.textContent = (error as Error).message; }
    }
    function insert(value: number | null) {
      order.splice(++selected, 0, value);
      render();
    }
    blank!.onclick = () => insert(null);
    copy!.onclick = () => {
      const value = order[selected]!;
      insert(value === null || value < 0 ? value : -1 - value);
    };
    function move(step: number) {
      const value = order.splice(selected, 1)[0]!;
      selected += step;
      order.splice(selected, 0, value);
      render();
    }
    left!.onclick = () => move(-1);
    right!.onclick = () => move(1);
    remove!.onclick = () => {
      order.splice(selected, 1);
      selected = Math.min(selected, order.length - 1);
      render();
    };
    apply!.onclick = async () => {
      modal.setBusy(true);
      tools.disabled = true;
      try {
        const key = draftKey(project.manifest, asset);
        const draft = JSON.stringify(remap(doc, layout));
        const sheet = await readProjectArtwork(project, asset);
        const result = await saveSheetArtwork(repack(sheet, layout), project.revision, createRenderer(), layout);
        try { localStorage.setItem(key, draft); }
        catch { alert("Sheet saved, but browser storage could not update the draft. Reopen a project clip."); }
        modal.close();
        saved(result);
      } catch (error) { status.textContent = (error as Error).message; }
      finally { tools.disabled = false; modal.setBusy(false); }
    };
    render();
    modal.open(trigger);
  };
}
