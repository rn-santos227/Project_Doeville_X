import test from "node:test";
import assert from "node:assert/strict";
import { eventPlayer, validEvents } from "../dist/frontend/workspaces/animation/components/animation-events/events.js";
import { baseLayer, insertFrame, moveFrame, removeFrame } from "../dist/frontend/workspaces/animation/components/animation-timeline/model.js";
import { planExport } from "../dist/frontend/workspaces/animation/components/animation-timeline/export.js";
import { exportLua } from "../dist/frontend/workspaces/animation/clip.js";

const step = { name: "footstep", value: "left" };
const frame = { x: 0, y: 0, w: 24, h: 24, duration: 90, events: [step, { name: "dust" }] };

test("preview respects entry, skipped frames, loop boundaries and non-looping end", () => {
  const seen = [];
  const frames = [frame, { duration: 20 }, { ...frame, duration: 40 }];
  const player = first => eventPlayer(frames, first, i => seen.push(i));
  const fire = player(0);
  for (const ms of [0, 0, 89, 150, 151, 260]) fire(ms, true);
  assert.deepEqual(seen, [0, 2, 0, 2]);
  seen.length = 0;
  player(1)(500, false);
  assert.deepEqual(seen, [2]);
});

test("only duplicates copy events and markers follow moved frames", () => {
  const frames = [frame], layers = [baseLayer(frames)];
  assert.equal(layers[0].keys[0].events, undefined);
  insertFrame(frames, layers, 0, false);
  assert.equal(frames[1].events, undefined);
  insertFrame(frames, layers, 0, true);
  frames[1].events[0].value = "right";
  moveFrame(frames, layers, 1, 2);
  removeFrame(frames, layers, 1);
  assert.deepEqual(frames.map(f => f.events[0].value), ["left", "right"]);
});

test("direct and packed Lua frames retain ordered events and escape values", () => {
  const frames = [{ ...frame, events: [step, { name: "effect", value: 'a"b' }] }];
  const layers = [baseLayer(frames)];
  for (const packed of [false, true]) {
    if (packed) layers[0].keys[0].transform = { dx: 1, dy: 0, scale: 100, angle: 0 };
    const plan = planExport(frames, layers, "robot", "walk");
    assert.equal(!!plan.sheet, packed);
    const lua = exportLua(plan.asset, "walk", plan.frames, true);
    assert.ok(lua.includes('events = { { name = "footstep", value = "left" }, { name = "effect", value = "a\\034b" } }'));
  }
});

test("accept legacy frames and reject invalid event data", () => {
  assert.ok(validEvents(undefined));
  assert.ok(validEvents(frame.events));
  for (const invalid of [[null], [{ name: "bad name" }], [{ ...step, value: 5 }], Array(17).fill(step)])
    assert.equal(validEvents(invalid), false);
});
