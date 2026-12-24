interface Options {
  viewport: HTMLElement;
  stage: HTMLElement;
  active(): boolean;
  enabled(): boolean;
  handSelected(): boolean;
}

export function mountPaintPan(options: Options) {
  const { viewport, stage } = options;
  let spaceHeld = false;
  let drag: { pointer: number; x: number; y: number; left: number; top: number } | undefined;
  function wantsPan() { return options.handSelected() || spaceHeld; }
  function sync() {
    viewport.classList.toggle("is-pan-ready", options.active() && wantsPan());
    viewport.classList.toggle("is-panning", Boolean(drag));
  }
  function finish() {
    const pointer = drag?.pointer;
    drag = undefined;
    if (pointer !== undefined && viewport.hasPointerCapture(pointer)) viewport.releasePointerCapture(pointer);
    sync();
  }
  function reset() { spaceHeld = false; finish(); }
  viewport.addEventListener("pointerdown", event => {
    if (event.button !== 0 || drag || !options.active() || !options.enabled() || !wantsPan() || !(event.target instanceof Node) || !stage.contains(event.target)) return;
    event.preventDefault(); event.stopPropagation();
    viewport.focus({ preventScroll: true });
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
    viewport.setPointerCapture(event.pointerId); sync();
  }, { capture: true });
  viewport.addEventListener("pointermove", event => {
    if (drag?.pointer !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    viewport.scrollLeft = drag.left - (event.clientX - drag.x);
    viewport.scrollTop = drag.top - (event.clientY - drag.y);
  }, { capture: true });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) viewport.addEventListener(type, event => {
    if (drag?.pointer !== event.pointerId) return;
    event.stopPropagation(); finish();
  }, { capture: true });
  document.addEventListener("keydown", event => {
    if (!options.active() || event.defaultPrevented) return;
    if (event.key === "Escape" && drag) { event.preventDefault(); reset(); return; }
    if (event.code !== "Space" || event.ctrlKey || event.metaKey || event.altKey || (event.target instanceof Element && event.target.closest("input, select, textarea, [contenteditable]"))) return;
    event.preventDefault();
    if (!event.repeat) spaceHeld = true;
    sync();
  }, { capture: true });
  window.addEventListener("keyup", event => {
    if (event.code !== "Space" || !spaceHeld) return;
    event.preventDefault(); spaceHeld = false;
    if (!options.handSelected()) finish(); else sync();
  }, { capture: true });
  window.addEventListener("blur", reset);
  window.addEventListener("hashchange", reset);
  document.addEventListener("visibilitychange", () => { if (document.hidden) reset(); });
  document.addEventListener("focusin", event => {
    if (event.target instanceof Element && event.target.closest("input, select, textarea, [contenteditable], dialog")) reset();
  });
  return { sync, reset, wantsPan, isPanning: () => Boolean(drag) };
}
