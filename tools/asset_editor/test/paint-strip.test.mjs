import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, currentLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { frameGrid, tintGhost, playbackFrame } from "../dist/frontend/workspaces/pixel-art/components/paint-frame/strip-model.js";
import { extractFrame, mergeFrame } from "../dist/frontend/workspaces/pixel-art/components/paint-frame/frame-model.js";

const cell = { x: 0, y: 0, width: 2, height: 2 };
test("frame strip uses row order and rejects incomplete or oversized grids", () => {
  const sheet = newArtwork(6, 4);
  assert.deepEqual(frameGrid(sheet, cell).map(b => [b.x, b.y]), [[0,0],[2,0],[4,0],[0,2],[2,2],[4,2]]);
  assert.deepEqual(frameGrid(sheet, { ...cell, x: 1 }), []);
  assert.deepEqual(frameGrid(newArtwork(5, 4), cell), []);
  assert.deepEqual(frameGrid(newArtwork(128, 128), cell), []);
});

test("neighbor tints are distinct and preserve alpha", () => {
  const prev = new Uint8ClampedArray([50,60,70,92, 1,2,3,0]), next = prev.slice();
  tintGhost(prev, true);
  tintGhost(next, false);
  assert.ok(prev[0] > prev[2] && next[2] > next[0]);
  for (const pixels of [prev,next]) assert.deepEqual([...pixels.slice(3)], [92,1,2,3,0]);
});

test("switching and applying keeps earlier edits and never mutates the original sheet", () => {
  const original = newArtwork(6, 4), boxes = frameGrid(original, cell);
  let sheet = original;
  for (const index of [1,5,0]) {
    const frame = extractFrame(sheet, boxes[index]);
    currentLayer(frame).pixels.set([index + 1,0,0,255]);
    sheet = mergeFrame(sheet, frame, boxes[index]);
  }
  assert.deepEqual(boxes.map(b => currentLayer(extractFrame(sheet,b)).pixels[0]), [1,2,0,0,0,6]);
  assert.ok(currentLayer(original).pixels.every(v => v === 0));
});

test("playback respects FPS and wraps even across skipped frames", () => {
  assert.deepEqual(playbackFrame(499, 2, 8, true), { index: 0, ended: false });
  assert.equal(playbackFrame(500, 2, 8, true).index, 1);
  assert.equal(playbackFrame(500, 60, 8, true).index, 6);
  assert.equal(playbackFrame(4000, 2, 8, true).index, 0);
});
test("single playback holds the last frame for a full interval before ending", () => {
  assert.deepEqual(playbackFrame(3999, 2, 8, false), { index: 7, ended: false });
  assert.deepEqual(playbackFrame(4000, 2, 8, false), { index: 7, ended: true });
});
