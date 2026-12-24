import assert from "node:assert/strict";
import { test } from "node:test";
import { cloneArtwork, contains, currentLayer, newArtwork, PaintHistory } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { appendLassoPoint, lassoPreview, lassoSelection } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/lasso.js";
import { combineSelection, invertSelection } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/selection-geometry.js";
import { copySelection, cutSelection, pasteSelection } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/selection-model.js";
import { poseFromBox, transformPixels } from "../dist/frontend/workspaces/pixel-art/components/paint-transform/transform-model.js";

const outline = [[1, 1], [6, 1], [6, 3], [3, 3], [3, 6], [1, 6]];
const pixel = (art, x, y) => Array.from(currentLayer(art).pixels.subarray((y * art.width + x) * 4, (y * art.width + x + 1) * 4));
test("lasso closes freehand outlines, keeps concavities, clips edges, and ignores zero-area gestures", () => {
  const selected = lassoSelection(outline, 9, 9);
  assert.equal(contains(selected, 2, 2), true); assert.equal(contains(selected, 2, 5), true);
  assert.equal(contains(selected, 5, 5), false); assert.equal(contains(selected, 0, 0), false);
  assert.deepEqual(lassoSelection([[-2, -2], [3, -2], [3, 3], [-2, 3]], 3, 3), { x: 0, y: 0, width: 3, height: 3 });
  for (const points of [[], [[1, 1]], [[1, 1], [4, 4]], [[1, 1], [2, 2], [3, 3]]]) assert.equal(lassoSelection(points, 8, 8), undefined);
  assert.ok(lassoSelection([[1, 1], [5, 5], [1, 5], [5, 1]], 8, 8)); // Self-crossing lobes have area.
});
test("lasso sampling removes duplicates and straight intermediate points without losing corners or reversals", () => {
  const points = [];
  for (const point of [[1, 1], [1, 1], [2, 1], [3, 1], [3, 2], [3, 3], [3, 2]]) appendLassoPoint(points, point);
  assert.deepEqual(points, [[1, 1], [3, 1], [3, 3], [3, 2]]);
  assert.equal(lassoPreview(points), "M1.5 1.5L3.5 1.5L3.5 3.5L3.5 2.5Z");
});
test("lasso add/subtract retains islands and holes, and double inversion restores every selected pixel", () => {
  const a = lassoSelection(outline, 12, 12), island = lassoSelection([[8, 1], [10, 1], [10, 3], [8, 3]], 12, 12);
  let selected = combineSelection(a, island, "add");
  selected = combineSelection(selected, lassoSelection([[2, 2], [3, 2], [3, 3], [2, 3]], 12, 12), "subtract");
  assert.equal(contains(selected, 9, 2), true); assert.equal(contains(selected, 7, 2), false); assert.equal(contains(selected, 2, 2), false);
  assert.deepEqual(invertSelection(invertSelection(selected, 12, 12), 12, 12), selected);
});
test("lasso cut/copy preserve excluded pixels; paste, transforms and undo keep the exact selection mask", () => {
  let art = newArtwork(16, 16), selected = lassoSelection(outline, 16, 16);
  currentLayer(art).pixels.fill(255); currentLayer(art).opacity = .5;
  const before = cloneArtwork(art), history = new PaintHistory(), copied = copySelection(art, selected);
  const offset = ((5 - selected.y) * selected.width + 5 - selected.x) * 4;
  assert.deepEqual(Array.from(copied.region.pixels.subarray(offset, offset + 4)), [0, 0, 0, 0]);
  cutSelection(art, selected); history.push(before);
  assert.deepEqual(pixel(art, 2, 2), [0, 0, 0, 0]); assert.deepEqual(pixel(art, 5, 5), [255, 255, 255, 255]);
  art = history.undo(art); assert.deepEqual(art, before);
  assert.deepEqual(pasteSelection(art, copied), selected); assert.equal(currentLayer(art).opacity, .5);
  assert.deepEqual(pixel(art, 2, 2), [255, 255, 255, 255]); assert.deepEqual(pixel(art, 5, 5), [0, 0, 0, 0]);
  const next = transformPixels(art, selected, { ...poseFromBox(selected), cx: 10, cy: 10, width: 12, height: 12, angle: 90 });
  assert.ok(next.selection.mask); assert.equal(contains(next.selection, 7, 13), false);
  assert.equal(next.selection.mask.reduce((sum, value) => sum + value, 0), selected.mask.reduce((sum, value) => sum + value, 0) * 4);
  assert.deepEqual(pixel(art, 5, 5), [0, 0, 0, 0]); // Preview left the original intact.
  history.push(cloneArtwork(art)); const restored = history.undo(next.artwork); assert.deepEqual(restored, art);
});
