import assert from "node:assert/strict";
import { test } from "node:test";
import { AnimationHistory } from "../dist/frontend/workspaces/animation/components/animation-history/history.js";

test("scrubbing after undo retains redo until a new edit", () => {
  const h = new AnimationHistory();
  h.reset("walk");
  h.record("seven frames");
  assert.equal(h.step(-1), "walk");
  h.navigate("walk at frame 3");
  assert.equal(h.step(1), "seven frames");
  assert.equal(h.step(-1), "walk at frame 3");
  h.record("walk with a second layer");
  assert.equal(h.canRedo, false);
  assert.equal(h.step(-1), "walk at frame 3");
  assert.equal(h.step(-1), undefined);
});

test("field edits group until focus changes and identical snapshots do not add steps", () => {
  const h = new AnimationHistory();
  h.reset("walk");
  h.record("r", "name");
  h.record("run", "name");
  h.finishGroup();
  h.record("running", "name");
  h.record("running");
  assert.equal(h.step(-1), "run");
  assert.equal(h.step(-1), "walk");
  assert.equal(h.step(1), "run");
  h.reset("another texture");
  assert.equal(h.canUndo || h.canRedo, false);
});

test("history retains at most forty edits", () => {
  const h = new AnimationHistory();
  h.reset("0");
  for (let i = 1; i <= 50; i++) h.record(String(i));
  for (let i = 49; i >= 10; i--) assert.equal(h.step(-1), String(i));
  assert.equal(h.canUndo, false);
});
