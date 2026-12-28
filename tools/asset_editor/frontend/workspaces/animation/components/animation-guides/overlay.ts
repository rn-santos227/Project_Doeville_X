import { colors, type Guides } from "./geometry.js";

export function overlay(ctx: CanvasRenderingContext2D, guides: Guides, w: number, h: number, selected = -1) {
  ctx.save();
  guides.boxes.forEach((b, i) => {
    ctx.lineWidth = i === selected ? 3 : 1.5;
    ctx.strokeStyle = colors[b.kind];
    ctx.fillStyle = colors[b.kind] + "30";
    ctx.fillRect(b.x * w, b.y * h, b.w * w, b.h * h);
    ctx.strokeRect(b.x * w, b.y * h, b.w * w, b.h * h);
  });
  ctx.translate(guides.pivot.x * w, guides.pivot.y * h);
  ctx.beginPath();
  ctx.arc(0, 0, 5, 0, 2 * Math.PI);
  ctx.moveTo(-10, 0); ctx.lineTo(10, 0);
  ctx.moveTo(0, -10); ctx.lineTo(0, 10);
  ctx.lineWidth = 4; ctx.strokeStyle = "#111"; ctx.stroke();
  ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
  ctx.restore();
}
