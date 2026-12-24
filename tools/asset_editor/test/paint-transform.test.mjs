import assert from "node:assert/strict";
import { test } from "node:test";
import { currentLayer, newArtwork, newLayer, putPixel } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { poseFromBox, proportionalSize, resizePose, transformPixels } from "../dist/frontend/workspaces/pixel-art/components/paint-transform/transform-model.js";

const red = [255, 0, 0, 255], blue = [0, 0, 255, 255], green = [0, 255, 0, 128], yellow = [255, 255, 0, 255];
const pixel = (art, x, y) => Array.from(currentLayer(art).pixels.subarray((y * art.width + x) * 4, (y * art.width + x + 1) * 4));
function fixture() {
  const art = newArtwork(8, 8), layer = currentLayer(art), box = { x: 1, y: 1, width: 2, height: 2 };
  for (const [x, y, color] of [[1, 1, red], [2, 1, blue], [1, 2, green], [2, 2, yellow]]) putPixel(art, layer.pixels, x, y, color);
  return { art, box };
}
test("nearest-neighbor enlargement preserves exact colors and alpha in solid pixel blocks", () => {
  const { art, box } = fixture(), before = currentLayer(art).pixels.slice();
  const next = transformPixels(art, box, { cx: 3, cy: 3, width: 4, height: 4, angle: 0 });
  for (let y = 1; y < 5; y++) for (let x = 1; x < 5; x++) {
    const colors = [red, blue, green, yellow]; assert.deepEqual(pixel(next.artwork, x, y), colors[Math.floor((y - 1) / 2) * 2 + Math.floor((x - 1) / 2)]);
  }
  assert.deepEqual(next.selection, { x: 1, y: 1, width: 4, height: 4 }); assert.deepEqual(currentLayer(art).pixels, before);
});
test("90-degree rotation maps source pixels exactly; arbitrary angles do not antialias", () => {
  const { art, box } = fixture();
  const rotated = transformPixels(art, box, { ...poseFromBox(box), angle: 90 }).artwork;
  assert.deepEqual(pixel(rotated, 2, 1), red); assert.deepEqual(pixel(rotated, 2, 2), blue);
  assert.deepEqual(pixel(rotated, 1, 1), green); assert.deepEqual(pixel(rotated, 1, 2), yellow);
  const arbitrary = transformPixels(art, box, { cx: 4, cy: 4, width: 5, height: 5, angle: 37 }).artwork;
  const colors = [red, blue, green, yellow].map(color => JSON.stringify(color));
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const value = pixel(arbitrary, x, y); if (value[3]) assert.ok(colors.includes(JSON.stringify(value))); }
});
test("shrinking samples source pixel centers and clipping never changes other layers", () => {
  const art = newArtwork(8, 8), box = { x: 1, y: 1, width: 4, height: 1 };
  for (const [index, color] of [red, blue, green, yellow].entries()) putPixel(art, currentLayer(art).pixels, index + 1, 1, color);
  const other = newLayer(8, 8, "Other"); other.pixels.fill(42); art.layers.push(other);
  const resized = transformPixels(art, box, { cx: 1, cy: 3.5, width: 2, height: 1, angle: 0 }).artwork;
  assert.deepEqual(pixel(resized, 0, 3), blue); assert.deepEqual(pixel(resized, 1, 3), yellow);
  assert.deepEqual(pixel(resized, 1, 1), [0, 0, 0, 0]); assert.deepEqual(resized.layers[1].pixels, other.pixels);
  resized.layers[1].pixels.fill(0); assert.ok(other.pixels.every(value => value === 42));
  const clipped = transformPixels(art, box, { cx: 8, cy: 4, width: 4, height: 2, angle: 0 });
  assert.deepEqual(clipped.selection, { x: 6, y: 3, width: 2, height: 2 });
});
test("resizing keeps the opposite anchor fixed and Shift keeps proportions", () => {
  const pose = { cx: 10, cy: 10, width: 4, height: 2, angle: 0 };
  assert.deepEqual(resizePose(pose, "se", 16, 15, false), { cx: 12, cy: 12, width: 8, height: 6, angle: 0 });
  const ratio = resizePose(pose, "se", 16, 13, true); assert.equal(ratio.width / ratio.height, 2); assert.equal(ratio.cx - ratio.width / 2, 8); assert.equal(ratio.cy - ratio.height / 2, 9);
  const turned = resizePose({ ...pose, angle: 90 }, "se", 7, 14, false); assert.equal(turned.width, 6); assert.equal(turned.height, 4);
});
test("identity is lossless and invalid or locked transformations cannot modify the source", () => {
  const { art, box } = fixture(); putPixel(art, currentLayer(art).pixels, 1, 1, [12, 34, 56, 0]);
  assert.deepEqual(transformPixels(art, box, poseFromBox(box)).artwork, art);
  assert.throws(() => transformPixels(art, box, { ...poseFromBox(box), width: 0 }));
  assert.throws(() => transformPixels(art, box, { ...poseFromBox(box), angle: NaN }));
  currentLayer(art).locked = true; assert.throws(() => transformPixels(art, box, poseFromBox(box)));
});

test("aspect lock links either numeric dimension without accumulating rounding drift", () => {
  const ratio = { width: 21, height: 13 };
  assert.deepEqual(proportionalSize(ratio, "width", 10), { width: 10, height: 6 });
  assert.deepEqual(proportionalSize(ratio, "height", 26), { width: 42, height: 26 });
  assert.deepEqual(proportionalSize(ratio, "width", 21), ratio);
  assert.deepEqual(proportionalSize({ width: 16, height: 64 }, "width", 2048), { width: 512, height: 2048 });
});

test("locked side handles scale both dimensions around the opposite edge", () => {
  const pose = { cx: 10, cy: 10, width: 8, height: 4, angle: 0 };
  const horizontal = resizePose(pose, "e", 22, 10, true);
  assert.deepEqual(horizontal, { cx: 14, cy: 10, width: 16, height: 8, angle: 0 });
  const vertical = resizePose(pose, "s", 10, 16, true);
  assert.deepEqual(vertical, { cx: 10, cy: 12, width: 16, height: 8, angle: 0 });
});
