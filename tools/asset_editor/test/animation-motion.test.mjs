import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { sliceSheet } from "../dist/frontend/workspaces/animation/clip.js";
import { baseLayer, exposure, toggleTween } from "../dist/frontend/workspaces/animation/components/animation-timeline/model.js";
import { planExport } from "../dist/frontend/workspaces/animation/components/animation-timeline/export.js";
import { validMotion } from "../dist/frontend/workspaces/animation/components/animation-stage/motion.js";

const starter = new URL("../../../projects/starter/", import.meta.url);
const robot = JSON.parse(readFileSync(new URL("assets.json", starter))).assets["starter.robot"];
const png = readFileSync(new URL(robot.source, starter));
const cells = sliceSheet(png.readUInt32BE(16), png.readUInt32BE(20), 24, 24, 100);

test("robot tween interpolates stage transforms and bakes the same poses into the sheet", () => {
  const frames = cells.slice(0, 1);
  const layer = baseLayer(frames);
  layer.keys[0].transform = { dx: -100, dy: 10, scale: 45, angle: 0 };
  const end = toggleTween(frames, [layer], 0, 0);
  assert.equal(end, 10);
  layer.keys[end].transform = { dx: 100, dy: -10, scale: 75, angle: 90 };
  const middle = { dx: 0, dy: 0, scale: 60, angle: 45 };
  assert.deepEqual(exposure(layer, 5).transform, middle);
  const plan = planExport(frames, [layer], "starter.robot", "spin");
  assert.deepEqual(plan.sheet.poses[5][0].transform, middle);
  assert.deepEqual(plan.frames[10], { x: 960, y: 320, w: 480, h: 320, duration: 100 });
  toggleTween(frames, [layer], 0, 0);
  assert.equal(exposure(layer, 5).transform.dx, -100);
});

test("adjacent keys gain in-betweens without losing the second robot cell or layer alignment", () => {
  const frames = cells.slice(0, 2);
  const layers = [baseLayer(frames), baseLayer(frames)];
  const end = toggleTween(frames, layers, 0, 0);
  assert.equal(layers[1].keys.length, frames.length);
  assert.equal(exposure(layers[0], end).x, 24);
  assert.equal(exposure(layers[0], end - 1).x, 0);
  assert.equal(validMotion({ ...cells[0], transform: { dx: 0, dy: 0, scale: -1, angle: 90 } }), false);
});
