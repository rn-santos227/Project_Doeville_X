import assert from "node:assert/strict";
import { test } from "node:test";
import { checkTexture, decodeAnimation, draftKey } from "../dist/frontend/workspaces/animation/document.js";

const clip = {
  version: 1, asset: "robot", width: 32, height: 16, w: 16, h: 16, ms: 120,
  name: "walk", loop: false, onion: true, index: 1,
  frames: [{ x: 16, y: 0, w: 16, h: 16, duration: 80 }, { x: 0, y: 0, w: 16, h: 16, duration: 230 }]
};

test("editable animation round trip preserves frame order, timing and editor settings", () => {
  assert.deepEqual(decodeAnimation(JSON.stringify(clip)), clip);
  checkTexture(clip, "robot", 32, 16);
  assert.throws(() => checkTexture(clip, "hero", 32, 16));
  assert.throws(() => checkTexture(clip, "robot", 16, 16));
});

test("drafts are isolated by project and texture", () => {
  assert.notEqual(draftKey("a", "robot"), draftKey("b", "robot"));
  assert.notEqual(draftKey("a", "robot"), draftKey("a", "hero"));
});

test("rejects invalid documents and out-of-sheet frames", () => {
  for (const change of [{ version: 2 }, { index: 2 }, { ms: 0 }, { loop: 1 },
    { frames: [clip.frames[0], { ...clip.frames[1], x: 17 }] },
    { frames: [clip.frames[0], { ...clip.frames[1], duration: 0 }] }]) {
    assert.throws(() => decodeAnimation(JSON.stringify({ ...clip, ...change })));
  }
});
