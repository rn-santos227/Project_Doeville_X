import { contains } from "../../paint-model.js";
import type { Box } from "../../paint-model.js";
import { combineSelection, selectionFromMask } from "./selection-geometry.js";

export function borderSelection(selection: Box | undefined, width: number, height: number, amount: number): Box | undefined {
  const interior = sizeSelection(selection, width, height, amount, "shrink");
  // Keep the rim inside every selected edge, including the edges surrounding holes.
  return interior ? combineSelection(selection, interior, "subtract") : selection;
}

export function sizeSelection(selection: Box | undefined, width: number, height: number, amount: number, operation: "grow" | "shrink" | "smooth"): Box | undefined {
  if (!Number.isInteger(amount) || amount < 0 || amount > 2048) throw new Error("Use a whole pixel amount from 0 to 2048.");
  if (!selection || !amount) return selection;
  const smooth = operation === "smooth";
  const horizontal = smooth ? new Uint16Array(width * height) : new Uint8Array(width * height), result = new Uint8Array(width * height);
  const span = amount * 2 + 1, grow = operation === "grow";
  // Two sliding windows keep all operations O(canvas pixels), regardless of radius.
  // Grow/Shrink treat outside as unselected; Smooth counts only neighbors inside the canvas.
  for (let y = 0; y < height; y++) {
    let count = 0;
    for (let x = 0; x <= Math.min(amount, width - 1); x++) if (contains(selection, x, y)) count++;
    for (let x = 0; x < width; x++) {
      horizontal[y * width + x] = smooth ? count : Number(grow ? count > 0 : count === span);
      if (x - amount >= 0 && contains(selection, x - amount, y)) count--;
      if (x + amount + 1 < width && contains(selection, x + amount + 1, y)) count++;
    }
  }
  for (let x = 0; x < width; x++) {
    let count = 0;
    const columns = Math.min(width - 1, x + amount) - Math.max(0, x - amount) + 1;
    for (let y = 0; y <= Math.min(amount, height - 1); y++) count += horizontal[y * width + x]!;
    for (let y = 0; y < height; y++) {
      if (smooth) {
        const area = columns * (Math.min(height - 1, y + amount) - Math.max(0, y - amount) + 1);
        result[y * width + x] = Number(count * 2 === area ? contains(selection, x, y) : count * 2 > area);
      } else result[y * width + x] = Number(grow ? count > 0 : count === span);
      if (y - amount >= 0) count -= horizontal[(y - amount) * width + x]!;
      if (y + amount + 1 < height) count += horizontal[(y + amount + 1) * width + x]!;
    }
  }
  return selectionFromMask({ x: 0, y: 0, width, height }, result);
}
