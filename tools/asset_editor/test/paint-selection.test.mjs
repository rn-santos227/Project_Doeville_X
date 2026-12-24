import assert from "node:assert/strict";
import { test } from "node:test";
import { cloneArtwork, currentLayer, newArtwork, newLayer, PaintHistory, putPixel } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { copySelection, cutSelection, pasteSelection } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/selection-model.js";

const box = { x: 1, y: 1, width: 2, height: 2 }, color = [12, 34, 56, 128];
const pixel = (art, x, y) => Array.from(currentLayer(art).pixels.subarray((y * art.width + x) * 4, (y * art.width + x + 1) * 4));
function fixture() {
  const art = newArtwork(4, 4);
  putPixel(art, currentLayer(art).pixels, 1, 1, color);
  putPixel(art, currentLayer(art).pixels, 0, 0, [90, 80, 70, 255]);
  currentLayer(art).opacity = .6;
  return art;
}
test("cut clears only selected pixels, restores through undo/redo, and keeps an independent paste buffer", () => {
  let art = fixture(); const before = cloneArtwork(art), history = new PaintHistory();
  const copied = cutSelection(art, box); history.push(before);
  assert.deepEqual(pixel(art, 1, 1), [0, 0, 0, 0]); assert.deepEqual(pixel(art, 0, 0), [90, 80, 70, 255]);
  art = history.undo(art); assert.deepEqual(art, before);
  art = history.redo(art); assert.deepEqual(pixel(art, 1, 1), [0, 0, 0, 0]);
  assert.deepEqual(pasteSelection(art, copied), box);
  assert.deepEqual(pixel(art, 1, 1), color); assert.equal(currentLayer(art).opacity, .6);
  assert.deepEqual(pixel(art, 0, 0), [0, 0, 0, 0]);
  currentLayer(art).pixels.fill(0); assert.deepEqual(Array.from(copied.region.pixels.subarray(0, 4)), color);
});
test("duplicate places only the selected area above its source with one undoable layer change", () => {
  let art = fixture(); const sourceId = art.active;
  art.layers.push(newLayer(4, 4, "Above"));
  const before = cloneArtwork(art), history = new PaintHistory();
  const clipboard = copySelection(art, { x: 0, y: 0, width: 1, height: 1 });
  assert.deepEqual(pasteSelection(art, copySelection(art, box), "copy"), box); history.push(before);
  assert.equal(art.layers.length, 3); assert.equal(art.layers[0].id, sourceId); assert.equal(art.layers[1].id, art.active);
  assert.deepEqual(art.layers[0], before.layers[0]); assert.deepEqual(art.layers[2], before.layers[1]);
  assert.equal(currentLayer(art).name, "Layer 1 copy"); assert.equal(currentLayer(art).opacity, .6);
  assert.deepEqual(pixel(art, 1, 1), color); assert.deepEqual(pixel(art, 0, 0), [0, 0, 0, 0]);
  assert.deepEqual(Array.from(clipboard.region.pixels), [90, 80, 70, 255]);
  const duplicated = cloneArtwork(art);
  art = history.undo(art); assert.deepEqual(art, before);
  art = history.redo(art); assert.deepEqual(art, duplicated);
});
test("cut respects layer protection and failed layer allocation leaves the artwork intact", () => {
  const art = fixture(), layer = currentLayer(art);
  for (const flag of ["locked", "visible"]) {
    layer[flag] = flag === "locked";
    const before = cloneArtwork(art); assert.throws(() => cutSelection(art, box)); assert.deepEqual(art, before);
    layer[flag] = flag !== "locked";
  }
  const copied = copySelection(art, box);
  while (art.layers.length < 16) art.layers.push(newLayer(4, 4, "Extra"));
  const before = cloneArtwork(art); assert.throws(() => pasteSelection(art, copied, "copy")); assert.deepEqual(art, before);
  const large = newArtwork(1024, 1024); large.layers.push(newLayer(1024, 1024, "Second"));
  assert.throws(() => pasteSelection(large, copied)); assert.equal(large.layers.length, 2);
});
