import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, newLayer, encodeArtwork, decodeArtwork, mergeLayerDown } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { compositeLayers, normalizeBase } from "../dist/frontend/workspaces/pixel-art/components/paint-layers/clipping.js";

function stack() {
  const art = newArtwork(2, 1);
  const base = art.layers[0], detail = newLayer(2, 1, "Detail");
  base.pixels.set([100, 0, 0, 128]);
  base.opacity = 0.4;
  detail.clipped = true;
  detail.opacity = 0.5;
  detail.pixels.set([0, 100, 0, 255, 20, 30, 40, 255]);
  art.layers.push(detail);
  art.active = detail.id;
  return art;
}

test("clipped stacks preserve base coverage and original strokes", () => {
  const art = stack(), [base, detail] = art.layers;
  const top = newLayer(2, 1, "Highlight");
  top.clipped = true;
  top.pixels.set([0, 0, 100, 128]);
  art.layers.push(top);
  const [result] = [...compositeLayers(art.layers)];
  assert.equal(result.opacity, 0.4);
  assert.deepEqual([...result.pixels], [25,25,50,128, 0,0,0,0]);
  assert.equal(base.pixels[0], 100);
  assert.equal(detail.pixels[7], 255);
  base.visible = false;
  assert.deepEqual([...compositeLayers(art.layers)], []);
  detail.clipped = false;
  assert.equal([...compositeLayers(art.layers)][0].pixels[7], 255);
});

test("save, reopen and merge a clipped detail without changing appearance", () => {
  const art = decodeArtwork(encodeArtwork(stack()));
  assert.equal(art.layers[1].clipped, true);
  const before = [...compositeLayers(art.layers)];
  mergeLayerDown(art);
  assert.equal(art.layers.length, 1);
  assert.deepEqual([...compositeLayers(art.layers)], before);
});

test("a clipped layer moved to the bottom becomes a base", () => {
  const art = stack();
  art.layers.reverse();
  assert.throws(() => decodeArtwork(encodeArtwork(art)), /clipping mask/);
  normalizeBase(art.layers);
  assert.equal([...compositeLayers(art.layers)].length, 2);
});
