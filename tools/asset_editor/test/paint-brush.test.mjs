import test from "node:test";
import assert from "node:assert/strict";
import { brush, reflect, perfectPen } from "../dist/frontend/workspaces/pixel-art/components/paint-brush/brush-model.js";
import { newArtwork, currentLayer, line, sprayPattern } from "../dist/frontend/workspaces/pixel-art/paint-model.js";

const both = { horizontal: true, vertical: true };
const ink = [40, 80, 120, 255];
function pixel(art, x, y) {
  const i = (y * art.width + x) * 4;
  return [...currentLayer(art).pixels.slice(i, i + 4)];
}

test("mirror axes reflect independently and never double plot a center pixel", () => {
  const art = newArtwork(5, 7);
  const dots = [];
  const collect = (x, y) => dots.push([x, y]);
  reflect(art, { horizontal: true, vertical: false }, collect)(0, 1);
  reflect(art, { horizontal: false, vertical: true }, collect)(1, 0);
  reflect(art, both, collect)(2, 3);
  assert.deepEqual(dots, [[0, 1], [4, 1], [1, 0], [1, 6], [2, 3]]);
});

test("even stamps reflect individual pixels and respect masked selections", () => {
  const art = newArtwork(8, 8);
  const mask = new Uint8Array(64).fill(1);
  mask[63] = 0;
  brush(art, both, ink, 2, { x: 0, y: 0, width: 8, height: 8, mask }).stamp(1, 1);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const expected = (x < 2 || x >= 6) && (y < 2 || y >= 6) && mask[y * 8 + x];
    assert.equal(pixel(art, x, y)[3], expected ? 255 : 0);
  }
});

test("pixel perfect trims staircase corners, restoring original colors on every axis", () => {
  const art = newArtwork(8, 8);
  const prior = [1, 11, 111, 137];
  brush(art, both, prior, 1).pixel(2, 1);
  const pen = perfectPen(art, both, ink);
  line(1, 1, 2, 1, pen);
  line(2, 1, 2, 2, pen);
  line(2, 2, 3, 2, pen);
  line(3, 2, 3, 3, pen);
  for (const [x, y, color] of [[1, 1, ink], [2, 1, prior], [2, 2, ink], [3, 2, [0,0,0,0]], [3, 3, ink]]) {
    reflect(art, both, (a, b) => assert.deepEqual(pixel(art, a, b), color))(x, y);
  }
});

test("revisiting a trimmed point keeps earlier ink and spray mirrors the same random sample", () => {
  const art = newArtwork(12, 12);
  const pen = perfectPen(art, both, ink);
  pen(2, 1); pen(1, 1); pen(2, 1); pen(2, 2);
  assert.deepEqual(pixel(art, 2, 1), ink);
  sprayPattern(4, 4, 3, brush(art, both, ink, 1).pixel, () => 1);
  for (const x of [5, 6]) for (const y of [4, 7]) assert.deepEqual(pixel(art, x, y), ink);
});
