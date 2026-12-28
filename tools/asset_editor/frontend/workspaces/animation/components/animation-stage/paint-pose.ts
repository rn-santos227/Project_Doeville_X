import { placement, type GuidedPose } from "../animation-guides/geometry.js";
import { overlay } from "../animation-guides/overlay.js";

export function paintPose(ctx: CanvasRenderingContext2D, image: HTMLImageElement, pose: GuidedPose,
    x: number, y: number, width: number, height: number, alpha = 1, show = false) {
  const pos = placement(pose, width, height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = alpha;
  ctx.translate(x + pos.x, y + pos.y);
  ctx.rotate(pos.angle);
  ctx.translate(-pos.p.x * pos.w, -pos.p.y * pos.h);
  ctx.drawImage(image, pose.x, pose.y, pose.w, pose.h, 0, 0, pos.w, pos.h);
  if (show && pose.guides) overlay(ctx, pose.guides, pos.w, pos.h);
  ctx.restore();
}
