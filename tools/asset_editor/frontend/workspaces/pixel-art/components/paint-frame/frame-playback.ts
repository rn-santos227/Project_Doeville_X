import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { button, el, input } from "../../paint-dom.js";
import type { Box } from "../../paint-model.js";
import { playbackFrame } from "./strip-model.js";

export function mountFramePlayback(sheet: HTMLCanvasElement, prepare: () => Box[], active: () => number) {
  const controls = el("playback"), list = el("strip-list"), surface = el("surface");
  const play = button("strip-play"), fps = input("strip-fps");
  const stop = setButtonIcon(button("strip-stop"), "square", "Stop Playback");
  const loop = setButtonIcon(button("strip-loop"), "repeat", "Loop Playback");
  attachTooltip(stop, "Return to the editing frame (Esc)");
  attachTooltip(loop, "Repeat the frame strip");
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!;
  canvas.id = "paint-playback-canvas";
  canvas.hidden = true;
  canvas.setAttribute("aria-label", "Animation Preview");
  surface.append(canvas);
  let grid: Box[] = [], index = -1, request = 0, start = 0, rate = 12, ended = false, scroll = 0;
  function sync() {
    const label = request ? "Pause Animation" : index < 0 || ended ? "Play Animation" : "Resume Animation";
    setButtonIcon(play, request ? "pause" : "play", label);
    attachTooltip(play, label);
    stop.disabled = index < 0;
  }
  function show(next: number) {
    if (next === index) return;
    list.children[index]?.removeAttribute("data-playing");
    index = next;
    const item = list.children[index] as HTMLElement;
    item.setAttribute("data-playing", "");
    if (item.offsetLeft < list.scrollLeft || item.offsetLeft + item.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollLeft = item.offsetLeft - (list.clientWidth - item.offsetWidth) / 2;
    const { x, y, width, height } = grid[index]!;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(sheet, x, y, width, height, 0, 0, width, height);
    el("strip-index").textContent = (index + 1) + " / " + grid.length;
  }
  function pause() {
    cancelAnimationFrame(request);
    request = 0;
    sync();
  }
  function reset() {
    if (index < 0) return;
    list.children[index]?.removeAttribute("data-playing");
    list.scrollLeft = scroll;
    el("strip-index").textContent = (active() + 1) + " / " + grid.length;
    surface.classList.remove("is-previewing");
    canvas.hidden = true;
    index = -1;
    ended = false;
    grid = [];
    pause();
  }
  function tick(now: number) {
    const frame = playbackFrame(Math.max(0, now - start), rate, grid.length, loop.ariaPressed === "true");
    show(frame.index);
    ended = frame.ended;
    if (ended) pause();
    else request = requestAnimationFrame(tick);
  }
  function rebase() { start = performance.now() - index * 1000 / rate; }
  fps.oninput = () => {
    if (!fps.validity.valid || !fps.value) return;
    rate = fps.valueAsNumber;
    if (request) rebase();
  };
  fps.onchange = () => {
    rate = Math.min(60, Math.max(1, Math.round(fps.valueAsNumber) || rate));
    fps.value = String(rate);
    if (request) rebase();
  };
  loop.onclick = () => {
    loop.ariaPressed = String(loop.ariaPressed !== "true");
    if (request) rebase();
  };
  play.onclick = () => {
    if (request) return pause();
    if (index < 0) {
      grid = prepare();
      if (grid.length < 2) return;
      scroll = list.scrollLeft;
      canvas.width = grid[0]!.width;
      canvas.height = grid[0]!.height;
      surface.classList.add("is-previewing");
      canvas.hidden = false;
    }
    if (ended || index < 0) show(0);
    ended = false;
    rebase();
    request = requestAnimationFrame(tick);
    sync();
  };
  stop.onclick = reset;
  function outside(event: Event) {
    if (index >= 0 && !controls.contains(event.target as Node)) reset();
  }
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("focusin", outside, true);
  document.addEventListener("keydown", event => {
    if (index < 0) return;
    if (event.key === "Escape") {
      event.preventDefault(); event.stopImmediatePropagation(); reset();
    } else if (event.ctrlKey || event.metaKey || !controls.contains(event.target as Node) ||
      (event.target !== fps && event.key.length === 1 && event.key !== " ")) reset();
  }, true);
  window.addEventListener("hashchange", reset);
  document.addEventListener("visibilitychange", () => { if (document.hidden && request) pause(); });
  sync();
  return { reset, busy(value: boolean) { play.disabled = value; if (value) reset(); } };
}
