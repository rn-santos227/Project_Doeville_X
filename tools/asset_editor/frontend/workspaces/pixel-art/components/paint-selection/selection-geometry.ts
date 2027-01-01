import { contains } from "../../paint-model.js";
import type { Box } from "../../paint-model.js";

export type SelectionMode = "replace" | "add" | "subtract" | "intersect";
const outlines = new WeakMap<Box, string>();
export function invertSelection(previous: Box | undefined, width: number, height: number): Box | undefined {
  const canvas = { x: 0, y: 0, width, height };
  return previous ? combineSelection(canvas, previous, "subtract") : canvas;
}
export function selectionFromMask(box: Box, mask: Uint8Array): Box | undefined {
  let left = box.width, top = box.height, right = -1, bottom = -1, count = 0;
  for (let y = 0; y < box.height; y++) for (let x = 0; x < box.width; x++) if (mask[y * box.width + x]) {
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y); count++;
  }
  if (!count) return;
  const width = right - left + 1, height = bottom - top + 1, result: Box = { x: box.x + left, y: box.y + top, width, height };
  if (count === width * height) return result;
  result.mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) result.mask.set(mask.subarray((y + top) * box.width + left, (y + top) * box.width + left + width), y * width);
  return result;
}
export function combineSelection(previous: Box | undefined, area: Box, mode: SelectionMode): Box | undefined {
  if (mode === "replace" || !previous) return mode === "subtract" || mode === "intersect" ? undefined : area;
  const x = mode === "add" ? Math.min(previous.x, area.x) : previous.x, y = mode === "add" ? Math.min(previous.y, area.y) : previous.y;
  const width = (mode === "add" ? Math.max(previous.x + previous.width, area.x + area.width) : previous.x + previous.width) - x;
  const height = (mode === "add" ? Math.max(previous.y + previous.height, area.y + area.height) : previous.y + previous.height) - y;
  const mask = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
    const old = contains(previous, x + col, y + row), added = contains(area, x + col, y + row);
    if (mode === "add" ? old || added : old && (mode === "intersect" ? added : !added)) mask[row * width + col] = 1;
  }
  return selectionFromMask({ x, y, width, height }, mask);
}
export function selectionPath(box: Box): string {
  if (!box.mask) return `M${box.x} ${box.y}h${box.width}v${box.height}h-${box.width}Z`;
  const cached = outlines.get(box); if (cached !== undefined) return cached;
  // Merge neighboring boundary edges into runs; disconnected areas and holes stay visible.
  let path = "";
  for (let y = box.y; y <= box.y + box.height; y++) {
    let start = -1;
    for (let x = box.x; x <= box.x + box.width; x++) {
      const edge = x < box.x + box.width && contains(box, x, y - 1) !== contains(box, x, y);
      if (edge && start < 0) start = x;
      if (!edge && start >= 0) { path += `M${start} ${y}H${x}`; start = -1; }
    }
  }
  for (let x = box.x; x <= box.x + box.width; x++) {
    let start = -1;
    for (let y = box.y; y <= box.y + box.height; y++) {
      const edge = y < box.y + box.height && contains(box, x - 1, y) !== contains(box, x, y);
      if (edge && start < 0) start = y;
      if (!edge && start >= 0) { path += `M${x} ${start}V${y}`; start = -1; }
    }
  }
  outlines.set(box, path); return path;
}

export function ellipseSelection(box: Box): Box {
  const { width, height } = box;
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const dy = (2 * y + 1) / height - 1;
    for (let x = 0; x < width; x++) {
      const dx = (2 * x + 1) / width - 1;
      if (dx * dx + dy * dy <= 1) mask[y * width + x] = 1;
    }
  }
  return { ...box, mask };
}
