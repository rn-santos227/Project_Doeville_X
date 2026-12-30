import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, newLayer, currentLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { adjustColors } from "../dist/frontend/workspaces/pixel-art/components/paint-effects/adjustments.js";

const neutral = { hue: 0, saturation: 0, brightness: 0, contrast: 0 };
function adjust(rgb, changes) {
  const art = newArtwork(1, 1), layer = currentLayer(art);
  layer.pixels.set([...rgb, 87]);
  adjustColors(art, { ...neutral, ...changes }, false);
  assert.equal(layer.pixels[3], 87);
  return [...layer.pixels.slice(0, 3)];
}

test("hue wraps in both directions and saturation preserves lightness", () => {
  assert.deepEqual(adjust([255,0,0], { hue: 120 }), [0,255,0]);
  assert.deepEqual(adjust([255,0,0], { hue: -120 }), [0,0,255]);
  assert.deepEqual(adjust([200,100,50], { saturation: -100 }), [125,125,125]);
  assert.deepEqual(adjust([180,60,60], { saturation: 100 }), [240,0,0]);
  assert.deepEqual(adjust([55,55,55], { saturation: 100, hue: 90 }), [55,55,55]);
});

test("brightness and contrast endpoints clamp correctly", () => {
  const rgb = [30,120,230];
  assert.deepEqual(adjust(rgb, neutral), rgb);
  assert.deepEqual(adjust(rgb, { brightness: 100 }), [255,255,255]);
  assert.deepEqual(adjust(rgb, { brightness: -100 }), [0,0,0]);
  assert.deepEqual(adjust(rgb, { contrast: -100 }), [128,128,128]);
  assert.deepEqual(adjust(rgb, { contrast: 100 }), [0,113,255]);
});

test("selection masks, transparent pixels, hidden layers and group locks are respected", () => {
  const art = newArtwork(3, 1);
  art.layers.push(newLayer(3,1,"Hidden"), newLayer(3,1,"Locked"), newLayer(3,1,"Visible"));
  art.layers[1].visible = false;
  art.layers[2].group = { id: "g", name: "Group", locked: true, hidden: false };
  for (const layer of art.layers) layer.pixels.set([1,2,3,255, 4,5,6,127, 7,8,9,0]);
  const clip = { x: 0, y: 0, width: 3, height: 1, mask: new Uint8Array([0,1,1]) };
  assert.equal(adjustColors(art, { ...neutral, brightness: 100 }, true, clip), 2);
  assert.deepEqual(art.layers.map(l => l.pixels[4]), [255,4,4,255]);
  assert.deepEqual([...currentLayer(art).pixels], [1,2,3,255, 255,255,255,127, 7,8,9,0]);
});
