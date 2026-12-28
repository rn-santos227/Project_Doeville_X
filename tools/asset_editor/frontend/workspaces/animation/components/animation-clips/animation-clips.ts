import { mountStatePreview } from "../animation-states/preview.js";
import { projectClips } from "../../../../services/studio-api.js";
import { checkTexture, decodeAnimation, type AnimationDocument } from "../../document.js";

interface Editor {
  image(): HTMLImageElement | undefined;
  serialize(): string;
  replace(doc: AnimationDocument): void;
  stop(): void;
}

// Playback and editor selection do not change the saved clip.
function content(doc: AnimationDocument) {
  return JSON.stringify({ ...doc, index: 0, active: 0 });
}

export function mountClips(editor: Editor) {
  const select = document.querySelector<HTMLSelectElement>("#anim-clips")!;
  const name = document.querySelector<HTMLInputElement>("#anim-name")!;
  const message = document.getElementById("anim-clip-status")!;
  const button = (id: string) => document.querySelector<HTMLButtonElement>("#anim-" + id + "-clip")!;
  const save = button("save"), create = button("new"), duplicate = button("duplicate");
  const preview = button("preview");
  const states = mountStatePreview(preview);
  preview.onclick = () => {
    const image = editor.image();
    if (!image || !library || busy) return;
    editor.stop();
    try { states.open(library.clips, name.value, image, asset); }
    catch (error) { report(error); }
  };
  const refresh = document.querySelector<HTMLButtonElement>("#anim-refresh-clips")!;
  let generation = 0;
  let library: Awaited<ReturnType<typeof projectClips>> | undefined;
  let asset = "", revision = 0, busy = false;
  let currentName = "";

  function controls() {
    preview.disabled = select.disabled = busy || !library?.clips.length;
    refresh.disabled = busy || !asset;
    save.disabled = busy || !library;
    create.disabled = duplicate.disabled = busy || !asset;
  }
  function sync(text: string) {
    if (!library || busy) return;
    const doc = decodeAnimation(text);
    const match = library.clips.find(clip => clip.name === doc.name);
    const clean = match && content(match) === content(doc);
    currentName = clean ? doc.name : "";
    select.value = currentName;
    message.textContent = clean ? "Saved in project" : match ? "Unsaved changes" : "Browser draft";
  }
  function open(doc: AnimationDocument) {
    const current = decodeAnimation(editor.serialize());
    checkTexture(doc, asset, current.width, current.height);
    if (!currentName && current.frames.length && !confirm("Replace the unsaved draft? You can undo this change.")) return false;
    editor.replace(structuredClone(doc));
    return true;
  }
  function report(error: unknown) {
    message.textContent = error instanceof Error ? error.message : "Could not access clips.";
  }
  async function request(write: boolean, autoOpen = false) {
    if (!asset || busy) return;
    const ticket = generation;
    try {
      const text = editor.serialize();
      const doc = decodeAnimation(text);
      if (write) {
        if (!doc.frames.length || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(doc.name)) {
          throw new Error("Add frames and use a clip name like walk_left.");
        }
        if (library?.clips.some(c => c.name === doc.name) && !currentName &&
            !confirm("Update the saved project clip “" + doc.name + "”?")) return;
      }
      busy = true;
      controls();
      message.textContent = write ? "Saving clip…" : "Reading clips…";
      const result = await projectClips(asset, revision, write ? text : undefined, library?.token);
      if (ticket !== generation) return;
      library = result;
      select.replaceChildren(new Option("Current draft", ""), ...result.clips.map(c => new Option(c.name, c.name)));
      select.options[0]!.disabled = true;
      busy = false;
      if (autoOpen && result.clips[0] && editor.serialize() === text) open(result.clips[0]);
      sync(editor.serialize());
    } catch (error) {
      if (ticket === generation) report(error);
    } finally {
      if (ticket === generation) { busy = false; controls(); }
    }
  }
  function reset() {
    states.close();
    generation++;
    library = undefined;
    currentName = asset = "";
    busy = false;
    select.replaceChildren(new Option("Current draft", ""));
    message.textContent = "";
    controls();
  }
  select.onchange = () => {
    const clip = library?.clips.find(c => c.name === select.value);
    try {
      if (clip && open(clip)) return;
    } catch (error) { report(error); }
    select.value = currentName;
  };
  for (const control of [create, duplicate]) control.onclick = () => {
    try {
      const doc = decodeAnimation(editor.serialize());
      const stem = control === create ? "clip" : doc.name.slice(0, 54) + "_copy";
      let candidate = stem;
      for (let i = 2; candidate === doc.name || library?.clips.some(c => c.name === candidate); i++) candidate = stem + "_" + i;
      if (control === create) {
        if (!currentName && doc.frames.length && !confirm("Start a new clip? You can undo to recover the unsaved draft.")) return;
        doc.frames = [];
        doc.layers = [{ name: "Layer 1", visible: true, keys: [] }];
        doc.active = doc.index = 0;
      }
      doc.name = candidate;
      editor.replace(doc);
      name.focus();
      name.select();
    } catch (error) { report(error); }
  };
  save.onclick = () => { editor.stop(); void request(true); };
  refresh.onclick = () => void request(false);
  return { reset, sync, closePreview: states.close, connect(id: string, rev: number, autoOpen: boolean) {
    asset = id;
    revision = rev;
    void request(false, autoOpen);
  } };
}
