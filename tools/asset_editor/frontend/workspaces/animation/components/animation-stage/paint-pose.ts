import { identity, type Pose } from "./motion.js";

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
