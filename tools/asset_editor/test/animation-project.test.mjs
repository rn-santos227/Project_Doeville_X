import assert from "node:assert/strict";
import { test } from "node:test";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { projectClips } from "../dist/server/services/animations.js";
import { sliceSheet } from "../dist/frontend/workspaces/animation/clip.js";

test("project clips survive reopen, update independently and reject stale or mismatched saves", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-clips-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await copyFile(new URL("../../../projects/starter/artwork/robot.png", import.meta.url), path.join(root, "robot.png"));
  const asset = "starter.robot";
  const project = { root, assets: [asset, "other"].map(id => ({ id, type: "texture", available: true, source: "robot.png" })) };
  const clip = { version: 1, asset, width:120, height:24, w:24, h:24, ms:90, name:"walk", loop:true,
    onion:false, index:0, frames:sliceSheet(120,24,24,24,90) };
  const write = (clip, token) => projectClips(project, asset, { clip, token });
  const first = await write(clip, "");
  const second = await write({ ...clip, name:"idle", frames:clip.frames.slice(0,1) }, first.token);
  await assert.rejects(write(clip, first.token), /changed/);
  await assert.rejects(write({ ...clip, width:121 }, second.token), /original texture/);
  await assert.rejects(write({ ...clip, name:"../bad" }, second.token), /name/);
  await write({ ...clip, loop:false }, second.token);
  const reopened = await projectClips(project, asset);
  assert.deepEqual(reopened.clips.map(c => [c.name,c.loop,c.frames.length]), [["walk",false,5],["idle",true,1]]);
  assert.equal((await projectClips(project,"other")).clips.length,0);
});
