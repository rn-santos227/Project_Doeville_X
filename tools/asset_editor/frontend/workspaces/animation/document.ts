import { validEvents } from "./components/animation-events/events.js";
import { validGuides } from "./components/animation-guides/geometry.js";
import { validMotion } from "./components/animation-stage/motion.js";
import { maxLayers, type Layer } from "./components/animation-timeline/model.js";
import { limit, type Frame } from "./clip.js";

export interface AnimationDocument {
  version: 1 | 2;
  layers?: Layer[];
  active?: number;
  asset: string;
  width: number;
  height: number;
  w: number;
  h: number;
  ms: number;
  name: string;
  loop: boolean;
  onion: boolean;
  index: number;
  frames: Frame[];
}

function integer(value: number, min: number, max: number) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

export function decodeAnimation(text: string): AnimationDocument {
  const doc = JSON.parse(text) as AnimationDocument;
  if ((doc?.version !== 1 && doc?.version !== 2) || typeof doc.asset !== "string" || !doc.asset ||
      typeof doc.name !== "string" || doc.name.length > 64 ||
      typeof doc.loop !== "boolean" || typeof doc.onion !== "boolean" ||
      !integer(doc.width, 1, 0x7fffffff) || !integer(doc.height, 1, 0x7fffffff) ||
      !integer(doc.w, 1, doc.width) || !integer(doc.h, 1, doc.height) ||
      !integer(doc.ms, 1, 60000) || !Array.isArray(doc.frames) || doc.frames.length > limit ||
      !integer(doc.index, 0, Math.max(0, doc.frames.length - 1)) ||
      !doc.frames.every(f => f && typeof f === "object" && !("guides" in f) && validEvents(f.events) && integer(f.w, 1, doc.width) && integer(f.h, 1, doc.height)
        && integer(f.x, 0, doc.width - f.w) && integer(f.y, 0, doc.height - f.h)
        && integer(f.duration, 1, 60000))) {
    throw new Error("Invalid or unsupported animation file.");
  }
  if (doc.version === 1) {
    delete doc.layers;
    delete doc.active;
  } else if (!Array.isArray(doc.layers) || !integer(doc.layers.length, 1, maxLayers) ||
      !integer(doc.active!, 0, doc.layers.length - 1) || !doc.layers.every(layer =>
        layer && typeof layer.name === "string" && layer.name.length <= 48 && typeof layer.visible === "boolean" &&
        (layer.guides === undefined || (Array.isArray(layer.guides) && layer.guides.length === doc.frames.length && layer.guides.every(validGuides))) &&
        Array.isArray(layer.keys) && layer.keys.length === doc.frames.length && layer.keys.every(f =>
          f === false || f === null || (f && typeof f === "object" && !("events" in f) && !("guides" in f) && validMotion(f) && integer(f.w, 1, doc.width) && integer(f.h, 1, doc.height) &&
          integer(f.x, 0, doc.width - f.w) && integer(f.y, 0, doc.height - f.h) && integer(f.duration, 1, 60000))))) {
    throw new Error("Invalid animation layers.");
  }
  return doc;
}

export function draftKey(manifest: string, asset: string) {
  return "doeville:animation:" + JSON.stringify([manifest, asset]);
}

export function checkTexture(doc: AnimationDocument, asset: string, width: number, height: number) {
  if (doc.asset !== asset || doc.width !== width || doc.height !== height) {
    throw new Error("Choose the original texture (" + doc.asset + ", " + doc.width + " × " + doc.height + ") first.");
  }
}
