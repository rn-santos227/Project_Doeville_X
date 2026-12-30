import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, cloneArtwork, currentLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { gradientStroke } from "../dist/frontend/workspaces/pixel-art/components/paint-gradient/gradient-model.js";

const colors = { start: [0,0,0,255], end: [255,255,255,255], radial: false, dither: false };
const mirrors = { horizontal: false, vertical: false };
const reds = art => [...currentLayer(art).pixels.filter((_, i) => i % 4 === 0)];

test("linear previews clamp to stops, reverse, and reset at the origin", () => {
  const art = newArtwork(5, 1);
  const draw = gradientStroke(art, cloneArtwork(art), undefined, mirrors, 1, 0, colors);
  draw(3, 0);
  assert.deepEqual(reds(art), [0,0,128,255,255]);
  draw(0, 0);
  assert.deepEqual(reds(art), [255,0,0,0,0]);
  draw(1, 0);
  assert.ok(currentLayer(art).pixels.every(v => !v));
});

test("radial gradient uses Euclidean distance and respects a selection mask", () => {
  const art = newArtwork(3, 3);
  const clip = { x: 0, y: 0, width: 3, height: 3, mask: new Uint8Array([1,1,1,1,1,1,1,1,0]) };
  gradientStroke(art, cloneArtwork(art), clip, mirrors, 1, 1, { ...colors, radial: true })(2, 2);
  assert.deepEqual(reds(art), [255,180,255,180,0,180,255,180,0]);
});

test("dithering uses both endpoint colors and mirrors the pattern", () => {
  for (const radial of [true, false]) {
    const art = newArtwork(16, 8);
    gradientStroke(art, cloneArtwork(art), undefined, { ...mirrors, horizontal: true }, 0, 0,
      { ...colors, dither: true, radial })(7, 0);
    const values = reds(art);
    assert.deepEqual(new Set(values), new Set([0,255]));
    for (let i = 0; i < values.length; i++) assert.equal(values[i], values[i ^ 15]);
  }
});

test("alpha lock preserves partial coverage and empty pixels", () => {
  const art = newArtwork(3, 1), layer = currentLayer(art);
  layer.alphaLocked = true;
  layer.pixels.set([3,2,1,0, 3,2,1,67, 3,2,1,255]);
  gradientStroke(art, cloneArtwork(art), undefined, mirrors, 0, 0, colors)(2, 0);
  assert.deepEqual([...layer.pixels], [3,2,1,0, 128,128,128,67, 255,255,255,255]);
});
