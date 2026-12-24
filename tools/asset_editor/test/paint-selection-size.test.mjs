import assert from "node:assert/strict";
import { test } from "node:test";
import { cloneArtwork, contains, currentLayer, newArtwork, PaintHistory } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { borderSelection, sizeSelection } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/selection-size.js";
import { combineSelection, selectionFromMask } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/selection-geometry.js";
import { copySelection, cutSelection } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/selection-model.js";

test("border width selects an inner rim, handles canvas edges and retains thin areas", () => {
  const box = { x: 2, y: 2, width: 5, height: 5 }, border = borderSelection(box, 10, 10, 1);
  assert.equal(border.mask.reduce((sum, value) => sum + value, 0), 16);
  assert.equal(contains(border, 2, 2), true); assert.equal(contains(border, 3, 3), false);
  const thick = borderSelection(box, 10, 10, 2);
  assert.equal(thick.mask.reduce((sum, value) => sum + value, 0), 24); assert.equal(contains(thick, 4, 4), false);
  assert.deepEqual(borderSelection(box, 10, 10, 3), box);
  const full = { x: 0, y: 0, width: 10, height: 10 }, edge = borderSelection(full, 10, 10, 1);
  assert.equal(edge.mask.reduce((sum, value) => sum + value, 0), 36);
  assert.equal(borderSelection(box, 10, 10, 0), undefined); assert.equal(borderSelection(undefined, 10, 10, 1), undefined);
  assert.throws(() => borderSelection(box, 10, 10, -1));
});
test("border follows separate islands and hole boundaries without selecting holes or connecting gaps", () => {
  const ring = combineSelection({ x: 2, y: 2, width: 11, height: 11 }, { x: 6, y: 6, width: 3, height: 3 }, "subtract");
  const original = combineSelection(ring, { x: 16, y: 2, width: 3, height: 3 }, "add"), source = original.mask.slice();
  const border = borderSelection(original, 22, 17, 1);
  assert.equal(contains(border, 2, 2), true); assert.equal(contains(border, 5, 7), true);
  assert.equal(contains(border, 7, 7), false); assert.equal(contains(border, 4, 4), false);
  assert.equal(contains(border, 16, 2), true); assert.equal(contains(border, 17, 3), false); assert.equal(contains(border, 14, 2), false);
  assert.deepEqual(original.mask, source);
});
test("border masks copy and cut only rim pixels, and the edit remains undoable", () => {
  let art = newArtwork(9, 9); currentLayer(art).pixels.fill(255);
  const before = cloneArtwork(art), history = new PaintHistory(), border = borderSelection({ x: 1, y: 1, width: 7, height: 7 }, 9, 9, 2);
  const copied = copySelection(art, border);
  assert.equal(copied.region.pixels[(3 * 7 + 3) * 4 + 3], 0); assert.equal(copied.region.pixels[3], 255);
  cutSelection(art, border); history.push(before);
  assert.equal(currentLayer(art).pixels[(1 * 9 + 1) * 4 + 3], 0);
  assert.equal(currentLayer(art).pixels[(4 * 9 + 4) * 4 + 3], 255);
  art = history.undo(art); assert.deepEqual(art, before);
});

test("grow and shrink use pixel amounts, clip at edges, and handle empty or zero selections", () => {
  const box = { x: 3, y: 3, width: 3, height: 3 };
  assert.deepEqual(sizeSelection(box, 10, 10, 2, "grow"), { x: 1, y: 1, width: 7, height: 7 });
  assert.deepEqual(sizeSelection(box, 10, 10, 1, "shrink"), { x: 4, y: 4, width: 1, height: 1 });
  assert.equal(sizeSelection(box, 10, 10, 2, "shrink"), undefined);
  assert.equal(sizeSelection(box, 10, 10, 0, "grow"), box);
  assert.equal(sizeSelection(undefined, 10, 10, 1, "grow"), undefined);
  const full = { x: 0, y: 0, width: 10, height: 10 };
  assert.deepEqual(sizeSelection(box, 10, 10, 2048, "grow"), full);
  assert.deepEqual(sizeSelection(full, 10, 10, 1, "shrink"), { x: 1, y: 1, width: 8, height: 8 });
  assert.equal(sizeSelection(full, 10, 10, 2048, "shrink"), undefined);
  for (const amount of [-1, 1.5, NaN, Infinity, 2049]) assert.throws(() => sizeSelection(box, 10, 10, amount, "grow"));
});
test("separate islands grow independently, merge when they meet, and tiny islands shrink away", () => {
  const islands = combineSelection({ x: 2, y: 2, width: 1, height: 1 }, { x: 6, y: 2, width: 1, height: 1 }, "add");
  const grown = sizeSelection(islands, 10, 7, 1, "grow");
  assert.equal(contains(grown, 1, 1), true); assert.equal(contains(grown, 7, 3), true); assert.equal(contains(grown, 4, 2), false);
  assert.deepEqual(sizeSelection(islands, 10, 7, 2, "grow"), { x: 0, y: 0, width: 9, height: 5 });
  assert.equal(sizeSelection(islands, 10, 7, 1, "shrink"), undefined);
});
test("growing reduces holes and shrinking enlarges them while preserving masks for cut/copy", () => {
  const ring = combineSelection({ x: 2, y: 2, width: 11, height: 11 }, { x: 6, y: 6, width: 3, height: 3 }, "subtract");
  const before = ring.mask.slice(), grown = sizeSelection(ring, 15, 15, 1, "grow"), shrunk = sizeSelection(ring, 15, 15, 1, "shrink");
  assert.equal(contains(grown, 6, 7), true); assert.equal(contains(grown, 7, 7), false);
  assert.equal(contains(sizeSelection(ring, 15, 15, 2, "grow"), 7, 7), true);
  assert.equal(contains(shrunk, 3, 3), true); assert.equal(contains(shrunk, 5, 7), false); assert.equal(contains(shrunk, 2, 2), false);
  assert.deepEqual(ring.mask, before);
  const art = newArtwork(15, 15); currentLayer(art).pixels.fill(255);
  const copied = copySelection(art, shrunk); assert.ok(copied.region.mask);
  cutSelection(art, shrunk);
  assert.equal(currentLayer(art).pixels[(3 * 15 + 3) * 4 + 3], 0);
  assert.equal(currentLayer(art).pixels[(7 * 15 + 5) * 4 + 3], 255);
});
test("sliding-window morphology matches a direct neighborhood reference on irregular masks", () => {
  let seed = 29;
  for (let sample = 0; sample < 12; sample++) {
    const width = 8, height = 7, mask = Uint8Array.from({ length: width * height }, () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Number(seed % 5 !== 0); });
    const original = selectionFromMask({ x: 0, y: 0, width, height }, mask);
    for (const amount of [1, 2, 4]) for (const operation of ["grow", "shrink"]) {
      const result = sizeSelection(original, width, height, amount, operation);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        let expected = operation === "shrink";
        for (let dy = -amount; dy <= amount; dy++) for (let dx = -amount; dx <= amount; dx++) {
          const selected = contains(original, x + dx, y + dy);
          expected = operation === "grow" ? expected || selected : expected && selected;
        }
        assert.equal(result ? contains(result, x, y) : false, expected, `${operation} ${amount}px at ${x},${y}`);
      }
    }
  }
});
