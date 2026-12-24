import type { Box } from "../../paint-model.js";
import { polygon } from "../paint-paths/path-model.js";
import type { Point } from "../paint-paths/path-model.js";
import { selectionFromMask } from "./selection-geometry.js";

export function appendLassoPoint(points: Point[], point: Point) {
  const last = points.at(-1), previous = points.at(-2);
  if (last?.[0] === point[0] && last[1] === point[1]) return;
  if (last && previous) {
    const ax = last[0] - previous[0], ay = last[1] - previous[1], bx = point[0] - last[0], by = point[1] - last[1];
    if (ax * by === ay * bx && ax * bx + ay * by >= 0) { points[points.length - 1] = point; return; }
  }
  points.push(point);
}
export function lassoSelection(points: readonly Point[], width: number, height: number): Box | undefined {
  if (points.length < 3 || points.some(p => !p.every(Number.isFinite))) return;
  const bounded: Point[] = points.map(([x, y]) => [Math.max(0, Math.min(width - 1, Math.round(x))), Math.max(0, Math.min(height - 1, Math.round(y)))]);
  const a = bounded[0]!, b = bounded.find(p => p[0] !== a[0] || p[1] !== a[1]);
  if (!b || !bounded.some(p => (b[0] - a[0]) * (p[1] - a[1]) !== (b[1] - a[1]) * (p[0] - a[0]))) return;
  let x = width, y = height, right = 0, bottom = 0;
  for (const point of bounded) { x = Math.min(x, point[0]); y = Math.min(y, point[1]); right = Math.max(right, point[0]); bottom = Math.max(bottom, point[1]); }
  const box = { x, y, width: right - x + 1, height: bottom - y + 1 }, mask = new Uint8Array(box.width * box.height);
  polygon(bounded, true, (px, py) => { if (px >= x && py >= y && px <= right && py <= bottom) mask[(py - y) * box.width + px - x] = 1; });
  return selectionFromMask(box, mask);
}
export function lassoPreview(points: readonly Point[]): string {
  return points.length ? `M${points.map(([x, y]) => `${x + .5} ${y + .5}`).join("L")}Z` : "";
}
