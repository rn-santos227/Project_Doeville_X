import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, newLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { dimensions, remap } from "../dist/frontend/workspaces/animation/components/animation-sheet/layout.js";
import { repack } from "../dist/frontend/workspaces/animation/components/animation-sheet/repack.js";

const layout = { width: 4, height: 4, w: 2, h: 2, order: [3, null, -4, 0, 2, 1] };

test("repack moves all layers and independently copies and clears cells", () => {
  const art = newArtwork(4, 4);
  art.layers.push(newLayer(4, 4, "Hidden"));
  art.layers[1].visible = false;
  art.layers[1].locked = true;
  art.layers.forEach((l, i) => l.pixels.set(Array.from({ length: 64 }, (_, n) => n + i)));
  const result = repack(art, layout);
  assert.equal(result.height, 6);
  result.layers.forEach((layer, i) => {
    assert.equal(layer.pixels[0], 40 + i);
    assert.equal(layer.pixels[8], 0);
    assert.equal(layer.pixels[52], 60 + i);
    layer.pixels[0] = 0;
    assert.equal(layer.pixels[32], 40 + i);
    assert.equal(art.layers[i].pixels[40], 40 + i);
  });
  assert.equal(result.layers[1].locked, true);
});

test("map subrectangles and tween keys to originals, never copies", () => {
  const pose = { x: 3, y: 2, w: 1, h: 2, duration: 90 };
  const doc = { name: "walk", asset: "bot", width: 4, height: 4, w: 2, h: 2,
    frames: [pose], layers: [{ keys: [null, false, { ...pose, tween: true }] }] };
  const next = remap(doc, layout);
  assert.deepEqual(next.frames[0], { ...pose, x: 1, y: 0 });
  assert.deepEqual(next.layers[0].keys, [null, false, { ...next.frames[0], tween: true }]);
  assert.throws(() => remap(doc, { ...layout, order: [-4] }), /used by walk/);
  assert.throws(() => dimensions({ ...layout, width: 3 }), /complete grid/);
  assert.throws(() => dimensions({ ...layout, order: [4] }), /complete grid/);
});
