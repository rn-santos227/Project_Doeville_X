import { mountEvents } from "./components/animation-events/editor.js";
import { eventPlayer } from "./components/animation-events/events.js";
import { mountGuides } from "./components/animation-guides/editor.js";
import { mountManager } from "./components/animation-sheet/manager.js";
import { mountClips } from "./components/animation-clips/animation-clips.js";
import { mountHistory } from "./components/animation-history/animation-history.js";
import { paintPose } from "./components/animation-stage/paint-pose.js";
import type { Pose, Easing } from "./components/animation-stage/motion.js";
import { tweenAt, tweenThrough } from "./components/animation-timeline/model.js";
import { mountCurve } from "./components/animation-curve/animation-curve.js";
import { defaultCurve } from "./components/animation-curve/bezier.js";
import { mountTransform } from "./components/animation-stage/transform.js";
import { planExport, downloadSheet } from "./components/animation-timeline/export.js";
import { createIcon, setButtonIcon } from "../../components/ui-icon/ui-icon.component.js";
import { mountTimeline } from "./components/animation-timeline/timeline.js";
import { baseLayer, composite, exposure, insertFrame, maxLayers, moveFrame, removeFrame, toggleTween, type Layer } from "./components/animation-timeline/model.js";
import type { StudioProject } from "../../../shared/contracts.js";
import { assetMediaUrl } from "../../services/studio-api.js";
import { exportLua, frameAt, limit, sliceSheet, type Frame } from "./clip.js";
import { checkTexture, decodeAnimation, draftKey, type AnimationDocument } from "./document.js";

