import { exportGuides } from "../animation-guides/geometry.js";
import { paintPose } from "../animation-stage/paint-pose.js";
import type { Frame } from "../../clip.js";
import { composite, type Layer } from "./model.js";

export function planExport(frames: Frame[], layers: Layer[], asset: string, name: string) {
  const poses = frames.map((_, i) => composite(layers, i));
  function metadata(i: number, w: number, h: number) {
    const geometry = exportGuides(poses[i]!, w, h);
    return geometry ? { geometry } : {};
  }
  const motion = poses.some(row => row.some(pose => pose.transform !== undefined || pose.tween));
  const packed = motion || poses.some(row => row.length !== 1);
  if (!packed) return { asset, frames: frames.map(({ duration, events }, i) => {
    const { guides, ...pose } = poses[i]![0]!;
    return { ...pose, duration, ...(events?.length ? { events } : {}), ...metadata(i, pose.w, pose.h) };
  }), sheet: null };
  const w = motion ? 480 : Math.max(...frames.map(f => f.w), ...poses.flat().map(f => f.w));
  const h = motion ? 320 : Math.max(...frames.map(f => f.h), ...poses.flat().map(f => f.h));
  const columns = Math.min(frames.length, Math.floor(4096 / w));
  const height = Math.ceil(frames.length / columns) * h;
  if (!columns || height > 4096) throw new Error("Combined sheet exceeds 4096 px. Reduce cell size or frame count.");
  return {
    asset: name + ".sheet",
    frames: frames.map(({ duration, events }, i) => ({ x: i % columns * w, y: Math.floor(i / columns) * h, w, h, duration, ...(events?.length ? { events } : {}), ...metadata(i, w, h) })),
    sheet: { width: columns * w, height, poses }
  };
}

export function downloadSheet(plan: ReturnType<typeof planExport>, image: HTMLImageElement) {
  if (!plan.sheet) return;
  const canvas = document.createElement("canvas");
  canvas.width = plan.sheet.width;
  canvas.height = plan.sheet.height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  plan.sheet.poses.forEach((poses, i) => {
    const { x, y, w, h } = plan.frames[i]!;
    for (const pose of poses) {
      paintPose(ctx, image, pose, x, y, w, h);
    }
  });
  const link = document.createElement("a");
  link.download = plan.asset + ".png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}
