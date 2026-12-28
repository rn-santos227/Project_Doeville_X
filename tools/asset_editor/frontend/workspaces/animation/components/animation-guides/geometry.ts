import { identity, type Pose } from "../animation-stage/motion.js";

export interface Point { x: number; y: number }
export interface Box extends Point { w: number; h: number; kind: "body" | "hurt" | "attack" }
export interface Guides { pivot: Point; boxes: Box[] }
export type GuidedPose = Pose & { guides?: Guides };
export const center = { x: .5, y: .5 };
export const colors = { body: "#41e5ff", hurt: "#ffca57", attack: "#ff637b" };
export const maxBoxes = 16;

// Store fractions of the source rectangle so swapping sprites preserves alignment.
export function validGuides(g: Guides | null) {
  const unit = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1;
  const point = (p: Point) => !!p && unit(p.x) && unit(p.y);
  return g === null || (!!g && point(g.pivot) && Array.isArray(g.boxes) && g.boxes.length <= maxBoxes &&
    g.boxes.every(b => point(b) && typeof b.kind === "string" && Object.hasOwn(colors, b.kind) &&
      unit(b.w) && unit(b.h) && b.w > 0 && b.h > 0 && b.x + b.w <= 1.000001 && b.y + b.h <= 1.000001));
}

export function placement(pose: GuidedPose, width: number, height: number) {
  const t = pose.transform ?? identity;
  const p = pose.guides?.pivot ?? center;
  const fit = Math.min(width / pose.w, height / pose.h);
  const zoom = fit * t.scale / 100;
  return {
    x: width * (.5 + t.dx / 480) + (p.x - .5) * pose.w * fit,
    y: height * (.5 + t.dy / 320) + (p.y - .5) * pose.h * fit,
    angle: t.angle * Math.PI / 180, w: pose.w * zoom, h: pose.h * zoom, p
  };
}

// Packed sheets bake motion into pixels. Export axis-aligned bounds of rotated boxes.
export function exportGuides(poses: GuidedPose[], width: number, height: number) {
  const boxes: Box[] = [];
  let pivot: Point | undefined;
  for (const pose of poses) {
    if (!pose.guides) continue;
    const { x, y, angle, w, h, p } = placement(pose, width, height);
    pivot ??= { x, y };
    const c = Math.cos(angle), s = Math.sin(angle);
    for (const b of pose.guides.boxes) {
      const dx = (b.x + b.w / 2 - p.x) * w, dy = (b.y + b.h / 2 - p.y) * h;
      const bw = Math.abs(c * b.w * w) + Math.abs(s * b.h * h);
      const bh = Math.abs(s * b.w * w) + Math.abs(c * b.h * h);
      boxes.push({ kind: b.kind, x: x + c * dx - s * dy - bw / 2, y: y + s * dx + c * dy - bh / 2, w: bw, h: bh });
    }
  }
  return pivot ? { pivot, boxes } : undefined;
}
