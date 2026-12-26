import type { Frame } from "../../clip.js";
import { bezier, defaultCurve, validCurve, type Curve } from "../animation-curve/bezier.js";

export interface Transform { dx: number; dy: number; scale: number; angle: number }
export const curves = {
  linear: (t: number) => t,
  "ease-in": (t: number) => t * t,
  "ease-out": (t: number) => 1 - (1 - t) ** 2,
  "ease-in-out": (t: number) => t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2
};
export type Easing = keyof typeof curves | "custom";
export type Pose = Frame & { transform?: Transform; tween?: boolean; spriteOnly?: boolean; easing?: Easing; curve?: Curve };
export const identity: Transform = { dx: 0, dy: 0, scale: 100, angle: 0 };
export const bounds = { dx: 480, dy: 320, scale: 500, angle: 3600 };

export function validMotion(pose: Pose) {
  const t = pose.transform;
  return (pose.spriteOnly === undefined || typeof pose.spriteOnly === "boolean") &&
    (pose.tween === undefined || typeof pose.tween === "boolean") &&
    (pose.easing === undefined || pose.easing === "custom" || (typeof pose.easing === "string" && Object.hasOwn(curves, pose.easing))) &&
    (pose.curve === undefined || validCurve(pose.curve)) &&
    (t === undefined || !!t && t.scale >= 1 && (Object.keys(bounds) as (keyof Transform)[])
      .every(k => Number.isFinite(t[k]) && Math.abs(t[k]) <= bounds[k]));
}

export function interpolate(start: Pose, end: Pose, ratio: number): Pose {
  const a = start.transform ?? identity, b = end.transform ?? identity;
  const progress = start.easing === "custom" ? bezier(ratio, start.curve ?? defaultCurve) : curves[start.easing ?? "linear"](ratio);
  const mix = (k: keyof Transform) => a[k] + (b[k] - a[k]) * progress;
  return { ...start, transform: { dx: mix("dx"), dy: mix("dy"), scale: mix("scale"), angle: mix("angle") } };
}

export function paintPose(ctx: CanvasRenderingContext2D, image: HTMLImageElement, pose: Pose,
    x: number, y: number, width: number, height: number, alpha = 1) {
  const t = pose.transform ?? identity;
  const zoom = Math.min(width / pose.w, height / pose.h) * t.scale / 100;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = alpha;
  ctx.translate(x + width * (.5 + t.dx / 480), y + height * (.5 + t.dy / 320));
  ctx.rotate(t.angle * Math.PI / 180);
  ctx.drawImage(image, pose.x, pose.y, pose.w, pose.h,
    -pose.w * zoom / 2, -pose.h * zoom / 2, pose.w * zoom, pose.h * zoom);
  ctx.restore();
}
