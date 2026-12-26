import { createButton } from "../../components/ui-button/ui-button.component.js";
import type { StudioProject } from "../../../shared/contracts.js";
import { assetMediaUrl } from "../../services/studio-api.js";
import { exportLua, frameAt, limit, sliceSheet, type Frame } from "./clip.js";
import { checkTexture, decodeAnimation, draftKey, type AnimationDocument } from "./document.js";

export function mountAnimation() {
  const get = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById("anim-" + id) as T;
  const input = (id: string) => get<HTMLInputElement>(id);
  const button = (id: string) => get<HTMLButtonElement>(id);
  const source = get<HTMLSelectElement>("source");
  const sheet = get<HTMLCanvasElement>("sheet");
  const stage = get<HTMLCanvasElement>("stage");
  const track = get("track");
  const duration = input("duration");
  const loop = input("loop");
  let image: HTMLImageElement | undefined;
  let cells: Frame[] = [];
  let frames: Frame[] = [];
  let index = 0;
  let timer = 0;
  let version = "";
  const status = get("status");
  const file = input("file");
  let projectKey = "";
  let ready = false;

  function serialize() {
    const doc: AnimationDocument = {
      version: 1, asset: source.value, width: image!.naturalWidth, height: image!.naturalHeight,
      w: input("w").valueAsNumber, h: input("h").valueAsNumber, ms: input("ms").valueAsNumber,
      name: input("name").value, loop: loop.checked, onion: input("onion").checked, frames, index
    };
    const text = JSON.stringify(doc);
    decodeAnimation(text);
    return text;
  }

  function saveDraft() {
    if (!ready) return;
    let text: string;
    try { text = serialize(); }
    catch {
      status.textContent = "Check cell sizes and timing to resume autosave.";
      return;
    }
    try {
      localStorage.setItem(draftKey(projectKey, source.value), text);
      localStorage.setItem(draftKey(projectKey, ""), source.value);
      status.textContent = "Draft saved in this browser";
    } catch {
      status.textContent = "Browser storage unavailable. Use Save Animation.";
    }
  }

  function restore(doc?: AnimationDocument) {
    frames = doc?.frames ?? [];
    index = doc?.index ?? 0;
    input("name").value = doc?.name ?? "walk";
    loop.checked = doc?.loop ?? true;
    input("onion").checked = doc?.onion ?? true;
    input("w").value = String(doc?.w ?? image!.naturalWidth);
    input("h").value = String(doc?.h ?? image!.naturalHeight);
    input("ms").value = String(doc?.ms ?? 100);
    grid();
    render(false);
  }

  button("save").onclick = () => {
    try {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([serialize()], { type: "application/json" }));
      link.download = (input("name").value.replace(/[^a-z0-9_-]/gi, "_") || "clip") + ".animation.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      status.textContent = "Downloaded " + link.download;
    } catch { status.textContent = "Check cell sizes and timing before saving."; }
  };
  button("load").onclick = () => file.click();
  file.onchange = async () => {
    const selected = file.files?.[0];
    file.value = "";
    const target = image;
    if (!selected || !target || !ready) return;
    try {
      if (selected.size > 1024 * 1024) throw new Error("Animation files must be under 1 MB.");
      const doc = decodeAnimation(await selected.text());
      if (target !== image) return;
      checkTexture(doc, source.value, target.naturalWidth, target.naturalHeight);
      if (frames.length && !confirm("Replace this texture's current draft with the loaded animation?")) return;
      restore(doc);
      get("error").textContent = "";
      saveDraft();
    } catch (error) {
      if (target === image) status.textContent = error instanceof SyntaxError ? "Invalid animation JSON." : (error as Error).message;
    }
  };
  input("name").oninput = saveDraft;
  loop.onchange = saveDraft;

  function draw(canvas: HTMLCanvasElement, frame: Frame, alpha = 1) {
    if (!image) return;
    const ctx = canvas.getContext("2d")!;
    const scale = Math.min(canvas.width / frame.w, canvas.height / frame.h);
    const w = Math.round(frame.w * scale), h = Math.round(frame.h * scale);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = alpha;
    ctx.drawImage(image, frame.x, frame.y, frame.w, frame.h,
      Math.floor((canvas.width - w) / 2), Math.floor((canvas.height - h) / 2), w, h);
    ctx.globalAlpha = 1;
  }

  function preview() {
    stage.getContext("2d")!.clearRect(0, 0, stage.width, stage.height);
    const frame = frames[index];
    if (frame) {
      if (!timer && input("onion").checked) {
        if (index > 0) draw(stage, frames[index - 1]!, .28);
        if (frames[index + 1]) draw(stage, frames[index + 1]!, .16);
      }
      draw(stage, frame);
    }
    track.querySelector('[aria-pressed=true]')?.setAttribute("aria-pressed", "false");
    const active = track.children[index] as HTMLElement | undefined;
    active?.setAttribute("aria-pressed", "true");
    if (active) {
      const delta = active.getBoundingClientRect().left - track.getBoundingClientRect().left;
      if (delta < 0 || delta + active.offsetWidth > track.clientWidth) track.scrollLeft += delta;
    }
    get("count").textContent = frame ? `${index + 1} / ${frames.length} · ${frame.duration} ms` : "No frames";
    duration.value = frame ? String(frame.duration) : "";
    duration.disabled = !frame || !!timer;
    for (const id of ["prev", "next", "play", "copy", "remove", "export"]) button(id).disabled = !frame;
    button("copy").disabled ||= frames.length >= limit;
    button("left").disabled = index === 0;
    button("right").disabled = index >= frames.length - 1;
    button("play").textContent = timer ? "Pause" : "Play";
  }

  function stop() {
    cancelAnimationFrame(timer);
    timer = 0;
    preview();
  }

  function render(persist = true) {
    track.replaceChildren();
    frames.forEach((frame, i) => {
      const item = createButton();
      const thumb = document.createElement("canvas");
      thumb.width = thumb.height = 44;
      draw(thumb, frame);
      item.append(thumb, `${i + 1} · ${frame.duration}ms`);
      item.onclick = () => { index = i; stop(); saveDraft(); };
      track.append(item);
    });
    stop();
    if (persist) saveDraft();
  }

  button("play").onclick = () => {
    if (timer) return stop();
    if (index === frames.length - 1) index = 0;
    const start = performance.now() - frames.slice(0, index).reduce((sum, f) => sum + f.duration, 0);
    function tick(now: number) {
      const next = frameAt(frames, now - start, loop.checked);
      if (next < 0) {
        index = frames.length - 1;
        return stop();
      }
      timer = requestAnimationFrame(tick);
      if (index !== next) { index = next; preview(); }
    }
    timer = requestAnimationFrame(tick);
    preview();
  };
  input("onion").onchange = () => { preview(); saveDraft(); };
  for (const step of [-1, 1]) {
    button(step < 0 ? "prev" : "next").onclick = () => {
      index = (index + step + frames.length) % frames.length;
      stop();
      saveDraft();
    };
    button(step < 0 ? "left" : "right").onclick = () => {
      const frame = frames.splice(index, 1)[0]!;
      index += step;
      frames.splice(index, 0, frame);
      render();
    };
  }
  button("copy").onclick = () => {
    frames.splice(index + 1, 0, { ...frames[index]! });
    index++;
    render();
  };
  button("remove").onclick = () => {
    frames.splice(index, 1);
    index = Math.max(0, Math.min(index, frames.length - 1));
    render();
  };
  duration.onchange = () => {
    if (duration.value && duration.validity.valid) frames[index]!.duration = duration.valueAsNumber;
    render();
  };

  function grid() {
    if (!image?.naturalWidth) return;
    const { naturalWidth: width, naturalHeight: height } = image;
    const scale = Math.min(960 / width, 600 / height);
    sheet.width = Math.max(1, Math.round(width * scale));
    sheet.height = Math.max(1, Math.round(height * scale));
    const ctx = sheet.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, sheet.width, sheet.height);
    cells = [];
    try {
      cells = sliceSheet(width, height, input("w").valueAsNumber, input("h").valueAsNumber, input("ms").valueAsNumber);
      ctx.strokeStyle = "#b7ed9caa";
      for (const { x, y, w, h } of cells) ctx.strokeRect(x * scale, y * scale, w * scale, h * scale);
      get("info").textContent = `${width} × ${height} px · ${cells.length} full cells · partial edges skipped`;
    } catch (error) {
      get("info").textContent = (error as Error).message;
    }
    button("slice").disabled = !cells.length;
  }
  for (const id of ["w", "h", "ms"]) input(id).oninput = () => { grid(); saveDraft(); };
  sheet.onclick = event => {
    if (!image || !cells.length) return;
    if (frames.length >= limit) {
      get("info").textContent = "Timeline full (512 frames).";
      return;
    }
    const x = event.offsetX * image.naturalWidth / sheet.clientWidth;
    const y = event.offsetY * image.naturalHeight / sheet.clientHeight;
    const cell = cells.find(f => x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h);
    if (!cell) return;
    index = frames.push({ ...cell }) - 1;
    render();
  };
  button("slice").onclick = () => {
    if (frames.length && !confirm("Replace the current frames with all full cells?")) return;
    frames = cells.map(cell => ({ ...cell }));
    index = 0;
    render();
  };
  button("export").onclick = () => {
    get("error").textContent = "";
    try {
      const name = input("name").value.trim();
      const lua = exportLua(source.value, name, frames, loop.checked);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([lua], { type: "text/plain" }));
      link.download = name + ".lua";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (error) {
      get("error").textContent = (error as Error).message;
    }
  };

  function setProject({ project, revision, manifest }: StudioProject, selected?: string) {
    const textures = project.assets.filter(asset => asset.available && asset.type === "texture");
    const key = JSON.stringify([manifest, revision, textures]);
    if (key === version && (!selected || selected === source.value)) return;
    version = key;
    let previous = selected ?? (projectKey === manifest ? source.value : "");
    projectKey = manifest;
    try { previous ||= localStorage.getItem(draftKey(manifest, "")) ?? ""; }
    catch { /* Portable files still work when browser storage is blocked. */ }
    source.replaceChildren(...textures.map(asset => new Option(asset.id, asset.id)));
    if (textures.some(asset => asset.id === previous)) source.value = previous;
    source.disabled = !textures.length;
    function load() {
      ready = false;
      button("save").disabled = button("load").disabled = true;
      status.textContent = "";
      image = undefined;
      frames = [];
      cells = [];
      index = 0;
      sheet.width = 0;
      button("slice").disabled = true;
      get("error").textContent = "";
      render();
      const asset = textures.find(entry => entry.id === source.value);
      if (!asset) {
        get("info").textContent = "Import a PNG texture into this project to begin.";
        return;
      }
      get("info").textContent = "Loading texture…";
      const next = new Image();
      image = next;
      next.onload = () => {
        if (image !== next) return;
        let draft: AnimationDocument | undefined;
        try {
          const text = localStorage.getItem(draftKey(manifest, asset.id));
          if (text) {
            const saved = decodeAnimation(text);
            checkTexture(saved, asset.id, next.naturalWidth, next.naturalHeight);
            draft = saved;
          }
          localStorage.setItem(draftKey(manifest, ""), asset.id);
          status.textContent = draft ? "Draft restored" : "Changes autosave in this browser";
        } catch {
          status.textContent = "Draft unavailable or incompatible. Use Load Animation to open a backup.";
        }
        restore(draft);
        ready = true;
        button("save").disabled = button("load").disabled = false;
      };
      next.onerror = () => {
        if (image === next) get("info").textContent = "Texture could not be loaded.";
      };
      next.src = assetMediaUrl(asset.id, revision);
    }
    source.onchange = load;
    load();
  }
  button("slice").disabled = true;
  render();
  return { setProject, stop };
}
