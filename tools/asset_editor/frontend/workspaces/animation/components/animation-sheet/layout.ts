import { limit, type Frame } from "../../clip.js";
import { checkTexture, type AnimationDocument } from "../../document.js";

// Original indices retain identity. Negative values are copies encoded as -1-index.
export interface Layout {
  width: number; height: number; w: number; h: number;
  order: (number | null)[];
}

export function dimensions({ width, height, w, h, order }: Layout) {
  const count = width / w * (height / h);
  if (![width, height, w, h].every(n => Number.isInteger(n) && n > 0 && n <= 2048)
      || width % w || height % h || count > limit || !Array.isArray(order) || !order.length || order.length > limit
      || order.some(n => n !== null && (!Number.isInteger(n) || n < -count || n >= count))) {
    throw new Error("Use a complete grid of up to 512 cells.");
  }
  const columns = height === h ? Math.min(order.length, Math.floor(2048 / w)) : Math.min(width / w, order.length);
  const rows = Math.ceil(order.length / columns);
  if (rows * h > 2048 || columns * rows > limit) throw new Error("Sheet exceeds the editor size limit.");
  return { width: columns * w, height: rows * h };
}

export function remap(doc: AnimationDocument, layout: Layout) {
  const { width, height, w, h, order } = layout;
  checkTexture(doc, doc.asset, width, height);
  const size = dimensions(layout);
  const next = structuredClone(doc);
  function move(frame: Frame) {
    const col = Math.floor(frame.x / w), row = Math.floor(frame.y / h);
    const index = order.indexOf(row * (width / w) + col);
    if (index < 0) throw new Error("Sprite " + (row * (width / w) + col + 1) + " is used by " + (doc.name || "the current draft") + ".");
    if (frame.x % w + frame.w > w || frame.y % h + frame.h > h)
      throw new Error("A frame in " + doc.name + " spans multiple cells. Choose a matching grid.");
    frame.x = index * w % size.width + frame.x % w;
    frame.y = Math.floor(index * w / size.width) * h + frame.y % h;
  }
  next.frames.forEach(move);
  next.layers?.forEach(layer => layer.keys.forEach(key => { if (key) move(key); }));
  return { ...next, ...size, w: Math.min(size.width, doc.w), h: Math.min(size.height, doc.h) };
}
