import type { Artwork, Layer } from "../../paint-model.js";
import { normalizeBase } from "./clipping.js";

export interface LayerGroup { readonly id: string; readonly name: string; readonly hidden: boolean; readonly locked: boolean }

export function readGroup(value: unknown): LayerGroup | undefined {
  if (value === undefined) return;
  const group = value as LayerGroup;
  if (!group || typeof group.id !== "string" || !group.id || group.id.length > 100 ||
      typeof group.name !== "string" || !group.name.trim() || group.name.length > 100 ||
      typeof group.hidden !== "boolean" || typeof group.locked !== "boolean") throw new Error("Invalid layer group.");
  return { id: group.id, name: group.name, hidden: group.hidden, locked: group.locked };
}

export function validateGroups(layers: Layer[]) {
  const seen = new Set<string>();
  let previous: LayerGroup | undefined;
  for (const { group } of layers) {
    if (group && seen.has(group.id) && (previous?.id !== group.id || previous.name !== group.name ||
        previous.hidden !== group.hidden || previous.locked !== group.locked)) throw new Error("Inconsistent layer group.");
    if (group) seen.add(group.id);
    previous = group;
  }
}

export function updateGroup(art: Artwork, group: LayerGroup, changes?: Partial<Omit<LayerGroup, "id">>) {
  const next = changes && { ...group, ...changes };
  for (const layer of art.layers) {
    if (layer.group?.id !== group.id) continue;
    if (next) layer.group = next;
    else delete layer.group;
  }
}

export function groupLayer(art: Artwork, layer: Layer) {
  if (!layer.group) {
    let i = 1;
    while (art.layers.some(item => item.group?.name === "Group " + i)) i++;
    layer.group = { id: crypto.randomUUID(), name: "Group " + i, hidden: false, locked: false };
  } else {
    const members = art.layers.filter(item => item.group?.id === layer.group!.id);
    if (members.length > 1 && members[0] !== layer && members[members.length - 1] !== layer) {
      art.layers.splice(art.layers.indexOf(layer), 1);
      art.layers.splice(art.layers.indexOf(members[members.length - 1]!) + 1, 0, layer);
    }
    delete layer.group;
  }
}

export function moveLayer(art: Artwork, from: string, to: string, into?: LayerGroup) {
  const start = art.layers.findIndex(item => item.id === from);
  const end = art.layers.findIndex(item => item.id === to);
  if (start < 0 || end < 0 || start === end) return;
  const layer = art.layers[start]!, group = into ?? art.layers[end]!.group;
  if (layer.group?.locked || group?.locked) throw new Error("Unlock the group before moving layers.");
  art.layers.splice(start, 1);
  if (group) layer.group = group;
  else delete layer.group;
  art.layers.splice(into ? end + (start > end ? 1 : 0) : end, 0, layer);
  normalizeBase(art.layers);
}
