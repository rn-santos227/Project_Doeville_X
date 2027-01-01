import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el, input } from "../../paint-dom.js";
import { cloneArtwork, currentLayer } from "../../paint-model.js";
import { arrowNudge } from "../../paint-keyboard.js";
import type { Artwork, Box } from "../../paint-model.js";
import { nudgePose, poseFromBox, proportionalSize, resizePose, transformBounds, transformPixels } from "./transform-model.js";
import type { TransformHandle, TransformPose } from "./transform-model.js";

interface Options {
  artwork(): Artwork; selection(): Box | undefined; zoom(): number;
  active(): boolean; enabled(): boolean; showHandles(): boolean; panning(): boolean;
  preview(art?: Artwork): void; changed(): void; error(error?: unknown): void;
  apply(before: Artwork, next: Artwork, selection: Box | undefined, replay: (target: Artwork) => void): void;
}
export function mountPaintTransform(options: Options) {
  const box = document.createElement("div"); box.className = "paint-transform"; box.id = "paint-transform-box"; box.hidden = true; box.tabIndex = -1;
  const body = document.createElement("button"); body.type = "button"; body.className = "paint-transform-move"; body.dataset.handle = "move"; body.setAttribute("aria-label", "Move transformed selection"); box.append(body);
  const handles: [TransformHandle, number, number, string][] = [["nw", 0, 0, "nwse-resize"], ["n", .5, 0, "ns-resize"], ["ne", 1, 0, "nesw-resize"], ["e", 1, .5, "ew-resize"], ["se", 1, 1, "nwse-resize"], ["s", .5, 1, "ns-resize"], ["sw", 0, 1, "nesw-resize"], ["w", 0, .5, "ew-resize"], ["rotate", .5, 0, "grab"]];
  for (const [name, x, y, cursor] of handles) {
    const handle = document.createElement("button"); handle.type = "button"; handle.dataset.handle = name; handle.className = "paint-transform-handle";
    handle.style.left = `${x * 100}%`; handle.style.top = name === "rotate" ? "-18px" : `${y * 100}%`; handle.style.cursor = cursor;
    const label = name === "rotate" ? "Rotate selection" : `Resize selection ${name.toUpperCase()}`;
    handle.setAttribute("aria-label", label); attachTooltip(handle, label + (name === "rotate" ? " · Shift snaps rotation" : " · Shift keeps proportions")); box.append(handle);
  }
  el("surface").append(box);
  let aspectLocked = false;
  let session: { before: Artwork; source: Box; pose: TransformPose; ratio: { width: number; height: number } } | undefined;
  let drag: { pointer: number; handle: TransformHandle; pose: TransformPose; x: number; y: number } | undefined;
  let frame: number | undefined;
  function enabled() { const layer = currentLayer(options.artwork()); return options.enabled() && layer.visible && !layer.locked && !layer.group?.hidden && !layer.group?.locked && !layer.alphaLocked; }
  function begin() {
    if (session) return true;
    const source = options.selection(); if (!source || !enabled()) return false;
    session = { before: cloneArtwork(options.artwork()), source: { ...source }, pose: poseFromBox(source), ratio: { width: source.width, height: source.height } };
    options.error(); options.changed(); return true;
  }
  function stopDrag() {
    const pointer = drag?.pointer; drag = undefined;
    if (pointer !== undefined && box.hasPointerCapture(pointer)) box.releasePointerCapture(pointer);
  }
  function stopFrame() { if (frame !== undefined) cancelAnimationFrame(frame); frame = undefined; }
  function preview() {
    stopFrame(); if (!session) return;
    try { options.preview(transformPixels(session.before, session.source, session.pose).artwork); render(); }
    catch (error) { cancel(); options.error(error); }
  }
  function schedule() { render(); frame ??= requestAnimationFrame(() => { frame = undefined; preview(); }); }
  function cancel() {
    if (!session) return;
    stopFrame(); stopDrag(); session = undefined; options.preview(); options.changed();
  }
  function apply() {
    if (!session) return;
    try {
      if (["width", "height", "angle"].some(field => !input(`transform-${field}`).value || !input(`transform-${field}`).validity.valid)) throw new Error("Enter valid dimensions and a rotation angle before applying.");
      const { before, source, pose } = session, initial = poseFromBox(source);
      if (Object.keys(initial).every(key => Math.abs(pose[key as keyof TransformPose] - initial[key as keyof TransformPose]) < 1e-9)) { cancel(); return; }
      const result = transformPixels(before, source, pose);
      stopFrame(); stopDrag(); session = undefined;
      options.apply(before, result.artwork, result.selection, target => {
        const transformed = transformPixels(target, source, pose);
        currentLayer(target).pixels.set(currentLayer(transformed.artwork).pixels);
      });
    } catch (error) { options.error(error); }
  }
  function point(event: PointerEvent) {
    const bounds = el<HTMLCanvasElement>("canvas").getBoundingClientRect();
    return { x: (event.clientX - bounds.left) / options.zoom(), y: (event.clientY - bounds.top) / options.zoom() };
  }
  box.addEventListener("pointerdown", event => {
    const handle = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-handle]")?.dataset.handle as TransformHandle | undefined : undefined;
    if (!handle || event.button !== 0 || drag || options.panning() || !options.active() || !enabled()) return;

    event.preventDefault(); event.stopPropagation();
    if (!begin()) return;
    const position = point(event); drag = { pointer: event.pointerId, handle, pose: { ...session!.pose }, ...position };
    box.setPointerCapture(event.pointerId); box.focus({ preventScroll: true });
  });
  function move(event: PointerEvent) {
    if (!drag || !session || drag.pointer !== event.pointerId) return;
    const position = point(event), start = drag.pose;
    if (drag.handle === "rotate") {
      const delta = (Math.atan2(position.y - start.cy, position.x - start.cx) - Math.atan2(drag.y - start.cy, drag.x - start.cx)) * 180 / Math.PI;
      const angle = event.shiftKey ? Math.round((start.angle + delta) / 15) * 15 : Math.round((start.angle + delta) * 10) / 10;
      session.pose = { ...start, angle: Math.round((((angle + 540) % 360) - 180) * 10) / 10 };
    } else if (drag.handle === "move") session.pose = { ...start, cx: start.cx + Math.round(position.x - drag.x), cy: start.cy + Math.round(position.y - drag.y) };
    else session.pose = resizePose(start, drag.handle, position.x, position.y, aspectLocked || event.shiftKey, aspectLocked ? session.ratio : start);
    event.preventDefault(); event.stopPropagation(); schedule();
  }
  box.addEventListener("pointermove", move);
  box.addEventListener("pointerup", event => { if (drag?.pointer === event.pointerId) { move(event); stopDrag(); preview(); event.stopPropagation(); } });
  box.addEventListener("pointercancel", cancel);
  box.addEventListener("lostpointercapture", () => { if (drag) cancel(); });
  setButtonIcon(button("transform-start"), "scaling", "Transform Selected Pixels").addEventListener("click", begin);
  setButtonIcon(button("transform-apply"), "check", "Apply Transform (Enter)").addEventListener("click", apply);
  setButtonIcon(button("transform-cancel"), "x", "Cancel Transform (Escape)").addEventListener("click", cancel);
  function updateLock() {
    const control = setButtonIcon(button("transform-ratio"), aspectLocked ? "lock-keyhole" : "lock-keyhole-open", "Lock Aspect Ratio");
    control.setAttribute("aria-pressed", String(aspectLocked));
    control.title = aspectLocked ? "Unlock aspect ratio" : "Lock aspect ratio";
  }
  updateLock();
  button("transform-ratio").addEventListener("click", () => {
    if (!enabled() || (!session && !options.selection())) return;
    aspectLocked = !aspectLocked;
    if (aspectLocked && session) session.ratio = { width: session.pose.width, height: session.pose.height };
    updateLock(); render();
  });
  for (const field of ["width", "height", "angle"] as const) input(`transform-${field}`).addEventListener("input", () => {
    const control = input(`transform-${field}`), value = Number(control.value);
    if (!control.value || !control.validity.valid || !Number.isFinite(value) || !begin()) return;
    if (aspectLocked && field !== "angle") {
      const size = proportionalSize(session!.ratio, field, value);
      session!.pose = { ...session!.pose, ...size };
      input("transform-width").value = String(size.width); input("transform-height").value = String(size.height);
    } else session!.pose = { ...session!.pose, [field]: value };
    preview();
  });
  document.addEventListener("keydown", event => {
    if (!session || !options.active() || event.defaultPrevented) return;
    const offset = arrowNudge(event);
    const editingField = event.target instanceof Element && event.target.closest("input, select, textarea, [contenteditable]");
    if (offset && !drag && !options.panning() && !editingField) {
      event.preventDefault(); event.stopPropagation();
      session.pose = nudgePose(session.pose, offset.dx, offset.dy); preview(); return;
    }
    if (event.key === "Escape" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z")) { event.preventDefault(); event.stopPropagation(); cancel(); }
    else if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); apply(); }
  }, { capture: true });
  window.addEventListener("hashchange", () => { if (!options.active()) cancel(); });
  window.addEventListener("blur", () => { if (drag) cancel(); });
  function render() {
    const selection = options.selection(), pose = session?.pose ?? (selection && poseFromBox(selection)), available = enabled();
    const visible = Boolean(pose && available && (session || options.showHandles()));
    box.hidden = !visible;
    el("transform-controls").hidden = !pose;
    button("transform-start").disabled = !pose || !available || Boolean(session);
    button("transform-ratio").disabled = !pose || !available;
    button("transform-apply").disabled = button("transform-cancel").disabled = !session;
    body.hidden = !session;
    for (const field of ["width", "height", "angle"] as const) {
      const control = input(`transform-${field}`); control.disabled = !pose || !available;
      if (pose && (document.activeElement !== control || !session)) control.value = String(pose[field]);
    }
    if (!pose) return;
    if (visible) {
      const zoom = options.zoom(); box.style.left = `${pose.cx * zoom}px`; box.style.top = `${pose.cy * zoom}px`;
      box.style.width = `${pose.width * zoom}px`; box.style.height = `${pose.height * zoom}px`;
      box.style.transform = `translate(-50%, -50%) rotate(${pose.angle}deg)`;
      if (!selection?.mask || session) document.getElementById("paint-selection")!.setAttribute("hidden", "");
    }
    const bounds = transformBounds(pose), art = options.artwork();
    el("transform-help").textContent = bounds.x < 0 || bounds.y < 0 || bounds.x + bounds.width > art.width || bounds.y + bounds.height > art.height ? "Outside-canvas pixels will be clipped on Apply." : aspectLocked ? "Nearest neighbor · Aspect ratio locked · Shift snaps rotation." : "Nearest neighbor · Shift keeps proportions or snaps rotation.";
  }
  return { render, cancel, get pending() { return Boolean(session); }, get dragging() { return Boolean(drag); } };
}
