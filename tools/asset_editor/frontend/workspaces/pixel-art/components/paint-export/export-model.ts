import type { Box } from "../../paint-model.js";
export interface Preset {
  format: "canvas" | "frame" | "sheet" | "sequence";
  scale: number; columns: number; gap: number; metadata: boolean;
}
export function planExport(width: number, height: number, cells: Box[], index: number, p: Preset, name: string) {
  const { scale, format } = p;
  const columns = format === "sheet" ? p.columns : 1;
  const gap = format === "sheet" ? p.gap : 0;
  if (![scale, columns, gap].every(Number.isInteger) || scale < 1 || scale > 16 || columns < 1 ||
      columns > 512 || gap < 0 || gap > 64) throw new Error("Use scale 1–16, columns 1–512 and spacing 0–64.");
  if (format !== "canvas" && !cells.length) throw new Error("Set Sprite Splicer dimensions for a complete grid of up to 512 cells.");
  if (format === "frame" && !cells[index]) throw new Error("Choose a valid frame number.");
  const source = format === "canvas" ? [{ x: 0, y: 0, width, height }] : format === "frame" ? [cells[index]!] : cells;
  const w = source[0]!.width * scale, h = source[0]!.height * scale;
  const cols = format === "sheet" ? Math.min(columns, source.length) : 1;
  const rows = format === "sheet" ? Math.ceil(source.length / cols) : 1;
  const outWidth = cols*w + (cols-1)*gap, outHeight = rows*h + (rows-1)*gap;
  const sequence = format === "sequence";
  if (Math.max(outWidth,outHeight) > 8192 || outWidth*outHeight*(sequence ? source.length : 1) > 16777216)
    throw new Error("Reduce scale, spacing or sheet dimensions. Limit is 8192 per side and 16 megapixels total.");
  const frames = source.map((_, i) => {
    const number = format === "frame" ? index+1 : i+1;
    const suffix = sequence || format === "frame" ? "-" + String(number).padStart(3, "0") : "";
    return { number, file: name + suffix + ".png", x: sequence ? 0 : i%cols*(w+gap),
      y: sequence ? 0 : Math.floor(i/cols)*(h+gap), width: w, height: h };
  });
  return { source, frames, columns: cols, gap, width: outWidth, height: outHeight };
}
