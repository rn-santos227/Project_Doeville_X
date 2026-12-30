import test from "node:test";
import assert from "node:assert/strict";
import { newArtwork, newLayer, cloneArtwork, encodeArtwork, decodeArtwork, mergeLayerDown } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { groupLayer, moveLayer, updateGroup, validateGroups } from "../dist/frontend/workspaces/pixel-art/components/paint-layers/groups.js";
import { compositeLayers } from "../dist/frontend/workspaces/pixel-art/components/paint-layers/clipping.js";

function robot() {
  const art = newArtwork(1, 1);
  art.layers.push(newLayer(1, 1, "Body"), newLayer(1, 1, "Arm"));
  const [, body, arm] = art.layers;
  groupLayer(art, body);
  moveLayer(art, arm.id, body.id, body.group);
  return art;
}

test("group visibility and locks preserve child preferences and undo snapshots", () => {
  const art = robot(), [, body, arm] = art.layers;
  body.visible = false;
  arm.locked = true;
  const previous = cloneArtwork(art);
  updateGroup(art, body.group, { name: "Torso", hidden: true, locked: true });
  assert.equal([...compositeLayers(art.layers)].length, 1);
  assert.equal(previous.layers[1].group.hidden, false);
  assert.throws(() => moveLayer(art, body.id, arm.id), /Unlock/);
  const copy = decodeArtwork(encodeArtwork(art));
  assert.equal(copy.layers[2].group.name, "Torso");
  updateGroup(copy, copy.layers[1].group);
  assert.equal(copy.layers[1].visible, false);
  assert.equal(copy.layers[2].locked, true);
  assert.equal([...compositeLayers(copy.layers)].length, 2);
});

test("adding from below and removing a middle member keeps the group together", () => {
  const art = robot(), [base, body, arm] = art.layers;
  moveLayer(art, base.id, arm.id, arm.group);
  assert.deepEqual(art.layers, [body, arm, base]);
  groupLayer(art, arm);
  assert.deepEqual(art.layers, [body, base, arm]);
  assert.equal(arm.group, undefined);
  validateGroups(art.layers);
  art.active = arm.id;
  assert.throws(() => mergeLayerDown(art));
});

test("layer files reject split groups and inconsistent settings", () => {
  const art = robot(), [base, body, arm] = art.layers;
  art.layers = [body, base, arm];
  assert.throws(() => decodeArtwork(encodeArtwork(art)), /group/);
  art.layers = [base, body, arm];
  arm.group = { ...arm.group, hidden: true };
  assert.throws(() => decodeArtwork(encodeArtwork(art)), /group/);
});
