import { cloneArtwork, currentLayer, type Artwork, type Box } from "../../paint-model.js";
import { extractFrame, writeFrame } from "./frame-model.js";

export type FrameAction = (target: Artwork) => void;
type Batch = Map<number, Artwork>;

export function selectFrames(selection: Set<number>, active: number, index: number, range: boolean) {
  if (range) {
    selection.clear();
    for (let i = Math.min(active, index); i <= Math.max(active, index); i++) selection.add(i);
  } else if (selection.has(index)) selection.delete(index);
  else selection.add(index);
  selection.add(active);
}

// For edits without a replayable operation transfer only changed pixels, never
// the entire pose. Respect each destination layer's transparency lock.
export function copyChanges(before: Artwork, after: Artwork, target: Artwork) {
  for (const [index, layer] of target.layers.entries()) {
    if (layer.locked || layer.group?.locked || layer.group?.hidden || !layer.visible) continue;
    const old = before.layers[index]!.pixels, next = after.layers[index]!.pixels;
    for (let i = 0; i < old.length; i += 4) {
      if (old[i] === next[i] && old[i+1] === next[i+1] && old[i+2] === next[i+2] && old[i+3] === next[i+3]) continue;
      if (layer.alphaLocked && (!layer.pixels[i+3] || !next[i+3])) continue;
      layer.pixels.set(next.subarray(i, i + (layer.alphaLocked ? 3 : 4)), i);
    }
  }
}

// Store each shared edit once. Independent frame histories may be undone
// out of order only when no newer edit touches a member of that batch.
export class FrameEdits {
  private cache = new Map<number, Artwork>();
  private trimmed = false;
  private past: Batch[] = [];
  private future: Batch[] = [];
  constructor(private sheet: Artwork, private boxes: Box[]) {}

  get dirty() { return this.trimmed || this.past.length > 0; }
  get(index: number) {
    const cached = this.cache.get(index);
    return cached ? cloneArtwork(cached) : extractFrame(this.sheet, this.boxes[index]!);
  }
  private put(index: number, art: Artwork) {
    this.cache.set(index, cloneArtwork(art));
    writeFrame(this.sheet, art, this.boxes[index]!);
  }
  commit(index: number, before: Artwork, after: Artwork, selected: Set<number>, action?: FrameAction) {
    const snapshots: Batch = new Map([[index, before]]);
    const updates: Batch = new Map([[index, after]]);
    for (const other of selected) {
      if (other === index) continue;
      const source = this.get(other), target = cloneArtwork(source);
      target.active = after.active;
      const locked = currentLayer(target).alphaLocked;
      if (currentLayer(after).alphaLocked) currentLayer(target).alphaLocked = true;
      if (action) action(target);
      else copyChanges(before, after, target);
      if (!locked) delete currentLayer(target).alphaLocked;
      snapshots.set(other, source);
      updates.set(other, target);
    }
    for (const [id, frame] of updates) this.put(id, frame);
    this.past.push(snapshots);
    const changed = new Set(updates.keys());
    for (let i = this.future.length - 1; i >= 0; i--) {
      const batch = this.future[i]!;
      if (![...batch.keys()].some(id => changed.has(id))) continue;
      for (const id of batch.keys()) changed.add(id);
      this.future.splice(i, 1);
    }
    const bytes = after.width * after.height * after.layers.length * 4;
    let total = this.past.reduce((sum, batch) => sum + batch.size * bytes, 0);
    while (this.past.length > 1 && (total > 32 * 1024 * 1024 || this.past.length > 80)) {
      this.trimmed = true;
      total -= this.past.shift()!.size * bytes;
    }
  }
  private find(index: number, stack: Batch[]) {
    const blocked = new Set<number>();
    for (let i = stack.length - 1; i >= 0; i--) {
      const batch = stack[i]!;
      if (batch.has(index)) return [...batch.keys()].some(id => blocked.has(id)) ? -1 : i;
      for (const id of batch.keys()) blocked.add(id);
    }
    return -1;
  }
  canStep(index: number, redo: boolean) {
    return this.find(index, redo ? this.future : this.past) >= 0;
  }
  step(index: number, redo: boolean) {
    const from = redo ? this.future : this.past, position = this.find(index, from);
    if (position < 0) return;
    const batch = from.splice(position, 1)[0]!, inverse: Batch = new Map();
    for (const [id, frame] of batch) {
      inverse.set(id, this.get(id));
      this.put(id, frame);
    }
    (redo ? this.past : this.future).push(inverse);
    return this.get(index);
  }
}
