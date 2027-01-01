import assert from "node:assert/strict";
import { test } from "node:test";
import { clearPixels, contains, copyPixels, currentLayer, flipPixels, floodFill, newArtwork, nudgeSelection, putPixel } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { ellipseSelection, combineSelection, invertSelection, selectionPath } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/selection-geometry.js";
import { copySelection, cutSelection, pasteSelection } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/selection-model.js";
import { poseFromBox, transformPixels } from "../dist/frontend/workspaces/pixel-art/components/paint-transform/transform-model.js";

const outer = { x: 1, y: 1, width: 5, height: 5 }, hole = { x: 2, y: 2, width: 2, height: 2 };
const ring = () => combineSelection(outer, hole, "subtract");
const rgba = [10, 20, 30, 128];
const pixel = (art, x, y) => Array.from(currentLayer(art).pixels.subarray((y * art.width + x) * 4, (y * art.width + x + 1) * 4));
test("invert complements every pixel across separate areas and holes, and twice restores the selection", () => {
  const selection = combineSelection(ring(), { x: 7, y: 1, width: 1, height: 2 }, "add");
  const before = { ...selection, mask: selection.mask.slice() }, inverted = invertSelection(selection, 9, 8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) assert.equal(contains(inverted, x, y), !contains(selection, x, y));
  assert.equal(contains(inverted, 2, 2), true); // Former hole.
  assert.equal(contains(inverted, 6, 1), true); // Gap between islands.
  assert.equal(contains(inverted, 7, 1), false); // Former island.
  assert.deepEqual(invertSelection(inverted, 9, 8), selection); assert.deepEqual(selection, before);
});
test("invert handles full, empty and edge selections and constrains subsequent pixel edits", () => {
  const full = { x: 0, y: 0, width: 4, height: 4 };
  assert.deepEqual(invertSelection(undefined, 4, 4), full); assert.equal(invertSelection(full, 4, 4), undefined);
  const edge = { x: 0, y: 0, width: 1, height: 4 };
  assert.deepEqual(invertSelection(edge, 4, 4), { x: 1, y: 0, width: 3, height: 4 });
  const art = newArtwork(8, 8); currentLayer(art).pixels.fill(255);
  clearPixels(art, invertSelection(ring(), 8, 8));
  assert.deepEqual(pixel(art, 1, 1), [255, 255, 255, 255]);
  assert.deepEqual(pixel(art, 2, 2), [0, 0, 0, 0]); assert.deepEqual(pixel(art, 0, 0), [0, 0, 0, 0]);
});
test("add preserves gaps, merges overlaps, and leaves its source immutable", () => {
  const a = { x: 1, y: 1, width: 2, height: 2 }, b = { x: 5, y: 1, width: 2, height: 2 };
  const union = combineSelection(a, b, "add");
  assert.equal(contains(union, 1, 1), true); assert.equal(contains(union, 6, 2), true);
  assert.equal(contains(union, 3, 1), false); assert.equal(a.mask, undefined);
  const joined = combineSelection(union, { x: 3, y: 1, width: 2, height: 2 }, "add");
  assert.deepEqual(joined, { x: 1, y: 1, width: 6, height: 2 });
  assert.deepEqual(combineSelection(joined, a, "replace"), a);
  assert.deepEqual(combineSelection(undefined, a, "add"), a);
});
test("subtract preserves holes, trims bounds, clears empty results, and outlines every boundary", () => {
  const selection = ring(); assert.equal(contains(selection, 2, 2), false); assert.equal(contains(selection, 1, 2), true);
  assert.equal(selection.mask.reduce((sum, value) => sum + value, 0), 21);
  assert.deepEqual(combineSelection(outer, { x: 0, y: 0, width: 3, height: 9 }, "subtract"), { x: 3, y: 1, width: 3, height: 5 });
  assert.equal(combineSelection(selection, outer, "subtract"), undefined);
  assert.equal(combineSelection(undefined, hole, "subtract"), undefined);
  assert.deepEqual(combineSelection(selection, hole, "add"), outer);
  const path = selectionPath(selection); assert.ok(path.includes("M2 2H4")); assert.ok(path.includes("M2 2V4"));
  assert.equal(selectionPath(selection), path);
});
test("masked paint, fill, cut, copy and duplicate preserve excluded pixels and transparency", () => {
  const art = newArtwork(8, 8), selection = ring(), layer = currentLayer(art);
  layer.pixels.fill(255);
  putPixel(art, layer.pixels, 2, 2, rgba, selection); assert.deepEqual(pixel(art, 2, 2), [255, 255, 255, 255]);
  floodFill(art, 1, 1, rgba, selection); assert.deepEqual(pixel(art, 1, 1), rgba); assert.deepEqual(pixel(art, 2, 2), [255, 255, 255, 255]);
  const copied = copyPixels(art, selection); assert.deepEqual(Array.from(copied.pixels.subarray(24, 28)), [0, 0, 0, 0]);
  const cut = cutSelection(art, selection); assert.deepEqual(pixel(art, 1, 1), [0, 0, 0, 0]); assert.deepEqual(pixel(art, 2, 2), [255, 255, 255, 255]);
  const pasted = pasteSelection(art, cut); assert.deepEqual(pasted, selection); assert.deepEqual(pixel(art, 1, 1), rgba); assert.deepEqual(pixel(art, 2, 2), [0, 0, 0, 0]);
  assert.deepEqual(pasteSelection(art, copySelection(art, pasted), "copy"), selection);
  clearPixels(art, selection); assert.deepEqual(pixel(art, 1, 1), [0, 0, 0, 0]);
});
test("nudge and flip move the selection shape without clearing its holes", () => {
  const art = newArtwork(8, 8), selection = ring(), layer = currentLayer(art);
  putPixel(art, layer.pixels, 1, 1, rgba); putPixel(art, layer.pixels, 3, 2, [255, 0, 0, 255]);
  const moved = nudgeSelection(art, selection, 1, 0);
  assert.deepEqual(pixel(art, 2, 1), rgba); assert.deepEqual(pixel(art, 3, 2), [255, 0, 0, 255]);
  assert.equal(contains(moved, 3, 2), false);
  const flipped = flipPixels(art, moved, true); assert.equal(contains(flipped, 5, 2), false); assert.deepEqual(pixel(art, 6, 1), rgba);
});
test("nearest-neighbor transforms retain masked holes, including transparent selected pixels", () => {
  const art = newArtwork(16, 16), selection = ring(), layer = currentLayer(art);
  putPixel(art, layer.pixels, 1, 1, rgba); putPixel(art, layer.pixels, 2, 2, [255, 0, 0, 255]);
  const scaled = transformPixels(art, selection, { ...poseFromBox(selection), cx: 10, cy: 10, width: 10, height: 10 });
  assert.deepEqual(pixel(scaled.artwork, 2, 2), [255, 0, 0, 255]);
  assert.deepEqual(pixel(scaled.artwork, 5, 5), rgba); assert.equal(contains(scaled.selection, 7, 7), false);
  assert.equal(contains(scaled.selection, 14, 14), true); // Selection is independent of pixel alpha.
  const rotated = transformPixels(art, selection, { ...poseFromBox(selection), cx: 10.5, cy: 10.5, angle: 90 });
  assert.equal(rotated.selection.mask.reduce((sum, value) => sum + value, 0), 21);
  assert.deepEqual(pixel(art, 1, 1), rgba);
});

test("intersect trims elliptical masks and excludes disjoint pixels", () => {
  const box = { x: 0, y: 0, width: 5, height: 5 };
  const oval = ellipseSelection(box);
  const half = combineSelection(oval, { ...box, width: 2 }, "intersect");
  assert.equal(half.width, 2);
  assert.equal(contains(half, 0, 0), false);
  assert.equal(contains(half, 1, 0), true);
  assert.equal(combineSelection(half, { ...box, x: 3 }, "intersect"), undefined);
  assert.equal(combineSelection(undefined, oval, "intersect"), undefined);
});

test("rotated rectangular selection excludes empty bounding corners", () => {
  const box = { x: 3, y: 3, width: 6, height: 6 };
  const { selection } = transformPixels(newArtwork(12,12), box, { ...poseFromBox(box), angle: 45 });
  assert.equal(contains(selection, selection.x, selection.y), false);
  assert.equal(contains(selection, 6, 6), true);
});
