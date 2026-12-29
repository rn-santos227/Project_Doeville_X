import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, currentLayer, putPixel, clearPixels, floodFill, encodeArtwork, decodeArtwork, PaintHistory, cloneArtwork } from "../dist/frontend/workspaces/pixel-art/paint-model.js";

test("alpha lock preserves translucent pixels and skips gaps and erasing", () => {
  const art = newArtwork(3, 1), layer = currentLayer(art);
  layer.alphaLocked = true;
  layer.pixels.set([1,2,3,0, 4,5,6,85, 4,5,6,85]);
  floodFill(art, 0, 0, [9,8,7,255]);
  floodFill(art, 1, 0, [9,8,7,255]);
  putPixel(art, layer.pixels, 0, 0, [5,6,7,255]);
  putPixel(art, layer.pixels, 1, 0, [5,6,7,255]);
  putPixel(art, layer.pixels, 2, 0, [0,0,0,0]);
  assert.throws(() => clearPixels(art, { x: 0, y: 0, width: 3, height: 1 }), /Unlock alpha/);
  assert.deepEqual([...layer.pixels], [1,2,3,0, 5,6,7,85, 9,8,7,85]);
});

test("alpha lock survives undo, redo and layered file round trips", () => {
  const art = newArtwork(2, 2), history = new PaintHistory();
  history.push(cloneArtwork(art));
  currentLayer(art).alphaLocked = true;
  const before = history.undo(art);
  assert.ok(!currentLayer(before).alphaLocked);
  const saved = encodeArtwork(history.redo(before));
  assert.equal(currentLayer(decodeArtwork(saved)).alphaLocked, true);
  assert.throws(() => decodeArtwork(saved.replace('"alphaLocked":true', '"alphaLocked":1')), /alpha lock/);
});
