import type { Guides, GuidedPose } from "../animation-guides/geometry.js";
import { interpolate, type Pose } from "../animation-stage/motion.js";
import { limit, type Frame } from "../../clip.js";

// null continues the preceding exposure. false starts an empty exposure.
export type Key = Pose | null | false;
export interface Layer { name: string; visible: boolean; keys: Key[]; guides?: (Guides | null)[] }
export const maxLayers = 16;

export function baseLayer(frames: Frame[]): Layer {
  return { name: "Layer 1", visible: true, keys: frames.map(({ events, ...frame }) => frame) };
}

// A shared endpoint selects its outgoing tween first.
export function tweenAt(layer: Layer, index: number) {
  for (let i = index; i >= 0; i--) {
    const key = layer.keys[i];
    if (key === null || (key && key.spriteOnly)) continue;
    if (!key) return;
    if (key.tween) {
      const end = nextKey(layer, i);
      if (layer.keys[end] && end >= index) return { key, start: i, end };
    }
    if (i !== index) return;
  }
}

export function exposure(layer: Layer, index: number): Pose | undefined {
  const span = tweenAt(layer, index);
  for (let i = index; i >= 0; i--) {
    const key = layer.keys[i];
    if (key === null) continue;
    if (!key) return;
    if (span && span.start < index && index < span.end) {
      const target = layer.keys[span.end];
      if (target) {
        const pose = interpolate(span.key, target, (index - span.start) / (span.end - span.start));
        return { ...key, transform: pose.transform };
      }
    }
    return key;
  }
}

// Connect existing poses without inserting frames or replacing their source rectangles.
export function tweenThrough(layer: Layer, start: number, end: number) {
  const first = layer.keys[start], last = layer.keys[end];
  if (!first || !last || !Number.isInteger(end) || end <= start) {
    throw new Error("Choose a later sprite key as the end frame.");
  }
  for (let i = start + 1; i < end; i++) {
    const key = layer.keys[i];
    if (key === false || (key && (key.tween || key.transform))) {
      throw new Error("End the tween before a blank or an existing motion key.");
    }
  }
  first.spriteOnly = last.spriteOnly = false;
  first.tween = true;
  for (let i = start + 1; i < end; i++) {
    const key = layer.keys[i];
    if (key) key.spriteOnly = true;
  }
  return end;
}

export function composite(layers: Layer[], index: number): GuidedPose[] {
  return layers.flatMap(layer => {
    const frame = layer.visible && exposure(layer, index);
    const guides = layer.guides?.[index];
    return frame ? [guides ? { ...frame, guides } : frame] : [];
  });
}

export function insertFrame(frames: Frame[], layers: Layer[], index: number, copy: boolean) {
  const inserted = structuredClone(frames[index]!);
  if (!copy) delete inserted.events;
  frames.splice(index + 1, 0, inserted);
  for (const layer of layers) {
    const pose = exposure(layer, index);
    layer.guides?.splice(index + 1, 0, structuredClone(layer.guides[index]!));
    layer.keys.splice(index + 1, 0, copy ? (pose ? { ...pose } : false) : null);
  }
}

export function removeFrame(frames: Frame[], layers: Layer[], index: number) {
  frames.splice(index, 1);
  for (const { keys, guides } of layers) {
    guides?.splice(index, 1);
    const removed = keys.splice(index, 1)[0]!;
    if (keys[index] === null) keys[index] = removed;
  }
}

export function moveFrame(frames: Frame[], layers: Layer[], index: number, target: number) {
  for (const layer of layers) {
    layer.guides?.splice(target, 0, layer.guides.splice(index, 1)[0]!);
    const poses = layer.keys.map((_, i) => exposure(layer, i));
    poses.splice(target, 0, poses.splice(index, 1)[0]);
    layer.keys.splice(target, 0, layer.keys.splice(index, 1)[0]!);
    for (let i = 0; i < poses.length; i++) {
      if (layer.keys[i] === null && poses[i] !== poses[i - 1]) layer.keys[i] = poses[i] ?? false;
    }
  }
  frames.splice(target, 0, frames.splice(index, 1)[0]!);
}

export function nextKey(layer: Layer, index: number) {
  for (let i = index + 1; i < layer.keys.length; i++) {
    const key = layer.keys[i];
    if (key === false || (key && !key.spriteOnly)) return i;
  }
  return -1;
}

// Tween spans run from a key up to the next non-blank key.
export function toggleTween(frames: Frame[], layers: Layer[], active: number, index: number) {
  const layer = layers[active]!;
  const start = layer.keys[index];
  if (!start) return index;
  if (start.tween) {
    start.tween = false;
    for (let i = index + 1; i < layer.keys.length; i++) {
      const key = layer.keys[i];
      if (key === null) continue;
      if (!key || !key.spriteOnly) break;
      delete key.spriteOnly;
    }
    return index;
  }
  let end = nextKey(layer, index);
  if (end >= 0 && !layer.keys[end]) throw new Error("Replace the blank end key with a sprite first.");
  if (end === -1) {
    end = Math.max(index + 10, frames.length - 1);
    if (end >= limit) throw new Error("Leave room for a tween or add an end key.");
    while (frames.length <= end) insertFrame(frames, layers, frames.length - 1, false);
    layer.keys[end] = { ...start, tween: false };
  } else if (end === index + 1) {
    if (frames.length + 9 > limit) throw new Error("Not enough room for nine intermediate frames.");
    for (let i = 0; i < 9; i++) insertFrame(frames, layers, index, false);
    end += 9;
  }
  start.tween = true;
  return end;
}
