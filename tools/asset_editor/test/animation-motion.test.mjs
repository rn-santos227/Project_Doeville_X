import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { sliceSheet } from "../dist/frontend/workspaces/animation/clip.js";
import { baseLayer, exposure, toggleTween, tweenAt, tweenThrough } from "../dist/frontend/workspaces/animation/components/animation-timeline/model.js";
import { planExport } from "../dist/frontend/workspaces/animation/components/animation-timeline/export.js";
import { validMotion } from "../dist/frontend/workspaces/animation/components/animation-stage/motion.js";
import { bezier } from "../dist/frontend/workspaces/animation/components/animation-curve/bezier.js";

const starter = new URL("../../../projects/starter/", import.meta.url);
const robot = JSON.parse(readFileSync(new URL("assets.json", starter))).assets["starter.robot"];
const png = readFileSync(new URL(robot.source, starter));
const cells = sliceSheet(png.readUInt32BE(16), png.readUInt32BE(20), 24, 24, 100);

test("a walking tween retains all eight source cells and original timing", () => {
  const frames = sliceSheet(192,24,24,24,90);
  const layer = baseLayer(frames);
  tweenThrough(layer,0,4);
  tweenThrough(layer,4,7);
  layer.keys[4].transform = { dx:0, dy:0, scale:100, angle:7 };
  const sheet = planExport(frames,[layer],"starter.robot.walk","walk").sheet;
  assert.deepEqual(sheet.poses.map(([pose]) => pose.x),frames.map(f=>f.x));
  assert.equal(exposure(layer,2).transform.angle,3.5);
  assert.equal(tweenAt(layer,6).start,4);
  assert.equal(frames.reduce((t,f)=>t+f.duration,0),720);
  toggleTween(frames,[layer],0,0);
  assert.equal(exposure(layer,2).transform,undefined);
  assert.equal(tweenAt(layer,6).start,4);
});

test("custom robot curve matches browser positions and baked frames", () => {
  const frames = cells.slice(0, 1);
  const layer = baseLayer(frames);
  const end = toggleTween(frames, [layer], 0, 0);
  const curve = [.75, 0, .4, .95];
  layer.keys[0].easing = "custom";
  layer.keys[0].curve = curve;
  layer.keys[0].transform = { dx: -100, dy: 0, scale: 45, angle: 0 };
  layer.keys[end].transform = { dx: 100, dy: 0, scale: 45, angle: 90 };
  const plan = planExport(frames, [layer], "starter.robot", "spin");
  for (const [i, expected] of [[0,-100], [2,-94.3], [5,-34], [10,100]]) {
    const pose = exposure(layer, i);
    assert.equal(Math.round(pose.transform.dx * 10) / 10, expected);
    assert.deepEqual(plan.sheet.poses[i][0], pose);
  }
  assert.equal(bezier(.5, [1,0,0,1]), .5);
  assert.equal(validMotion(layer.keys[0]), true);
  for (const invalid of [[1,0], [1,0,-1,1], [1,0,0,null]]) {
    assert.equal(validMotion({ ...layer.keys[0], curve: invalid }), false);
  }
});

test("robot easing is local to each tween and matches the exported poses", () => {
  const frames = cells.slice(0, 1);
  const layer = baseLayer(frames);
  toggleTween(frames, [layer], 0, 0);
  toggleTween(frames, [layer], 0, 10);
  layer.keys[10].transform = { dx: 100, dy: -100, scale: 200, angle: 100 };
  tweenAt(layer, 20).key.easing = "ease-out";
  assert.equal(tweenAt(layer, 10).start, 10);
  for (const [curve, expected] of [["linear", 20], ["ease-in", 4], ["ease-out", 36], ["ease-in-out", 8]]) {
    tweenAt(layer, 2).key.easing = curve;
    const pose = exposure(layer, 2);
    assert.ok(Math.abs(pose.transform.dx - expected) < 1e-8);
    assert.equal(pose.transform.dy, -pose.transform.dx);
    assert.equal(pose.transform.angle, pose.transform.dx);
    assert.equal(pose.transform.scale, 100 + pose.transform.dx);
    assert.equal(exposure(layer, 15).transform.dx, 25);
    assert.deepEqual(planExport(frames, [layer], "starter.robot", "spin").sheet.poses[2][0], pose);
  }
  assert.equal(exposure(layer, 8).transform.dx, 92);
  assert.equal(validMotion({ ...cells[0], easing: "unknown" }), false);
});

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
