import test from "node:test";
import assert from "node:assert/strict";
import { referenceScale, referencePlacement } from "../dist/frontend/workspaces/pixel-art/components/paint-reference/reference-model.js";

test("fit preserves aspect ratio and centers landscape and portrait references", () => {
  assert.deepEqual(referencePlacement(64, 64, 120, 24, true), { scale: 53.33, x: 0, y: 26 });
  assert.deepEqual(referencePlacement(64, 64, 24, 120, true), { scale: 53.33, x: 26, y: 0 });
});

test("reset restores the origin and scale stays within input limits", () => {
  assert.deepEqual(referencePlacement(64, 64, 120, 24, false), { scale: 100, x: 0, y: 0 });
  assert.equal(referenceScale(NaN), 100);
  assert.equal(referenceScale(-1), 0.01);
  assert.equal(referenceScale(9999), 3200);
});
