import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, cloneArtwork, currentLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { ditherPixel, ditherBrush, shadeBrush } from "../dist/frontend/workspaces/pixel-art/components/paint-tone/tone-model.js";

const mirrors = { horizontal: false, vertical: false };

test("dither tiles repeat and retain density when reversed", () => {
  for (let n = 1; n < 16; n++) {
    const tile = Array.from({ length: 16 }, (_, i) => ditherPixel(i % 4, i >> 2, n, false));
    assert.equal(tile.filter(Boolean).length, n);
    tile.forEach((value, i) => assert.equal(ditherPixel(i % 4 + 4, i >> 2, 16 - n, true), !value));
  }
});

test("mirrored dither leaves gaps untouched unless a second color is chosen", () => {
  const art = newArtwork(4, 1), pixels = currentLayer(art).pixels;
  const ink = [100, 50, 25, 255], gap = [1, 2, 3, 255];
  const brush = second => ditherBrush(art, { ...mirrors, horizontal: true }, 4, undefined, ink, 8, false, second);
  brush()(2, 0);
  assert.deepEqual([...pixels], [...ink, ...Array(8).fill(0), ...ink]);
  brush(gap)(2, 0);
  assert.deepEqual([...pixels], [...ink, ...gap, ...gap, ...ink]);
});

test("shade respects masks and alpha and only builds up between strokes", () => {
  const art = newArtwork(3, 1), pixels = currentLayer(art).pixels;
  pixels.set([100, 200, 50, 128, 1, 2, 3, 0, 40, 60, 80, 255]);
  const clip = { x: 0, y: 0, width: 3, height: 1, mask: new Uint8Array([1, 1, 0]) };
  const stroke = lighten => shadeBrush(art, cloneArtwork(art), mirrors, 3, clip, lighten, 20);
  const darken = stroke(false);
  darken(0, 0);
  darken(1, 0);
  assert.deepEqual([...pixels], [80, 160, 40, 128, 1, 2, 3, 0, 40, 60, 80, 255]);
  stroke(true)(1, 0);
  assert.deepEqual([...pixels.slice(0, 4)], [115, 179, 83, 128]);
});