export function mountAnimation(saved: (data: StudioProject) => void, editFrame: (id: string, frame: Frame, number: number) => Promise<void>) {
  const get = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById("anim-" + id) as T;
  const input = (id: string) => get<HTMLInputElement>(id);
  const button = (id: string) => get<HTMLButtonElement>(id);
  const source = get<HTMLSelectElement>("source");
  const sheet = get<HTMLCanvasElement>("sheet");
  const stage = get<HTMLCanvasElement>("stage");
  const track = get("track");
  const history = mountHistory(track.closest<HTMLElement>(".workspace")!, text => {
    restore(decodeAnimation(text));
    get("error").textContent = "";
    clips.sync(text);
    saveDraft(true);
  });
  const duration = input("duration");
  const loop = button("loop");
  const onion = button("onion");
  for (const control of get("track").closest(".workspace")!.querySelectorAll<HTMLButtonElement>("button[data-icon]")) {
    if (["up", "down", "delete-layer", "left", "right", "copy", "remove"].includes(control.id.slice(5))) {
      setButtonIcon(control, control.dataset.icon!, control.textContent!);
    } else control.prepend(createIcon(control.dataset.icon!));
  }
  let layers: Layer[] = [baseLayer([])];
  let active = 0;
  let picking = false;
  const timeline = mountTimeline(track, (i, layer) => {
    active = layer ?? active;
    index = i;
    picking = false;
    stop();
    saveDraft(true);
  }, n => {
    layers[n]!.visible = !layers[n]!.visible;
    render();
  }, (n, name) => {
    layers[n]!.name = name;
    render();
  });
  let current: StudioProject;
  const manage = mountManager(button("manage"), saved);
  button("manage").onclick = () => {
    if (!ready || !image) return;
    stop();
    try { manage(current, image, decodeAnimation(serialize())); }
    catch (error) { get("error").textContent = (error as Error).message; }
  };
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
  const clips = mountClips({ image: () => image, serialize, stop, replace(doc) {
    restore(doc);
    get("error").textContent = "";
    saveDraft();
  } });

  function serialize() {
    const doc: AnimationDocument = {
      version: 2, layers, active, asset: source.value, width: image!.naturalWidth, height: image!.naturalHeight,
      w: input("w").valueAsNumber, h: input("h").valueAsNumber, ms: input("ms").valueAsNumber,
      name: input("name").value, loop: loop.ariaPressed === "true", onion: onion.ariaPressed === "true", frames, index
    };
    const text = JSON.stringify(doc);
    decodeAnimation(text);
    return text;
  }

  function saveDraft(navigation = false, group?: string) {
    if (!ready) return;
    let text: string;
    try { text = serialize(); }
    catch {
      status.textContent = "Check cell sizes and timing to resume autosave.";
      return;
    }
    history.save(text, navigation, group);
    if (!navigation) clips.sync(text);
    try {
      localStorage.setItem(draftKey(projectKey, source.value), text);
      localStorage.setItem(draftKey(projectKey, ""), source.value);
      status.textContent = "Draft saved in this browser";
    } catch {
      status.textContent = "Browser storage unavailable. Use Download clip.";
    }
  }

  function restore(doc?: AnimationDocument) {
    frames = doc?.frames ?? [];
    layers = doc?.layers ?? [baseLayer(frames)];
    active = doc?.active ?? 0;
    index = doc?.index ?? 0;
    input("name").value = doc?.name ?? "walk";
    loop.ariaPressed = String(doc?.loop ?? true);
    onion.ariaPressed = String(doc?.onion ?? true);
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
      if (selected.size > 4 * 1024 * 1024) throw new Error("Animation files must be under 4 MB.");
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
  input("name").oninput = () => saveDraft(false, "name");
  for (const toggle of [loop, onion]) toggle.onclick = () => {
    toggle.ariaPressed = String(toggle.ariaPressed !== "true");
    preview();
    saveDraft();
  };

  const syncTransform = mountTransform(stage, (transform, commit) => {
    const key = layers[active]!.keys[index];
    if (!key || timer) return;
    key.transform = transform;
    preview();
    if (commit) saveDraft();
  });
  const easing = get<HTMLSelectElement>("easing");
  const syncCurve = mountCurve((curve, commit) => {
    const span = tweenAt(layers[active]!, index);
    if (!span || easing.disabled || span.key.easing !== "custom") return;
    span.key.curve = curve;
    preview();
    if (commit) saveDraft();
  });
  easing.onchange = () => {
    const span = tweenAt(layers[active]!, index);
    if (!span || timer) return;
    span.key.easing = easing.value as Easing;
    preview();
    saveDraft();
  };
  const endFrame = input("end");
  button("span-create").onclick = () => {
    try {
      index = tweenThrough(layers[active]!, index, endFrame.valueAsNumber - 1);
      render();
    } catch (error) { get("hint").textContent = (error as Error).message; }
  };
  button("tween").onclick = () => {
    try {
      index = toggleTween(frames, layers, active, index);
      render();
    } catch (error) { get("hint").textContent = (error as Error).message; }
  };

  let openingFrame = false;
  button("edit-frame").onclick = async () => {
    const pose = exposure(layers[active]!, index);
    if (!pose || openingFrame || !ready) return;
    stop();
    openingFrame = true;
    button("edit-frame").disabled = true;
    get("error").textContent = "";
    try {
      serialize();
      saveDraft(true);
      await editFrame(source.value, pose, index + 1);
    } catch (error) { get("error").textContent = (error as Error).message; }
    finally { openingFrame = false; preview(); }
  };

  const events = mountEvents(button("events"), get("event-summary"), () => render());
  const editGuides = mountGuides(button("guides"));
  const showGuides = button("show-guides");
  showGuides.onclick = () => {
    showGuides.ariaPressed = String(showGuides.ariaPressed !== "true");
    preview();
  };
  button("guides").onclick = () => {
    stop();
    const layer = layers[active]!;
    const pose = exposure(layer, index);
    if (!image || !pose) return;
    editGuides(image, pose, layer.guides?.[index] ?? null, value => {
      layer.guides ??= Array(frames.length).fill(null);
      layer.guides[index] = value;
      showGuides.ariaPressed = "true";
      render();
    });
  };

  function preview() {
    const layer = layers[active]!;
    const key = layer.keys[index];
    const span = tweenAt(layer, index);
    button("edit-frame").disabled = openingFrame || !ready || !exposure(layer, index);
    const inside = !!span && span.start < index && index < span.end;
    const pose = exposure(layer, index);
    const guides = layer.guides?.[index];
    button("guides").disabled = !!timer || !pose || !layer.visible;
    get("guide-summary").textContent = pose && guides ? "Pivot " + +(guides.pivot.x * pose.w).toFixed(2) + ", " +
      +(guides.pivot.y * pose.h).toFixed(2) + " · Boxes " + guides.boxes.length : "";
    syncTransform(pose && guides ? { ...pose, guides } : pose, !timer && layer.visible && !!key && !inside);
    endFrame.min = String(index + 2);
    endFrame.max = String(frames.length);
    if (Number(endFrame.value) < index + 2 || Number(endFrame.value) > frames.length) endFrame.value = String(frames.length);
    endFrame.disabled = button("span-create").disabled = !!timer || !key || !layer.visible ||
      !!key.tween || inside || index >= frames.length - 1;
    easing.disabled = !span || !!timer || !layer.visible;
    easing.value = span?.key.easing ?? "linear";
    syncCurve(span?.key.easing === "custom" ? span.key.curve ?? defaultCurve : undefined,
      span ? (index - span.start) / (span.end - span.start) : 0, easing.disabled);
    get("span").textContent = span ? `Frames ${span.start + 1}–${span.end + 1}` : "Select a tween";
    button("tween").ariaPressed = String(!!key && !!key.tween);
    get("hint").textContent = timer ? "Playing" : !layer.visible ? "Show this layer to edit it."
      : inside ? "Sprite pose follows the tween. Use Keyframe to split the motion here."
      : !key ? "Select or add a keyframe to transform a sprite."
      : "Drag to move, drag up or down to scale, or drag around the pivot to rotate. Motion tween selects the end key for editing.";
    const draw = (i: number, alpha = 1) => {
      if (!image) return;
      for (const pose of composite(layers, i)) paintPose(stage.getContext("2d")!, image, pose, 0, 0, stage.width, stage.height, alpha, alpha === 1 && showGuides.ariaPressed === "true");
    };
    stage.getContext("2d")!.clearRect(0, 0, stage.width, stage.height);
    const frame = frames[index];
    if (frame) {
      if (!timer && onion.ariaPressed === "true") {
        draw(index - 1, .28);
        if (index + 1 < frames.length) draw(index + 1, .16);
      }
      draw(index);
    }
    events.sync(frame, index, !!timer);
    timeline.position(index, active);
    get("count").textContent = frame ? `${index + 1} / ${frames.length} · ${frame.duration} ms` : "No frames";
    duration.value = frame ? String(frame.duration) : "";
    duration.disabled = !frame || !!timer;
    for (const id of ["prev", "next", "play", "copy", "remove", "export"]) button(id).disabled = !frame;
    button("copy").disabled ||= frames.length >= limit;
    button("left").disabled = index === 0;
    button("right").disabled = index >= frames.length - 1;
    button("play").replaceChildren(createIcon(timer ? "pause" : "play"), timer ? "Pause" : "Play");
    button("add-layer").disabled = !ready || layers.length >= maxLayers;
    button("delete-layer").disabled = layers.length === 1;
    button("up").disabled = active === layers.length - 1;
    button("down").disabled = active === 0;
    button("hold").disabled = button("copy").disabled;
    for (const id of ["key", "blank", "clear", "png"]) button(id).disabled = !frame;
    button("key").ariaPressed = String(picking);
  }

  function stop() {
    cancelAnimationFrame(timer);
    timer = 0;
    preview();
  }

  function render(persist = true) {
    timeline.build(layers, frames);
    picking = false;
    stop();
    if (persist) saveDraft();
  }

  button("play").onclick = () => {
    picking = false;
    if (timer) return stop();
    if (index === frames.length - 1) index = 0;
    const offset = frames.slice(0, index).reduce((sum, f) => sum + f.duration, 0);
    const start = performance.now() - offset;
    const fire = eventPlayer(frames, index, events.fire);
    events.start();
    fire(offset, loop.ariaPressed === "true");
    function tick(now: number) {
      const elapsed = Math.max(offset, now - start);
      fire(elapsed, loop.ariaPressed === "true");
      const next = frameAt(frames, elapsed, loop.ariaPressed === "true");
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
  for (const step of [-1, 1]) {
    button(step < 0 ? "prev" : "next").onclick = () => {
      picking = false;
      index = (index + step + frames.length) % frames.length;
      stop();
      saveDraft(true);
    };
    button(step < 0 ? "left" : "right").onclick = () => {
      moveFrame(frames, layers, index, index + step);
      index += step;
      render();
    };
  }
  for (const id of ["copy", "hold"]) button(id).onclick = () => {
    insertFrame(frames, layers, index, id === "copy");
    index++;
    render();
  };
  button("remove").onclick = () => {
    removeFrame(frames, layers, index);
    index = Math.max(0, Math.min(index, frames.length - 1));
    render();
  };
  button("add-layer").onclick = () => {
    layers.splice(++active, 0, { name: "Layer " + (layers.length + 1), visible: true, keys: Array(frames.length).fill(null) });
    render();
  };
  button("delete-layer").onclick = () => {
    if (!confirm("Delete " + layers[active]!.name + " and its keys?")) return;
    layers.splice(active, 1);
    active = Math.min(active, layers.length - 1);
    render();
  };
  for (const step of [-1, 1]) button(step > 0 ? "up" : "down").onclick = () => {
    const layer = layers.splice(active, 1)[0]!;
    active += step;
    layers.splice(active, 0, layer);
    render();
  };
  button("key").onclick = () => {
    const layer = layers[active]!;
    const span = tweenAt(layer, index);
    const pose: Pose = { ...(exposure(layer, index) ?? frames[index]!), spriteOnly: false };
    if (span && span.start < index && index < span.end) {
      pose.tween = true;
      pose.easing = span.key.easing;
      pose.curve = span.key.curve;
    }
    delete pose.events;
    layer.keys[index] = pose;
    render();
    picking = true;
    preview();
    status.textContent = "Keyframe added. Click a sprite to replace its pose.";
  };
  for (const id of ["blank", "clear"]) button(id).onclick = () => {
    layers[active]!.keys[index] = id === "blank" ? false : null;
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
    button("manage").disabled = button("slice").disabled = !cells.length;
  }
  for (const id of ["w", "h", "ms"]) input(id).oninput = () => { grid(); saveDraft(false, id); };
  sheet.onclick = event => {
    if (!image || !cells.length) return;
    if (!picking && frames.length >= limit) {
      get("info").textContent = "Timeline full (512 frames).";
      return;
    }
    const x = event.offsetX * image.naturalWidth / sheet.clientWidth;
    const y = event.offsetY * image.naturalHeight / sheet.clientHeight;
    const cell = cells.find(f => x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h);
    if (!cell) return;
    if (!picking) {
      index = frames.push({ ...cell }) - 1;
      for (const layer of layers) { layer.keys.push(null); layer.guides?.push(null); }
    }
    const previous = layers[active]!.keys[index];
    layers[active]!.keys[index] = { ...(previous || {}), ...cell };
    render();
  };
  button("slice").onclick = () => {
    if (frames.length && !confirm("Replace all layers and frames with all full cells?")) return;
    frames = cells.map(cell => ({ ...cell }));
    layers = [baseLayer(frames)];
    active = index = 0;
    render();
  };
  for (const action of ["export", "png"]) button(action).onclick = () => {
    get("error").textContent = "";
    try {
      const name = input("name").value.trim();
      const plan = planExport(frames, layers, source.value, name);
      const lua = exportLua(plan.asset, name, plan.frames, loop.ariaPressed === "true");
      status.textContent = plan.sheet
        ? "Save sheet and import the PNG into the project as texture " + plan.asset + " for this Lua clip."
        : "Lua uses the existing texture " + source.value + ". No extra sheet needed.";
      if (action === "png") return downloadSheet(plan, image!);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([lua], { type: "text/plain" }));
      link.download = name + ".lua";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (error) {
      get("error").textContent = (error as Error).message;
    }
  };

  function setProject(data: StudioProject, selected?: string, cell?: {width: number; height: number}) {
    current = data;
    const { project, revision, manifest } = data;
    const textures = project.assets.filter(asset => asset.available && asset.type === "texture");
    const key = JSON.stringify([manifest, revision, textures]);
    if (!cell && key === version && (!selected || selected === source.value)) return;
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
      clips.reset();
      history.reset();
      button("save").disabled = button("load").disabled = true;
      status.textContent = "";
      image = undefined;
      frames = [];
      layers = [baseLayer([])];
      active = 0;
      cells = [];
      index = 0;
      sheet.width = 0;
      button("manage").disabled = button("slice").disabled = true;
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
          status.textContent = "Draft unavailable or incompatible. Use Load file to open a backup.";
        }
        restore(draft);
        history.reset(serialize());
        if (cell && selected === asset.id && !frames.length) {
          input("w").value = String(cell.width);
          input("h").value = String(cell.height);
          grid();
        }
        ready = true;
        clips.connect(asset.id, revision, !draft && !cell);
        if (cell && selected === asset.id && !frames.length) saveDraft(true);
        preview();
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
  button("manage").disabled = button("slice").disabled = true;
  render();
  return { setProject, stop() { clips.closePreview(); stop(); } };
}
