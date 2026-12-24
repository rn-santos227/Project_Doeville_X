import assert from "node:assert/strict";
import { test } from "node:test";
import { arrowNudge } from "../dist/frontend/workspaces/pixel-art/paint-keyboard.js";
import { currentLayer, newArtwork, newLayer, nudgeSelection, putPixel } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { nudgePose } from "../dist/frontend/workspaces/pixel-art/components/paint-transform/transform-model.js";

test("arrows move one pixel or ten with Shift, preserving modified browser shortcuts", () => {
  const key = { ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
  assert.deepEqual(arrowNudge({ ...key, key: "ArrowLeft" }), { dx: -1, dy: 0 });
  assert.deepEqual(arrowNudge({ ...key, key: "ArrowRight", shiftKey: true }), { dx: 10, dy: 0 });
  assert.deepEqual(arrowNudge({ ...key, key: "ArrowUp" }), { dx: 0, dy: -1 });
  assert.deepEqual(arrowNudge({ ...key, key: "ArrowDown", shiftKey: true }), { dx: 0, dy: 10 });
  for (const modifier of ["ctrlKey", "altKey", "metaKey"]) assert.equal(arrowNudge({ ...key, key: "ArrowLeft", [modifier]: true }), undefined);
  assert.equal(arrowNudge({ ...key, key: "Enter" }), undefined);
});
test("nudging moves active-layer pixels and their selection, clips movement at edges and protects locks", () => {
  const art = newArtwork(16, 16), base = currentLayer(art), box = { x: 2, y: 3, width: 2, height: 2 };
  putPixel(art, base.pixels, 2, 3, [12, 34, 56, 128]);
  const other = newLayer(16, 16, "Other"); other.pixels.fill(42); art.layers.push(other);
  let moved = nudgeSelection(art, box, 1, 0);
  assert.deepEqual(moved, { ...box, x: 3 });
  assert.deepEqual(Array.from(base.pixels.subarray((3 * 16 + 3) * 4, (3 * 16 + 4) * 4)), [12, 34, 56, 128]);
  assert.equal(base.pixels[(3 * 16 + 2) * 4 + 3], 0); assert.ok(other.pixels.every(value => value === 42));
  moved = nudgeSelection(art, moved, 0, 10); assert.equal(moved.y, 13);
  moved = nudgeSelection(art, moved, 100, 100); assert.deepEqual(moved, { x: 14, y: 14, width: 2, height: 2 });
  assert.equal(nudgeSelection(art, moved, 10, 10), moved); // No undo entry is needed when movement is blocked.
  base.locked = true; assert.throws(() => nudgeSelection(art, moved, -1, 0));
});
test("transform nudges use canvas axes without changing scale, rotation or their source pose", () => {
  const pose = { cx: 20.5, cy: 18.5, width: 17, height: 9, angle: 45 };
  const moved = nudgePose(nudgePose(pose, 1, 0), 0, -10);
  assert.deepEqual(moved, { ...pose, cx: 21.5, cy: 8.5 }); assert.equal(pose.cx, 20.5);
});
