import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, currentLayer, floodFill, line } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { brush } from "../dist/frontend/workspaces/pixel-art/components/paint-brush/brush-model.js";
import { ditherBrush } from "../dist/frontend/workspaces/pixel-art/components/paint-tone/tone-model.js";

const wrap = { horizontal: false, vertical: false, wrap: true };
const ink = [30, 60, 90, 255];
const alpha = art => [...currentLayer(art).pixels].filter((_, i) => i % 4 === 3);

test("a seam stroke never draws a line through the middle", () => {
  const art = newArtwork(6, 1);
  line(4, 0, 7, 0, brush(art, wrap, ink, 1).stamp);
  assert.deepEqual(alpha(art), [255, 255, 0, 0, 255, 255]);
});

test("corner stamps wrap both axes before selection clipping", () => {
  const art = newArtwork(3, 3);
  brush(art, wrap, ink, 2, { x: 0, y: 2, width: 3, height: 1 }).stamp(0, 0);
  assert.deepEqual(alpha(art), [0,0,0, 0,0,0, 255,0,255]);
});

test("dither anchors to the destination on odd width tiles", () => {
  const art = newArtwork(3, 1);
  ditherBrush(art, wrap, 1, undefined, ink, 8, false)(-1, 0);
  assert.deepEqual(alpha(art), [0, 0, 255]);
});

test("bucket crosses a seam only when enabled", () => {
  for (const enabled of [false, true]) {
    const art = newArtwork(3, 1);
    currentLayer(art).pixels[7] = 128;
    floodFill(art, 0, 0, ink, undefined, enabled);
    assert.deepEqual(alpha(art), [255, 128, enabled ? 255 : 0]);
  }
});
