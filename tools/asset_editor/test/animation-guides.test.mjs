import test from "node:test";
import assert from "node:assert/strict";
import { exportLua } from "../dist/frontend/workspaces/animation/clip.js";
import { validGuides, placement } from "../dist/frontend/workspaces/animation/components/animation-guides/geometry.js";
import { paintPose } from "../dist/frontend/workspaces/animation/components/animation-stage/paint-pose.js";
import { planExport } from "../dist/frontend/workspaces/animation/components/animation-timeline/export.js";
import { baseLayer, composite, insertFrame, moveFrame, removeFrame } from "../dist/frontend/workspaces/animation/components/animation-timeline/model.js";

const frame = { x: 0, y: 0, w: 24, h: 24, duration: 90 };
const guides = { pivot: { x: .5, y: .875 }, boxes: [{ kind: "body", x: .25, y: .25, w: .5, h: .25 }] };

test("guide validation rejects invalid bounds, types and excess boxes", () => {
  assert.ok(validGuides(guides));
  for (const change of [{ w: 0 }, { y: .9 }, { kind: "unknown" }])
    assert.equal(validGuides({ ...guides, boxes: [{ ...guides.boxes[0], ...change }] }), false);
  assert.equal(validGuides({ ...guides, boxes: Array(17).fill(guides.boxes[0]) }), false);
});

test("held frames have independent guides that move with timeline edits", () => {
  const frames = [frame], layer = baseLayer(frames);
  layer.guides = [structuredClone(guides)];
  insertFrame(frames, [layer], 0, false);
  layer.guides[1].pivot.y = .25;
  assert.equal(composite([layer], 0)[0].guides.pivot.y, .875);
  moveFrame(frames, [layer], 1, 0);
  assert.equal(composite([layer], 0)[0].guides.pivot.y, .25);
  removeFrame(frames, [layer], 0);
  assert.deepEqual(layer.guides, [guides]);
});

test("Lua uses local pixels and packed sheets rotate around the foot pivot without drawing guides", () => {
  const layer = baseLayer([frame]);
  layer.guides = [guides];
  const plan = () => planExport([frame], [layer], "robot", "walk");
  const lua = exportLua("robot", "walk", plan().frames, true);
  assert.match(lua, /pivot = \{ x = 12, y = 21 \}/);
  assert.match(lua, /kind = "body", x = 6, y = 6, w = 12, h = 6/);
  layer.keys[0].transform = { angle: 90, scale: 50, dx: 0, dy: 0 };
  const packed = plan(), pose = packed.sheet.poses[0][0];
  const { x, y } = placement(pose, 480, 320);
  assert.deepEqual({ x, y }, { x: 240, y: 280 });
  const box = packed.frames[0].geometry.boxes[0];
  assert.equal(Math.round(box.w), 40);
  assert.equal(Math.round(box.h), 80);
  const calls = [];
  const ctx = new Proxy({}, { get: (_, key) => () => calls.push(key) });
  paintPose(ctx, {}, pose, 0, 0, 480, 320);
  assert.ok(calls.includes("drawImage"));
  assert.ok(!calls.includes("strokeRect") && !calls.includes("arc"));
});
