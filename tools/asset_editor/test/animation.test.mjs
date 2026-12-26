import assert from "node:assert/strict";
import { test } from "node:test";
import { exportLua, frameAt, sliceSheet } from "../dist/frontend/workspaces/animation/clip.js";

test("slicing follows rows and excludes partial edges", () => {
  const cells = sliceSheet(35, 21, 16, 10, 80);
  assert.deepEqual(cells.map(f => [f.x, f.y]), [[0,0], [16,0], [0,10], [16,10]]);
  assert.throws(() => sliceSheet(16, 16, 0, 1, 80));
  assert.throws(() => sliceSheet(64, 64, 1, 1, 80));
});

test("preview respects individual durations and loop boundaries", () => {
  const frames = sliceSheet(32, 16, 16, 16, 80);
  frames[1].duration = 120;
  assert.deepEqual([0, 79, 80, 199, 200, 480].map(t => frameAt(frames, t, true)), [0,0,1,1,0,1]);
  assert.equal(frameAt(frames, 200, false), -1);
});

test("Lua component preserves edited order and connects the initial state to its clip", () => {
  const frames = sliceSheet(32, 16, 16, 16, 80).reverse();
  const lua = exportLua("hero.sheet", "run", frames, false);
  assert.match(lua, /asset_name = "hero.sheet"/);
  assert.match(lua, /initial = "run"/);
  assert.match(lua, /loop = false/);
  assert.match(lua, /x = 16, y = 0, w = 16, h = 16, duration_ms = 80.*x = 0,/s);
  assert.ok(lua.includes('states = { ["run"] = { clip = "run" } }'));
  assert.throws(() => exportLua("hero", "bad-name", frames, true));
});
