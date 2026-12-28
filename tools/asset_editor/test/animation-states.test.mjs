import test from "node:test";
import assert from "node:assert/strict";
import { createPlayer } from "../dist/frontend/workspaces/animation/components/animation-states/player.js";

const clip = (loop, ...durations) => ({ loop, frames: durations.map(duration => ({ duration })) });
const clips = [clip(true, 90, 90, 90, 90), clip(true, 40, 40, 40, 40), clip(false, 50, 100)];

test("switching loops can match elapsed cycle fraction or restart", () => {
  const player = createPlayer(clips, 0);
  player.tick(360 + 200);
  assert.equal(player.frame, 2);
  player.choose(1, true);
  assert.equal(player.frame, 2);
  player.tick(35);
  assert.equal(player.frame, 3);
  player.choose(0, false);
  assert.equal(player.frame, 0);
});

test("held shortcuts return to the most recent held state, then the base", () => {
  const player = createPlayer(clips, 0);
  player.press(1, false);
  player.press(2, false);
  player.press(1, false);
  assert.equal(player.index, 2);
  player.release(2, false);
  assert.equal(player.index, 1);
  player.release(1, false);
  assert.equal(player.index, 0);
  player.choose(1, false);
  player.press(0, false);
  player.press(2, false);
  player.release(0, false);
  assert.equal(player.index, 2);
  player.releaseAll(false);
  assert.equal(player.index, 1);
});

test("pause holds time, non-looping states end on the final pose and replay from zero", () => {
  const player = createPlayer(clips, 1);
  player.tick(120);
  player.toggle();
  player.tick(600);
  assert.equal(player.frame, 3);
  player.choose(2, true);
  assert.equal(player.frame, 0);
  player.tick(150);
  assert.equal(player.frame, 1);
  assert.equal(player.playing, false);
  player.toggle();
  assert.equal(player.frame, 0);
  assert.equal(player.playing, true);
});

test("preview rejects empty clips without changing source data", () => {
  assert.throws(() => createPlayer([clip(true)], 0), /frames/);
  const original = structuredClone(clips);
  const player = createPlayer(clips, 0);
  player.tick(150);
  player.choose(1, true);
  player.restart();
  assert.deepEqual(clips, original);
});
