import { createIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { savePaintArtwork } from "../../../../services/studio-api.js";
import { button, el, input } from "../../paint-dom.js";
import { encodeArtwork, type Artwork, type Box } from "../../paint-model.js";
import { canvasPNG } from "../paint-files/paint-files.js";
import { mergeFrame } from "./frame-model.js";

export interface FrameSource {
  sheet: Artwork;
  box: Box;
  number: number;
  revision: number;
  local?: boolean;
}

export function mountFrameControls(apply: () => void, cancel: () => void) {
  const bar = el("frame-bar");
  button("frame-apply").prepend(createIcon("save"));
  button("frame-cancel").prepend(createIcon("x"));
  button("frame-apply").onclick = apply;
  button("frame-cancel").onclick = cancel;

  return (session: FrameSource | undefined, pending: boolean) => {
    bar.hidden = !session;
    document.querySelector<HTMLElement>(".paint-document")!.hidden = !!session;
    button("strip-open").disabled = !!session || pending;
    if (!session) return;
    const { sheet, box, number } = session;
    el("frame-title").textContent = `${sheet.origin?.id ?? sheet.name} · Frame ${number} · ${box.width} × ${box.height} at (${box.x}, ${box.y})`;
    el("frame-note").textContent = session.local ? "Apply returns all edited frames to the sheet. Save the sheet to keep your changes." : "Apply saves all edited cells to the project, updating every clip that uses them.";
    el("target").textContent = "Editing source pixels";
    button("frame-apply").disabled = pending;
    for (const id of ["publish", "open", "new", "resize", "crop", "project-open", "slice-extract",
      "layer-group", "layer-add", "layer-copy", "layer-up", "layer-down", "layer-merge", "layer-delete"]) button(id).disabled = true;
    el<HTMLSelectElement>("layer-blend").disabled = button("blend-reset").disabled = true;
    input("layer-name").disabled = input("opacity").disabled = true;
    for (const row of el("layers").querySelectorAll<HTMLElement>(".paint-layer-row, .paint-group-row")) {
      row.draggable = false;
      for (const control of row.querySelectorAll<HTMLButtonElement>("button:not(.paint-layer-select, .paint-alpha-lock, .paint-group-expand), input")) control.disabled = true;
    }
  };
}

export async function saveFrame(session: FrameSource, frame: Artwork, draw: (art: Artwork, target: HTMLCanvasElement) => void) {
  const art = mergeFrame(session.sheet, frame, session.box);
  return saveSheetArtwork(art, session.revision, draw);
}

export async function saveSheetArtwork(art: Artwork, revision: number, draw: (art: Artwork, target: HTMLCanvasElement) => void,
    layout?: import("../../../animation/components/animation-sheet/layout.js").Layout) {
  const origin = art.origin!;
  const canvas = document.createElement("canvas");
  draw(art, canvas);
  const bytes = new Uint8Array(await (await canvasPNG(canvas)).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return savePaintArtwork({ id: origin.id, mode: "update", kind: "texture", expectedHash: origin.sha256,
    expectedSource: origin.source, png: btoa(binary), artwork: encodeArtwork(art), layout }, revision);
}
