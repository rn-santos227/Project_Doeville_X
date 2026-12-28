import type { StudioProject } from "../../../../../shared/contracts.js";
import { createModal } from "../../../../components/ui-modal/ui-modal.component.js";
import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { assetMediaUrl, savePaintArtwork } from "../../../../services/studio-api.js";
import { button, el, input } from "../../paint-dom.js";
import { decodeArtwork, encodeArtwork } from "../../paint-model.js";
import type { Artwork, AssetOrigin } from "../../paint-model.js";
import { artworkFromPNG } from "../paint-files/paint-files.js";

export async function readProjectArtwork(project: StudioProject, id: string) {
  const asset = project.project.assets.find(item => item.id === id && item.available);
  if (!asset) throw new Error("Project image unavailable.");
  const layered = await fetch(`/api/artwork/${encodeURIComponent(id)}?project=${project.revision}`);
  let next: Artwork;
  if (layered.ok) next = decodeArtwork(await layered.text());
  else {
    if (layered.status !== 404) throw new Error("The project changed. Refresh and reopen the asset.");
    const response = await fetch(assetMediaUrl(id, project.revision));
    if (!response.ok) throw new Error("Could not open this graphics source.");
    next = await artworkFromPNG(await response.blob(), id);
  }
  next.origin = { project: project.project.root, id, sha256: asset.sha256, source: asset.source };
  return next;
}

interface Options {
  artwork(): Artwork; project(): StudioProject | undefined; ready(): boolean; png(): Promise<Blob>;
  replace(art: Artwork): void; saved(data: StudioProject, id: string): void;
  originChanged(origin: AssetOrigin): void; error(error?: unknown): void;
}
export function mountPaintProject(options: Options) {
  const images = el<HTMLSelectElement>("project-image");
  const modal = createModal({ id: "paint-publish-dialog", title: "Save to Project", description: "Save the visible PNG and editable layers. Play rebuilds the project with your saved graphics.", content: el<HTMLTemplateElement>("publish-form") });
  const form = el<HTMLFormElement>("publish-settings");
  const mode = el<HTMLSelectElement>("publish-mode"), kind = el<HTMLSelectElement>("publish-kind");
  let loadToken = 0, busy = false;
  function origin() { const value = options.artwork().origin; return value?.project === options.project()?.project.root ? value : undefined; }
  function showSaveError(value?: unknown) { el("publish-error").hidden = !value; el("publish-error").textContent = value instanceof Error ? value.message : String(value ?? ""); }
  function renderMode() {
    const existing = origin(), updating = mode.value === "update" && existing;
    const asset = options.project()?.project.assets.find(item => item.id === existing?.id);
    input("publish-id").readOnly = Boolean(updating);
    input("publish-id").value = updating ? existing.id : options.artwork().name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 64) || "sprite";
    kind.disabled = Boolean(updating); kind.value = updating ? asset?.type ?? "texture" : "texture";
    el("publish-grid").hidden = kind.value !== "tileset";
    el("publish-destination").textContent = updating ? `Update ${existing.id}. Existing references keep the same asset ID.` : "Create a registered asset in artwork/studio/. Use its ID in a sprite or scene.";
  }
  async function openAsset(id: string) {
    const project = options.project(); if (!project || !options.ready() || busy) return;
    const asset = project.project.assets.find(item => item.id === id);
    if (!asset || !asset.available || !["texture", "tileset"].includes(asset.type)) { options.error(new Error("Choose an available graphics asset.")); return; }
    const token = ++loadToken; button("project-open").disabled = true; options.error();
    try {
      const next = await readProjectArtwork(project, id);
      if (token !== loadToken || options.project()?.revision !== project.revision) return;
      if (asset.tileSize) { input("cell-width").value = String(asset.tileSize[0]); input("cell-height").value = String(asset.tileSize[1]); }
      options.replace(next);
    } catch (error) { if (token === loadToken) options.error(error); }
    finally { if (token === loadToken) button("project-open").disabled = !images.value; }
  }
  setButtonIcon(button("project-open"), "pencil-line", "Edit Project Image").addEventListener("click", () => void openAsset(images.value));
  setButtonIcon(button("publish"), "save", "Save to Project").addEventListener("click", () => {
    if (!options.ready() || busy || !options.project()) return;
    const existing = origin();
    mode.querySelector<HTMLOptionElement>('option[value="update"]')!.disabled = !existing;
    mode.value = existing ? "update" : "create";
    el("publish-project").textContent = options.project()!.project.title;
    input("publish-cell-width").value = input("cell-width").value; input("publish-cell-height").value = input("cell-height").value;
    showSaveError(); renderMode(); modal.open(button("publish"));
  });
  mode.addEventListener("change", renderMode);
  kind.addEventListener("change", () => { el("publish-grid").hidden = kind.value !== "tileset"; });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const project = options.project(); if (!project || busy || !options.ready()) return;
    const existing = origin(), id = input("publish-id").value;
    const updating = mode.value === "update";
    if (updating && (!existing || existing.id !== id)) { showSaveError(new Error("Reopen the asset before updating it.")); return; }
    const asset = project.project.assets.find(item => item.id === existing?.id);
    const type = (updating ? asset?.type : kind.value) as "texture" | "tileset";
    const tileSize = updating ? asset?.tileSize : [Number(input("publish-cell-width").value), Number(input("publish-cell-height").value)] as [number, number];
    const artwork = encodeArtwork(options.artwork());
    busy = true; modal.setBusy(true); button("publish-submit").disabled = true; showSaveError();
    void (async () => {
      try {
        const blob = await options.png(), bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = ""; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        const data = await savePaintArtwork({ id, mode: updating ? "update" : "create", kind: type, expectedHash: updating ? existing!.sha256 : undefined, expectedSource: updating ? existing!.source : undefined, tileSize: type === "tileset" ? tileSize : undefined, png: btoa(binary), artwork }, project.revision);
        const savedAsset = data.project.assets.find(item => item.id === id)!;
        options.originChanged({ project: data.project.root, id, sha256: savedAsset.sha256, source: savedAsset.source });
        options.saved(data, id);
        modal.close(); el("project-status").textContent = `Saved ${id}. Use Play to build these graphics.`;
      } catch (error) { showSaveError(error); }
      finally { busy = false; modal.setBusy(false); button("publish-submit").disabled = false; }
    })();
  });
  return {
    openAsset,
    setProject(project: StudioProject) {
      ++loadToken; const selected = images.value;
      images.replaceChildren(...project.project.assets.filter(asset => asset.available && ["texture", "tileset"].includes(asset.type)).map(asset => {
        const option = document.createElement("option"); option.value = asset.id; option.textContent = asset.id; return option;
      }));
      if ([...images.options].some(option => option.value === selected)) images.value = selected;
      button("project-open").disabled = !images.value;
      render();
    },
    close() { ++loadToken; if (!busy) modal.close(); el("project-status").textContent = ""; },
    render,
  };
  function render() { el("target").textContent = origin() ? `Editing ${origin()!.id}` : "New artwork"; }
}
