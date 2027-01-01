import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, currentLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { FrameEdits, selectFrames } from "../dist/frontend/workspaces/pixel-art/components/paint-frame/multi-frame.js";

test("frame ranges keep the active frame selected", () => {
  const ids = new Set([3]);
  selectFrames(ids, 3, 1, true);
  selectFrames(ids, 3, 2, false);
  selectFrames(ids, 3, 3, false);
  assert.deepEqual([...ids], [1,3]);
});

test("shared edits replay per pose and undo atomically across frames", () => {
  const sheet = newArtwork(3,1);
  const pixels = currentLayer(sheet).pixels;
  pixels.set([1,0,0,255,2,0,0,255,3,0,0,255]);
  const edits = new FrameEdits(sheet, [0,1,2].map(x => ({x,y:0,width:1,height:1})));
  const add = art => currentLayer(art).pixels[0]++;
  function change(id, ids) {
    const after = edits.get(id);
    add(after);
    edits.commit(id, edits.get(id), after, new Set(ids), add);
  }
  const values = () => [pixels[0], pixels[4], pixels[8]];
  change(0,[0,2]);
  assert.deepEqual(values(), [2,2,4]);
  change(2,[2]);
  assert.equal(edits.canStep(0,false), false);
  edits.step(2,false);
  edits.step(0,false);
  assert.deepEqual(values(), [1,2,3]);
  change(1,[1]);
  edits.step(2,true);
  assert.deepEqual(values(), [2,3,4]);
});
