import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, newLayer, mergeLayerDown, encodeArtwork, decodeArtwork } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { operation, mergePixels } from "../dist/frontend/workspaces/pixel-art/components/paint-layers/blend-model.js";
import { compositeLayers } from "../dist/frontend/workspaces/pixel-art/components/paint-layers/clipping.js";

function pair(mode) {
  const art = newArtwork(1, 1), base = art.layers[0], detail = newLayer(1, 1, "Detail");
  base.pixels.set([51,204,0,255]);
  detail.pixels.set([100,100,255,255]);
  detail.blend = mode;
  art.layers.push(detail);
  art.active = detail.id;
  return art;
}

test("blend modes persist and bake into an isolated pair", () => {
  for (const [mode, rgb] of Object.entries({
    normal: [100,100,255], multiply: [20,80,0], screen: [131,224,255],
    overlay: [40,193,0], additive: [151,255,255]
  })) {
    const art = decodeArtwork(encodeArtwork(pair(mode)));
    assert.equal(art.layers[1].blend ?? "normal", mode);
    assert.equal(operation(art.layers[1].blend), mode === "normal" ? "source-over" : mode === "additive" ? "lighter" : mode);
    mergeLayerDown(art);
    assert.equal(art.layers[0].blend, undefined);
    assert.deepEqual([...art.layers[0].pixels], [...rgb,255]);
  }
  assert.throws(() => decodeArtwork(encodeArtwork(pair("unsupported"))), /blend mode/);
});

test("clipped blends respect opacity and retain base coverage", () => {
  const art = pair("multiply"), [base, detail] = art.layers;
  detail.clipped = true;
  detail.opacity = 0.5;
  base.pixels[3] = 75;
  const [result] = [...compositeLayers(art.layers)];
  assert.deepEqual([...result.pixels], [36,142,0,75]);
  assert.equal(base.pixels[0], 51);
  mergeLayerDown(art);
  assert.deepEqual(base.pixels, result.pixels);
});

test("transparent backdrops preserve source color and dependent merges are blocked", () => {
  const art = pair("screen"), [base, detail] = art.layers;
  base.opacity = 0;
  detail.opacity = 0.5;
  assert.deepEqual([...mergePixels(detail, base)], [100,100,255,128]);
  art.layers.unshift(newLayer(1, 1, "Background"));
  assert.throws(() => mergeLayerDown(art), /lower layers/);
  assert.equal(art.layers.length, 3);
});
