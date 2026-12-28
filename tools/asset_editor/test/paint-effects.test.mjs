import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, currentLayer, newLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { replaceColor, outline } from "../dist/frontend/workspaces/pixel-art/components/paint-effects/effects-model.js";

const hex = "#0a141e", red = "#ff0000";
const dot = (art, x, y, alpha = 255) => currentLayer(art).pixels.set([10,20,30,alpha], (y * art.width + x) * 4);
const pixel = (art, x, y) => [...currentLayer(art).pixels.slice((y * art.width + x) * 4, (y * art.width + x + 1) * 4)];

test("replace matches RGB within tolerance while preserving alpha and selection holes", () => {
  const art = newArtwork(4, 1);
  currentLayer(art).pixels.set([11,19,30,123, 10,20,30,255, 10,20,30,0, 10,22,30,255]);
  const clip = { x: 0, y: 0, width: 4, height: 1, mask: new Uint8Array([1,0,1,1]) };
  assert.equal(replaceColor(art, hex, red, 0, false, clip), 0);
  assert.equal(replaceColor(art, hex, red, 1, false, clip), 1);
  assert.deepEqual([...currentLayer(art).pixels], [255,0,0,123, 10,20,30,255, 10,20,30,0, 10,22,30,255]);
  assert.throws(() => replaceColor(art, hex, red, 256, true));
});

test("replace skips locked and hidden layers", () => {
  const art = newArtwork(1, 1);
  for (const name of ["other", "locked", "hidden"]) art.layers.push(newLayer(1,1,name));
  art.layers.forEach(layer => layer.pixels.set([10,20,30,255]));
  art.layers[2].locked = true;
  art.layers[3].visible = false;
  assert.equal(replaceColor(art, hex, red, 0, true), 2);
  assert.deepEqual(art.layers.map(layer => layer.pixels[0]), [255,255,10,10]);
  currentLayer(art).locked = true;
  assert.throws(() => outline(art, red, 1, false), /unlocked/);
});

test("outer outline uses a fixed silhouette and clips at canvas edges", () => {
  const art = newArtwork(7, 7);
  dot(art, 3, 3, 88);
  assert.equal(outline(art, red, 2, false), 24);
  assert.deepEqual(pixel(art, 3, 3), [10,20,30,88]);
  assert.deepEqual(pixel(art, 1, 1), [255,0,0,255]);
  assert.deepEqual(pixel(art, 0, 0), [0,0,0,0]);
  const corner = newArtwork(3,3);
  dot(corner, 0, 0);
  assert.equal(outline(corner, red, 1, false), 3);
});

test("inner outline preserves center, semitransparent edges and selection mask", () => {
  const art = newArtwork(3,3);
  for (let i = 0; i < 9; i++) dot(art, i % 3, Math.floor(i / 3), 120);
  assert.equal(outline(art, red, 1, true, {x:0,y:0,width:3,height:1,mask:new Uint8Array([1,0,1])}), 2);
  assert.deepEqual(pixel(art, 0, 0), [255,0,0,120]);
  assert.equal(outline(art, red, 1, true), 6);
  assert.deepEqual(pixel(art, 1, 1), [10,20,30,120]);
  assert.throws(() => outline(art, red, 0, true));
});

test("a visible composite can be traced onto an empty layer", () => {
  const art = newArtwork(5,5);
  const composite = new Uint8ClampedArray(100);
  composite[12 * 4 + 3] = 255;
  assert.equal(outline(art, red, 1, false, undefined, composite), 8);
  assert.deepEqual(pixel(art, 2, 2), [0,0,0,0]);
  assert.equal(composite[3], 0);
});
