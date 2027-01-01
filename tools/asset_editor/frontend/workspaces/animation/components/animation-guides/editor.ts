import { createModal } from "../../../../components/ui-modal/ui-modal.component.js";
import { createIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import type { Pose } from "../animation-stage/motion.js";
import { center, maxBoxes, type Box, type Guides, type Point } from "./geometry.js";
import { overlay } from "./overlay.js";

export function mountGuides(trigger: HTMLButtonElement) {
  const modal = createModal({ id: "frame-guides", title: "Pivot & Hitboxes",
    content: document.querySelector<HTMLTemplateElement>("#anim-guide-template")! });
  const root = modal.element.querySelector<HTMLElement>(".guide-editor")!;
  const canvas = root.querySelector("canvas")!;
  const ctx = canvas.getContext("2d")!;
  const status = root.querySelector<HTMLElement>("[role=status]")!;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("button[data-icon]")];
  buttons.forEach(b => b.prepend(createIcon(b.dataset.icon!)));
  const [pivot, draw, remove, reset, apply] = buttons;
  const kind = root.querySelector("select")!;
  const selection = root.querySelectorAll("select")[1]!;
  const fields = [...root.querySelectorAll("input")];

  return (image: HTMLImageElement, pose: Pose, original: Guides | null, save: (g: Guides | null) => void) => {
    const { w, h } = pose;
    const zoom = Math.min(376 / w, 276 / h);
    const ox = (400 - w * zoom) / 2, oy = (300 - h * zoom) / 2;
    const guides: Guides = structuredClone(original ?? { pivot: center, boxes: [] });
    let selected = -1, drawing = false, start: Point | undefined;
    kind.value = "body";
    function paint() {
      ctx.clearRect(0, 0, 400, 300);
      ctx.save();
      ctx.translate(ox, oy);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(image, pose.x, pose.y, w, h, 0, 0, w * zoom, h * zoom);
      ctx.strokeStyle = "#aaa";
      ctx.strokeRect(0, 0, w * zoom, h * zoom);
      overlay(ctx, guides, w * zoom, h * zoom, selected);
      ctx.restore();
    }
    function render() {
      paint();
      const box = guides.boxes[selected];
      pivot!.ariaPressed = String(!drawing);
      draw!.ariaPressed = String(drawing);
      remove!.disabled = !box;
      selection.replaceChildren(new Option("Pivot", "-1"), ...guides.boxes.map((b, i) => new Option((i + 1) + " · " + b.kind[0]!.toUpperCase() + b.kind.slice(1), String(i))));
      selection.value = drawing && !box ? "" : String(selected);
      const point = box ?? guides.pivot;
      const values = [point.x * w, point.y * h, box && box.w * w, box && box.h * h];
      fields.forEach((field, i) => {
        const value = values[i];
        field.disabled = value === undefined || (drawing && !box);
        field.value = field.disabled || value === undefined ? "" : String(Number(value.toFixed(4)));
      });
      status.textContent = w + " × " + h + " px · " + (drawing ? guides.boxes.length >= maxBoxes ?
        "16 boxes maximum." : "Drag to add a box. Select a box to adjust its bounds." : "Click to set the rotation and scale pivot.");
    }
    function select(index: number) {
      selected = index;
      drawing = index >= 0;
      if (drawing) kind.value = guides.boxes[index]!.kind;
      render();
    }
    pivot!.onclick = () => select(-1);
    draw!.onclick = () => { selected = -1; drawing = true; render(); };
    selection.onchange = () => select(Number(selection.value));
    kind.onchange = () => {
      if (selected >= 0) guides.boxes[selected]!.kind = kind.value as Box["kind"];
      drawing = true;
      render();
    };
    remove!.onclick = () => { guides.boxes.splice(selected, 1); select(-1); };
    reset!.onclick = () => { guides.boxes = []; guides.pivot = { ...center }; select(-1); };
    const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max));
    fields.forEach((field, i) => field.onchange = () => {
      const box = guides.boxes[selected];
      const target = box ?? guides.pivot;
      const n = field.valueAsNumber / (i % 2 ? h : w);
      if (Number.isFinite(n)) {
        if (i === 0) target.x = clamp(n, 1 - (box?.w ?? 0));
        if (i === 1) target.y = clamp(n, 1 - (box?.h ?? 0));
        if (box && n > 0 && i === 2) box.w = Math.min(n, 1 - box.x);
        if (box && n > 0 && i === 3) box.h = Math.min(n, 1 - box.y);
      }
      render();
    });
    function point(e: PointerEvent) {
      const r = canvas.getBoundingClientRect();
      return { x: clamp(Math.round(((e.clientX - r.left) * 400 / r.width - ox) / zoom), w) / w,
        y: clamp(Math.round(((e.clientY - r.top) * 300 / r.height - oy) / zoom), h) / h };
    }
    canvas.onpointerdown = e => {
      if (e.button || !e.isPrimary) return;
      if (!drawing) { guides.pivot = point(e); render(); return; }
      if (guides.boxes.length >= maxBoxes) return;
      canvas.setPointerCapture(e.pointerId);
      start = point(e);
    };
    canvas.onpointermove = e => {
      if (!start || !e.isPrimary) return;
      paint();
      const end = point(e);
      ctx.strokeStyle = "#fff";
      ctx.strokeRect(ox + start.x * zoom * w, oy + start.y * zoom * h, (end.x - start.x) * zoom * w, (end.y - start.y) * zoom * h);
    };
    canvas.onpointercancel = () => { start = undefined; render(); };
    canvas.onpointerup = e => {
      if (!start || !e.isPrimary) return;
      const a = start, b = point(e);
      start = undefined;
      if (a.x === b.x || a.y === b.y) return render();
      guides.boxes.push({ kind: kind.value as Box["kind"], x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
        w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
      select(guides.boxes.length - 1);
    };
    apply!.onclick = () => {
      modal.close();
      save(guides.boxes.length || guides.pivot.x !== .5 || guides.pivot.y !== .5 ? guides : null);
    };
    render();
    modal.open(trigger);
  };
}
