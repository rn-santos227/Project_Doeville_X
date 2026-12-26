import assert from "node:assert/strict";
import { test } from "node:test";
import { sliceSheet } from "../dist/frontend/workspaces/animation/clip.js";
import { decodeAnimation } from "../dist/frontend/workspaces/animation/document.js";
import { baseLayer, composite, insertFrame, removeFrame, moveFrame } from "../dist/frontend/workspaces/animation/components/animation-timeline/model.js";
import { planExport } from "../dist/frontend/workspaces/animation/components/animation-timeline/export.js";

test("holds follow keys, blank keys interrupt holds, deletion preserves subsequent poses", () => {
  const frames = sliceSheet(32, 16, 16, 16, 100);
  const layers = [baseLayer(frames)];
  insertFrame(frames, layers, 0, false);
  assert.equal(composite(layers, 1)[0].x, 0);
  removeFrame(frames, layers, 0);
  assert.equal(composite(layers, 0)[0].x, 0);
  layers[0].keys[0] = false;
  insertFrame(frames, layers, 0, false);
  assert.deepEqual(composite(layers, 1), []);
  moveFrame(frames, layers, 2, 1);
  assert.deepEqual(composite(layers, 2), []);
});

test("layer order, visibility and timing drive PNG and Lua exports", () => {
  const frames = sliceSheet(32, 16, 16, 16, 80);
  const layers = [baseLayer(frames), baseLayer(frames.slice().reverse())];
  layers[1].keys[1] = null;
  frames[1].duration = 140;
  const plan = planExport(frames, layers, "robot", "jump");
  assert.equal(plan.asset, "jump.sheet");
  assert.deepEqual(plan.sheet.poses[0].map(f => f.x), [0,16]);
  assert.equal(plan.frames[1].duration, 140);
  layers[0].visible = false;
  const simple = planExport(frames, layers, "robot", "jump");
  assert.equal(simple.sheet, null);
  assert.deepEqual(simple.frames.map(f => f.x), [16,16]);
});

test("layered animation round trip checks key counts and bounds", () => {
  const frames = sliceSheet(32, 16, 16, 16, 80);
  const doc = {version:2,asset:"robot",width:32,height:16,w:16,h:16,ms:80,name:"run",
    loop:true,onion:false,index:0,frames,active:1,layers:[baseLayer(frames),baseLayer(frames)]};
  doc.layers[1].keys = [false,null];
  assert.deepEqual(decodeAnimation(JSON.stringify(doc)),doc);
  doc.layers[1].keys[0] = {...frames[0],x:32};
  assert.throws(() => decodeAnimation(JSON.stringify(doc)));
  doc.layers[1].keys.pop();
  assert.throws(() => decodeAnimation(JSON.stringify(doc)));
});
