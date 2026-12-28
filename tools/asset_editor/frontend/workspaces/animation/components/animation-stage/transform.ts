import { placement, type GuidedPose } from "../animation-guides/geometry.js";
import { bounds, identity, type Transform } from "./motion.js";

export function mountTransform(stage: HTMLCanvasElement, change: (value: Transform, commit: boolean) => void) {
  const tools = document.getElementById("anim-transform")!;
  const fields = tools.querySelectorAll<HTMLInputElement>("input");
  const modes = tools.querySelectorAll<HTMLButtonElement>("[data-mode]");
  let mode = "move";
  let pose: GuidedPose | undefined;
  let drag: { id: number; x: number; y: number; start: Transform } | undefined;
  function select(value: string) {
    mode = value;
    for (const button of modes) button.ariaPressed = String(button.dataset.mode === mode);
    stage.dataset.mode = mode;
  }
  for (const button of modes) button.onclick = () => select(button.dataset.mode!);
  select(mode);
  const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(n * 10) / 10));
  for (const field of fields) field.onchange = () => {
    if (!pose) return;
    const key = field.name as keyof Transform;
    const t = pose.transform ?? identity;
    const value = clamp(field.valueAsNumber || 0, key === "scale" ? 1 : -bounds[key], bounds[key]);
    change({ ...t, [key]: value }, true);
  };
  document.getElementById("anim-reset")!.onclick = () => change({ ...identity }, true);

  function point(event: PointerEvent) {
    const rect = stage.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * 480 / rect.width - 240,
      y: (event.clientY - rect.top) * 320 / rect.height - 160 };
  }
  stage.onpointerdown = event => {
    if (!pose || event.button !== 0 || drag) return;
    stage.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, ...point(event), start: { ...(pose.transform ?? identity) } };
  };
  stage.onpointermove = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const { x, y } = point(event);
    const t = { ...drag.start };
    if (mode === "move") {
      t.dx = clamp(t.dx + x - drag.x, -480, 480);
      t.dy = clamp(t.dy + y - drag.y, -320, 320);
    } else if (mode === "scale") {
      t.scale = clamp(t.scale + drag.y - y, 1, 500);
    } else {
      if (!pose) return;
      const pivot = placement(pose, 480, 320);
      const px = pivot.x - 240, py = pivot.y - 160;
      const angle = Math.atan2(y - py, x - px) - Math.atan2(drag.y - py, drag.x - px);
      t.angle = clamp(t.angle + Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI, -3600, 3600);
    }
    change(t, false);
  };
  stage.onlostpointercapture = event => {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    if (pose) change({ ...(pose.transform ?? identity) }, true);
  };
  return (current?: GuidedPose, editable = true) => {
    pose = editable ? current : undefined;
    tools.toggleAttribute("disabled", !pose);
    stage.classList.toggle("editable", !!pose);
    for (const field of fields) {
      const key = field.name as keyof Transform;
      field.value = current ? String(Math.round((current.transform ?? identity)[key] * 10) / 10) : "";
    }
  };
}
