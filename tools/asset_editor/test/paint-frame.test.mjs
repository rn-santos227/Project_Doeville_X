import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, newLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { extractFrame, mergeFrame } from "../dist/frontend/workspaces/pixel-art/components/paint-frame/frame-model.js";

const box = { x: 2, y: 1, width: 2, height: 2 };

test("frame edits only replace selected pixels on unlocked source layers", () => {
  const sheet = newArtwork(6, 4);
  sheet.layers.push(newLayer(6, 4, "Outline"));
  sheet.layers[0].pixels.fill(255);
  sheet.layers[1].locked = true;
  const frame = extractFrame(sheet, box);
  assert.equal(frame.layers[0].pixels.length, 16);
  frame.layers[0].pixels.fill(0);
  frame.layers[1].pixels.fill(255);
  frame.layers.reverse();
  const result = mergeFrame(sheet, frame, box);
  const expected = new Uint8ClampedArray(96).fill(255);
  expected.fill(0, 32, 40);
  expected.fill(0, 56, 64);
  assert.deepEqual([...result.layers[0].pixels], [...expected]);
  assert.ok(sheet.layers[0].pixels.every(value => value === 255));
  assert.ok(result.layers[1].pixels.every(value => value === 0));
});

test("reject invalid rectangles and incompatible frame edits", () => {
  const sheet = newArtwork(6, 4);
  for (const x of [-1, 0.5, 5]) {
    assert.throws(() => extractFrame(sheet, { ...box, x }), /outside/);
  }
  const frame = extractFrame(sheet, box);
  assert.throws(() => mergeFrame(sheet, { ...frame, width: 3 }, box), /dimensions/);
  frame.layers[0].id += "-other";
  assert.throws(() => mergeFrame(sheet, frame, box), /layers changed/);
});
