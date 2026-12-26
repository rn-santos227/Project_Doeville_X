import type { Frame } from "../../clip.js";

// null continues the preceding exposure. false starts an empty exposure.
export type Key = Frame | null | false;
export interface Layer { name: string; visible: boolean; keys: Key[] }
export const maxLayers = 16;

export function baseLayer(frames: Frame[]): Layer {
  return { name: "Layer 1", visible: true, keys: frames.map(frame => ({ ...frame })) };
}

export function exposure(layer: Layer, index: number): Frame | undefined {
  for (let i = index; i >= 0; i--) {
    const key = layer.keys[i];
    if (key !== null) return key || undefined;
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
