import assert from "node:assert/strict";
import { test } from "node:test";
import { boxBetween, checkSize, cloneArtwork, cropArtwork, currentLayer, decodeArtwork, encodeArtwork, flipPixels, floodFill, line, movePixels, newArtwork, newLayer, PaintHistory, putPixel, resizeArtwork, shape } from "../dist/frontend/workspaces/pixel-art/paint-model.js";

const red = [255, 0, 0, 255], blue = [0, 0, 255, 255];
const pixel = (art, x, y, layer = currentLayer(art)) => Array.from(layer.pixels.subarray((y * art.width + x) * 4, (y * art.width + x + 1) * 4));

test("continuous strokes clip to selection and fill stays on the active layer", () => {
  const art = newArtwork(8, 8);
  const base = currentLayer(art);
  line(0, 0, 7, 7, (x, y) => putPixel(art, base.pixels, x, y, red));
  for (let i = 0; i < 8; i++) assert.deepEqual(pixel(art, i, i), red);
  const top = newLayer(8, 8, "Top"); art.layers.push(top); art.active = top.id;
  for (let y = 0; y < 8; y++) putPixel(art, top.pixels, 4, y, red);
  floodFill(art, 0, 0, blue);
  assert.deepEqual(pixel(art, 3, 7), blue);
  assert.deepEqual(pixel(art, 4, 7), red);
  assert.deepEqual(pixel(art, 5, 7), [0, 0, 0, 0]);
  floodFill(art, 0, 0, blue); // Same-color fill must terminate.
  assert.deepEqual(pixel(art, 0, 0, base), red);
  const clip = { x: 6, y: 6, width: 2, height: 2 };
  floodFill(art, 7, 7, red, clip);
  assert.deepEqual(pixel(art, 6, 6), red);
  assert.deepEqual(pixel(art, 6, 5), [0, 0, 0, 0]);
  putPixel(art, top.pixels, 5, 6, red, clip);
  assert.deepEqual(pixel(art, 5, 6), [0, 0, 0, 0]);
});

test("shapes include reverse-drag bounds and single-pixel ellipses", () => {
  const art = newArtwork(8, 8), pixels = currentLayer(art).pixels;
  shape("rectangle", boxBetween(5, 5, 1, 1), false, (x, y) => putPixel(art, pixels, x, y, red));
  assert.deepEqual(pixel(art, 1, 1), red); assert.deepEqual(pixel(art, 5, 5), red);
  assert.deepEqual(pixel(art, 3, 3), [0, 0, 0, 0]);
  shape("ellipse", { x: 3, y: 3, width: 1, height: 1 }, false, (x, y) => putPixel(art, pixels, x, y, blue));
  assert.deepEqual(pixel(art, 3, 3), blue);
  shape("ellipse", { x: 0, y: 0, width: 8, height: 8 }, true, (x, y) => putPixel(art, pixels, x, y, blue));
  assert.deepEqual(pixel(art, 4, 4), blue);
  assert.deepEqual(pixel(art, 0, 0), [0, 0, 0, 0]);
});

test("move handles overlapping pixels, flips selections, crops every layer, and resizes without scaling", () => {
  const art = newArtwork(4, 3), original = currentLayer(art);
  putPixel(art, original.pixels, 0, 0, red); putPixel(art, original.pixels, 1, 0, blue);
  movePixels(art, original.pixels.slice(), { x: 0, y: 0, width: 2, height: 1 }, 1, 1);
  assert.deepEqual(pixel(art, 0, 0), [0, 0, 0, 0]);
  assert.deepEqual(pixel(art, 1, 1), red); assert.deepEqual(pixel(art, 2, 1), blue);
  flipPixels(art, { x: 1, y: 1, width: 2, height: 1 }, true);
  assert.deepEqual(pixel(art, 1, 1), blue); assert.deepEqual(pixel(art, 2, 1), red);
  art.layers.push(newLayer(4, 3, "Empty"));
  const crop = cropArtwork(art, { x: 1, y: 1, width: 2, height: 1 });
  assert.deepEqual([crop.width, crop.height, crop.layers.length], [2, 1, 2]);
  assert.deepEqual(pixel(crop, 0, 0), blue); assert.deepEqual(pixel(crop, 1, 0), red);
  const resized = resizeArtwork(crop, 6, 5);
  assert.deepEqual(pixel(resized, 0, 0), blue); assert.deepEqual(pixel(resized, 5, 4), [0, 0, 0, 0]);
  assert.deepEqual(pixel(art, 1, 1), blue); // Operations do not mutate the source document.
});

test("layered file round-trip preserves transparency and rejects corrupt or oversized documents", () => {
  const art = newArtwork(3, 2, "Robot");
  putPixel(art, currentLayer(art).pixels, 2, 1, [12, 34, 56, 128]);
  art.layers.push(newLayer(3, 2, "Outline")); art.layers[1].visible = false; art.layers[1].opacity = .4;
  const encoded = encodeArtwork(art);
  assert.deepEqual(decodeArtwork(encoded), art);
  const corrupt = JSON.parse(encoded); corrupt.layers[0].pixels = "AAAA";
  assert.throws(() => decodeArtwork(JSON.stringify(corrupt)));
  corrupt.layers = []; assert.throws(() => decodeArtwork(JSON.stringify(corrupt)));
  const duplicate = JSON.parse(encoded); duplicate.layers[1].id = duplicate.layers[0].id;
  assert.throws(() => decodeArtwork(JSON.stringify(duplicate)));
  assert.throws(() => checkSize(0, 1)); assert.throws(() => checkSize(2049, 1));
  assert.throws(() => checkSize(1024, 1024, 3)); assert.throws(() => checkSize(1, 1, 17));
});

test("undo restores dimensions and layers; editing after undo clears redo", () => {
  const history = new PaintHistory(), initial = newArtwork(4, 4);
  let art = cloneArtwork(initial);
  history.push(cloneArtwork(art));
  putPixel(art, currentLayer(art).pixels, 1, 1, red);
  history.push(cloneArtwork(art)); art = resizeArtwork(art, 2, 2);
  art = history.undo(art); assert.equal(art.width, 4); assert.deepEqual(pixel(art, 1, 1), red);
  art = history.undo(art); assert.deepEqual(art, initial);
  art = history.redo(art); assert.deepEqual(pixel(art, 1, 1), red);
  history.push(cloneArtwork(art)); putPixel(art, currentLayer(art).pixels, 0, 0, blue);
  assert.equal(history.canRedo, false);
});
