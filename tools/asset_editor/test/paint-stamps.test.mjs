import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, currentLayer, line } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { captureStamp, stampBrush, encodeStamps, decodeStamps } from "../dist/frontend/workspaces/pixel-art/components/paint-stamps/stamp-model.js";

const mirrors = { horizontal: false, vertical: false };
const box = { x: 0, y: 0, width: 3, height: 1 };

test("brush library round trip preserves a masked selection independently of the layer", () => {
  const art = newArtwork(3, 1), pixels = currentLayer(art).pixels;
  pixels.set([1,2,3,255, 4,5,6,255, 7,8,9,128]);
  const stamp = captureStamp(art, { ...box, mask: new Uint8Array([1,0,1]) }, "Detail");
  pixels.fill(99);
  const [loaded] = decodeStamps(encodeStamps([stamp]));
  stampBrush(art, mirrors, undefined, loaded, 1)(1, 0);
  assert.deepEqual([...pixels], [1,2,3,255, 99,99,99,99, 7,8,9,128]);
});

test("spacing continues across repeated stroke endpoints and tint scales opacity", () => {
  const art = newArtwork(7, 1), pixels = currentLayer(art).pixels;
  const stamp = { width: 1, height: 1, pixels: new Uint8ClampedArray([5,6,7,128]) };
  const plot = stampBrush(art, mirrors, undefined, stamp, 3, [1,2,3,128]);
  line(0,0,2,0,plot);
  line(2,0,6,0,plot);
  plot(6,0);
  assert.deepEqual([...pixels.filter((_, i) => i % 4 === 3)], [64,0,0,64,0,0,64]);
  assert.deepEqual([...pixels.slice(0,4)], [1,2,3,64]);
});

test("stamps respect symmetry, wrapping, selection and alpha lock", () => {
  const art = newArtwork(5, 1), layer = currentLayer(art);
  layer.alphaLocked = true;
  layer.pixels.fill(99);
  layer.pixels[3] = 0;
  const stamp = { width: 1, height: 1, pixels: new Uint8ClampedArray([1,2,3,255]) };
  const plot = stampBrush(art, { ...mirrors, wrap: true, horizontal: true }, { ...box, width: 4 }, stamp, 1);
  plot(-1,0);
  plot(1,0);
  assert.deepEqual([...layer.pixels.filter((_, i) => i % 4 === 0)], [99,1,99,1,99]);
  assert.equal(layer.pixels[7], 99);
});

test("empty and oversized selections are rejected", () => {
  const art = newArtwork(129, 1);
  assert.throws(() => captureStamp(art, box, "Empty"), /painted/);
  assert.throws(() => captureStamp(art, { ...box, width: 129 }, "Huge"), /128/);
});

test("brush presets remember independent settings and load legacy stamps", () => {
  const brush = { name: "Eye", width: 2, height: 1, pixels: new Uint8ClampedArray(8) };
  const items = decodeStamps(encodeStamps([brush, { ...brush, name: "Glow", spacing: 7, tint: true }]));
  assert.deepEqual(items.map(b => [b.spacing, b.tint]), [[2, false], [7, true]]);
});
