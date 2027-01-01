import { mountFramePlayback } from "./frame-playback.js";
import { selectFrames } from "./multi-frame.js";
import { createButton } from "../../../../components/ui-button/ui-button.component.js";
import { createIcon, setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { button, el, input } from "../../paint-dom.js";
import { createRenderer } from "../../paint-render.js";
import type { Artwork, Box } from "../../paint-model.js";
import { tintGhost } from "./strip-model.js";

export function mountFrameStrip(open: () => void, select: (index: number) => void) {
  const launch = setButtonIcon(button("strip-open"), "film", "Edit frame strip");
  attachTooltip(launch, "Use the Sprite Splicer cell width and height to edit frames.");
  launch.onclick = open;
  const panel = el("strip"), list = el("strip-list");
  const prev = setButtonIcon(button("strip-prev"), "chevron-left", "Previous frame");
  const next = setButtonIcon(button("strip-next"), "chevron-right", "Next frame");
  const onion = button("onion"), before = button("onion-before"), after = button("onion-after");
  const opacity = input("onion-opacity"), ghosts = el<HTMLCanvasElement>("ghosts");
  const ctx = ghosts.getContext("2d", { willReadFrequently: true })!;
  const sheet = document.createElement("canvas"), draw = createRenderer();
  const sample = document.createElement("canvas"), sampleCtx = sample.getContext("2d", { willReadFrequently: true })!;
  let boxes: Box[] = [], active = -1;
  let source: Artwork | undefined;
  const playback = mountFramePlayback(sheet, () => {
    if (!source) return [];
    draw(source, sheet);
    return boxes;
  }, () => active);
  const thumbs: HTMLCanvasElement[] = [];
  const selected = new Set<number>();
  const multi = button("strip-multi");
  const all = setButtonIcon(button("strip-all"), "layers-2", "Select all frames");
  const one = setButtonIcon(button("strip-one"), "square", "Active frame only");
  multi.prepend(createIcon("copy"));
  attachTooltip(multi, "Click thumbnails to include them in edits. Shift-click for a range. Arrows change the active frame.");
  function highlight() {
    const on = multi.ariaPressed === "true";
    el("strip-batch").hidden = !on;
    el("strip-count").textContent = selected.size + " selected";
    for (const [i, node] of Array.from(list.children).entries()) {
      node.ariaPressed = String(i === active || (on && selected.has(i)));
      node.toggleAttribute("data-current", on && i === active);
      node.ariaCurrent = String(i === active);
    }
  }
  function toggle(on: boolean) {
    multi.ariaPressed = String(on);
    selected.clear();
    if (on) selected.add(active);
    highlight();
  }
  multi.onclick = () => toggle(multi.ariaPressed !== "true");
  all.onclick = () => { boxes.forEach((_, i) => selected.add(i)); highlight(); };
  one.onclick = () => toggle(true);
  prev.onclick = () => select(active - 1);
  next.onclick = () => select(active + 1);
  for (const [node, icon, text] of [
    [onion, "layers-2", "Overlay neighboring sheet frames while drawing."],
    [before, "arrow-left", "Show the previous frame in pink."],
    [after, "arrow-right", "Show the next frame in blue."]
  ] as const) {
    node.prepend(createIcon(icon));
    attachTooltip(node, text);
    node.onclick = () => { node.ariaPressed = String(node.ariaPressed !== "true"); renderGhosts(); };
  }
  opacity.oninput = () => {
    ghosts.style.opacity = String(opacity.valueAsNumber / 100);
    el("onion-value").textContent = opacity.value + "%";
  };
  ghosts.style.opacity = "0.35";
  function renderGhosts() {
    ghosts.hidden = el("onion-options").hidden = panel.hidden || onion.ariaPressed !== "true";
    if (ghosts.hidden) return;
    ctx.clearRect(0, 0, ghosts.width, ghosts.height);
    for (const delta of [-1, 1]) {
      const box = boxes[active + delta];
      if (!box || (delta < 0 ? before : after).ariaPressed !== "true") continue;
      const { x, y, width, height } = box;
      sampleCtx.clearRect(0, 0, width, height);
      sampleCtx.drawImage(sheet, x, y, width, height, 0, 0, width, height);
      const image = sampleCtx.getImageData(0, 0, width, height);
      tintGhost(image.data, delta < 0);
      sampleCtx.putImageData(image, 0, 0);
      ctx.globalAlpha = before.ariaPressed === "true" && after.ariaPressed === "true" && delta > 0 && active > 0 ? 0.65 : 1;
      ctx.drawImage(sample, 0, 0);
    }
  }
  function thumb(index: number, source: HTMLCanvasElement) {
    const box = boxes[index], target = thumbs[index];
    if (!box || !target) return;
    const scale = 38 / Math.max(box.width, box.height);
    const w = box.width * scale, h = box.height * scale, context = target.getContext("2d")!;
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, 40, 40);
    context.drawImage(source, source === sheet ? box.x : 0, source === sheet ? box.y : 0,
      box.width, box.height, (40 - w) / 2, (40 - h) / 2, w, h);
  }
  function show(art: Artwork, index: number) {
    if (panel.hidden) return;
    draw(art, sheet);
    const initial = active === -1;
    active = index;
    if (multi.ariaPressed === "true") selected.add(index);
    highlight();
    el("strip-index").textContent = (index + 1) + " / " + boxes.length;
    prev.disabled = before.disabled = !index;
    next.disabled = after.disabled = index === boxes.length - 1;
    const current = list.children[index] as HTMLElement;
    for (const [i, node] of Array.from(list.children).entries()) {

      if (initial || i === index) thumb(i, sheet);
    }
    if (current.offsetLeft < list.scrollLeft || current.offsetLeft + current.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollLeft = current.offsetLeft - (list.clientWidth - current.offsetWidth) / 2;
    renderGhosts();
  }
  return {
    start(art: Artwork, grid: Box[], index: number) {
      source = art;
      boxes = grid;
      panel.hidden = grid.length < 2;
      if (panel.hidden) return;
      ghosts.width = sample.width = grid[0]!.width;
      ghosts.height = sample.height = grid[0]!.height;
      list.replaceChildren(...grid.map((_, i) => {
        const node = createButton({ variant: "quiet" });
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 40;
        canvas.className = "paint-layer-thumb";
        thumbs.push(canvas);
        node.setAttribute("aria-label", "Edit sheet frame " + (i + 1));
        node.append(canvas, String(i + 1));
        node.onclick = event => {
          if (multi.ariaPressed !== "true" && (event.shiftKey || event.ctrlKey || event.metaKey)) toggle(true);
          if (multi.ariaPressed !== "true") { select(i); return; }
          selectFrames(selected, active, i, event.shiftKey);
          highlight();
        };
        return node;
      }));
      show(art, index);
    },
    show,
    busy: playback.busy,
    targets() { return new Set(selected); },
    refresh(art: Artwork) {
      if (panel.hidden) return;
      draw(art, sheet);
      boxes.forEach((_, i) => thumb(i, sheet));
      renderGhosts();
    },
    update(canvas: HTMLCanvasElement) { if (!panel.hidden) thumb(active, canvas); },
    close() {
      playback.reset();
      source = undefined;
      toggle(false);
      panel.hidden = ghosts.hidden = true;
      list.replaceChildren();
      thumbs.length = 0;
      sheet.width = sample.width = ghosts.width = 0;
      active = -1;
      boxes = [];
    }
  };
}
