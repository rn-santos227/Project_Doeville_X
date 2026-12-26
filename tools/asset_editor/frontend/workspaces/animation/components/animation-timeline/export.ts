import type { Frame } from "../../clip.js";
import { composite, type Layer } from "./model.js";

export function planExport(frames: Frame[], layers: Layer[], asset: string, name: string) {
  const poses = frames.map((_, i) => composite(layers, i));
  const packed = poses.some(row => row.length !== 1);
  if (!packed) return { asset, frames: frames.map(({ duration }, i) => ({ ...poses[i]![0]!, duration })), sheet: null };
  const w = Math.max(...frames.map(f => f.w), ...poses.flat().map(f => f.w));
  const h = Math.max(...frames.map(f => f.h), ...poses.flat().map(f => f.h));
  const columns = Math.min(frames.length, Math.floor(4096 / w));
  const height = Math.ceil(frames.length / columns) * h;
  if (!columns || height > 4096) throw new Error("Combined sheet exceeds 4096 px. Reduce cell size or frame count.");
  return {
    asset: name + ".sheet",
    frames: frames.map(({ duration }, i) => ({ x: i % columns * w, y: Math.floor(i / columns) * h, w, h, duration })),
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
      const scale = Math.min(w / pose.w, h / pose.h);
      const dw = Math.round(pose.w * scale), dh = Math.round(pose.h * scale);
      ctx.drawImage(image, pose.x, pose.y, pose.w, pose.h,
        x + Math.floor((w - dw) / 2), y + Math.floor((h - dh) / 2), dw, dh);
    }
  });
  const link = document.createElement("a");
  link.download = plan.asset + ".png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}
