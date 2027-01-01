import { clearPixels, cloneArtwork, copyPixels, currentLayer } from "../../paint-model.js";
import { selectionFromMask } from "../paint-selection/selection-geometry.js";
import type { Artwork, Box } from "../../paint-model.js";

export interface TransformPose { cx: number; cy: number; width: number; height: number; angle: number; }
export function nudgePose(pose: TransformPose, dx: number, dy: number): TransformPose { return { ...pose, cx: pose.cx + dx, cy: pose.cy + dy }; }
type Size = Pick<TransformPose, "width" | "height">;
export function proportionalSize(reference: Size, axis: keyof Size, value: number): Size {
  const scale = Math.min(value / reference[axis], 2048 / reference.width, 2048 / reference.height);
  return { width: Math.max(1, Math.round(reference.width * scale)), height: Math.max(1, Math.round(reference.height * scale)) };
}
export type TransformHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "rotate" | "move";
export function poseFromBox(box: Box): TransformPose { return { cx: box.x + box.width / 2, cy: box.y + box.height / 2, width: box.width, height: box.height, angle: 0 }; }
function trig(angle: number) {
  const radians = angle * Math.PI / 180;
  const clean = (value: number) => Math.abs(value) < 1e-10 ? 0 : value;
  return { cos: clean(Math.cos(radians)), sin: clean(Math.sin(radians)) };
}
export function transformBounds(pose: TransformPose): Box {
  const { cos, sin } = trig(pose.angle), halfX = (Math.abs(cos) * pose.width + Math.abs(sin) * pose.height) / 2, halfY = (Math.abs(sin) * pose.width + Math.abs(cos) * pose.height) / 2;
  const x = Math.floor(pose.cx - halfX + 1e-9), y = Math.floor(pose.cy - halfY + 1e-9);
  return { x, y, width: Math.ceil(pose.cx + halfX - 1e-9) - x, height: Math.ceil(pose.cy + halfY - 1e-9) - y };
}
export function resizePose(start: TransformPose, handle: TransformHandle, x: number, y: number, keepRatio: boolean, reference: Size = start): TransformPose {
  const hx = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0, hy = handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0;
  const { cos, sin } = trig(start.angle), dx = x - start.cx, dy = y - start.cy;
  const localX = cos * dx + sin * dy, localY = -sin * dx + cos * dy;
  const anchorX = -hx * start.width / 2, anchorY = -hy * start.height / 2;
  let width = hx ? Math.max(1, Math.min(2048, Math.round(hx * (localX - anchorX)))) : start.width;
  let height = hy ? Math.max(1, Math.min(2048, Math.round(hy * (localY - anchorY)))) : start.height;
  if (keepRatio && (hx || hy)) {
    const sx = width / start.width, sy = height / start.height;
    const axis = !hy || (hx && Math.abs(sx - 1) > Math.abs(sy - 1)) ? "width" : "height";
    ({ width, height } = proportionalSize(reference, axis, axis === "width" ? width : height));
  }
  const centerX = hx ? anchorX + hx * width / 2 : 0, centerY = hy ? anchorY + hy * height / 2 : 0;
  return { ...start, width, height, cx: start.cx + cos * centerX - sin * centerY, cy: start.cy + sin * centerX + cos * centerY };
}
export function transformPixels(before: Artwork, source: Box, pose: TransformPose): { artwork: Artwork; selection: Box | undefined } {
  if (![pose.cx, pose.cy, pose.width, pose.height, pose.angle].every(Number.isFinite) || !Number.isInteger(pose.width) || !Number.isInteger(pose.height) || pose.width < 1 || pose.height < 1 || pose.width > 2048 || pose.height > 2048) throw new Error("Use a transform size between 1 and 2048 pixels.");
  const artwork = cloneArtwork(before), layer = currentLayer(artwork), region = copyPixels(before, source);
  if (layer.alphaLocked) throw new Error("Unlock alpha before transforming pixels.");
  if (layer.group?.locked || layer.group?.hidden || layer.locked || !layer.visible) throw new Error("Transforms need a visible, unlocked layer.");
  const initial = poseFromBox(source);
  if (Object.keys(initial).every(key => Math.abs(initial[key as keyof TransformPose] - pose[key as keyof TransformPose]) < 1e-9)) return { artwork, selection: { ...source } };
  clearPixels(artwork, source);
  const bounds = transformBounds(pose), left = Math.max(0, bounds.x), top = Math.max(0, bounds.y), right = Math.min(artwork.width, bounds.x + bounds.width), bottom = Math.min(artwork.height, bounds.y + bounds.height);
  const { cos, sin } = trig(pose.angle), pixels = layer.pixels;
  const width = Math.max(0, right - left), height = Math.max(0, bottom - top), mask = source.mask || pose.angle % 90 !== 0 ? new Uint8Array(width * height) : undefined;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const dx = x + .5 - pose.cx, dy = y + .5 - pose.cy;
    const u = (cos * dx + sin * dy) / pose.width + .5, v = (-sin * dx + cos * dy) / pose.height + .5;
    if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
    // Read a single original pixel. No interpolated colors or antialiased edges.
    const cell = Math.floor(v * source.height) * source.width + Math.floor(u * source.width), index = cell * 4;
    if (source.mask && !source.mask[cell]) continue;
    if (mask) mask[(y - top) * width + x - left] = 1;
    const alpha = region.pixels[index + 3]! / 255;
    if (!alpha) continue;
    const target = (y * artwork.width + x) * 4, background = pixels[target + 3]! / 255, combined = alpha + background * (1 - alpha);
    for (let channel = 0; channel < 3; channel++) pixels[target + channel] = (region.pixels[index + channel]! * alpha + pixels[target + channel]! * background * (1 - alpha)) / combined;
    pixels[target + 3] = combined * 255;
  }
  const box = { x: left, y: top, width, height };
  return { artwork, selection: width && height ? mask ? selectionFromMask(box, mask) : box : undefined };
}
