import { interpolate, type Pose } from "../animation-stage/motion.js";
import { limit, type Frame } from "../../clip.js";

// null continues the preceding exposure. false starts an empty exposure.
export type Key = Pose | null | false;
export interface Layer { name: string; visible: boolean; keys: Key[] }
export const maxLayers = 16;

export function baseLayer(frames: Frame[]): Layer {
  return { name: "Layer 1", visible: true, keys: frames.map(frame => ({ ...frame })) };
}

// A shared endpoint selects its outgoing tween first.
export function tweenAt(layer: Layer, index: number) {
  for (let i = index; i >= 0; i--) {
    const key = layer.keys[i];
    if (key === null) continue;
    if (!key) return;
    if (key.tween) {
      const end = nextKey(layer, i);
      if (layer.keys[end] && end >= index) return { key, start: i, end };
    }
    if (i !== index) return;
  }
}

export function exposure(layer: Layer, index: number): Pose | undefined {
  for (let i = index; i >= 0; i--) {
    const key = layer.keys[i];
    if (key === null) continue;
    if (!key) return;
    if (key.tween && i < index) {
      const end = nextKey(layer, i);
      const target = layer.keys[end];
      if (target) return interpolate(key, target, (index - i) / (end - i));
    }
    return key;
  }
}

export function composite(layers: Layer[], index: number) {
  return layers.flatMap(layer => {
    const frame = layer.visible && exposure(layer, index);
    return frame ? [frame] : [];
  });
}

export function insertFrame(frames: Frame[], layers: Layer[], index: number, copy: boolean) {
  frames.splice(index + 1, 0, { ...frames[index]! });
  for (const layer of layers) {
    const pose = exposure(layer, index);
    layer.keys.splice(index + 1, 0, copy ? (pose ? { ...pose } : false) : null);
  }
}

export function removeFrame(frames: Frame[], layers: Layer[], index: number) {
  frames.splice(index, 1);
  for (const { keys } of layers) {
    const removed = keys.splice(index, 1)[0]!;
    if (keys[index] === null) keys[index] = removed;
  }
}

export function moveFrame(frames: Frame[], layers: Layer[], index: number, target: number) {
  for (const layer of layers) {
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
  for (let i = index + 1; i < layer.keys.length; i++) if (layer.keys[i] !== null) return i;
  return -1;
}

// Tween spans run from a key up to the next non-blank key.
export function toggleTween(frames: Frame[], layers: Layer[], active: number, index: number) {
  const layer = layers[active]!;
  const start = layer.keys[index];
  if (!start) return index;
  if (start.tween) {
    start.tween = false;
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
