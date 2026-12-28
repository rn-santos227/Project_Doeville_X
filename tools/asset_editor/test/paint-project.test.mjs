import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { startStudio } from "../dist/server/api/studio.js";
import { findEngine, inside, repoRoot } from "../dist/server/services/project.js";
import { encodeArtwork, newArtwork, newLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";

const python = process.env.DOEVILLE_STUDIO_TEST_PYTHON ?? (process.platform === "win32" ? "python" : "python3");
test("project paint saves preserve layers, protect newer assets, and reach the native build", { timeout: 90_000 }, async () => {
  const workRoot = path.join(repoRoot, "build", "studio-tests");
  await mkdir(workRoot, { recursive: true });
  const root = await realpath(workRoot), fixture = await mkdtemp(path.join(root, "paint project "));
  let studio;
  try {
    await cp(path.join(repoRoot, "projects", "starter"), fixture, { recursive: true });
    const engine = process.env.DOEVILLE_STUDIO_TEST_ENGINE ? await findEngine(process.env.DOEVILLE_STUDIO_TEST_ENGINE) : null;
    if (process.env.DOEVILLE_STUDIO_TEST_ENGINE) assert.ok(engine);
    process.env.SDL_VIDEODRIVER = "dummy"; process.env.SDL_AUDIODRIVER = "dummy";
    studio = await startStudio({ port: 0, projectFile: fixture, python, engine, workRoot });
    let catalog = await (await fetch(`${studio.url}/api/project`)).json();
    const png = await readFile(path.join(fixture, "artwork", "platforms.png"));
    const art = newArtwork(32, 32, "Studio Sprite"); art.layers.push(newLayer(32, 32, "Outline")); art.layers[1].locked = true;
    const payload = { id: "studio.sprite", mode: "create", kind: "texture", png: png.toString("base64"), artwork: encodeArtwork(art) };
    const save = (body, revision = catalog.revision) => fetch(`${studio.url}/api/paint/save`, { method: "POST", headers: { Origin: studio.url, "Content-Type": "application/json", "X-Studio-Project": String(revision) }, body: JSON.stringify(body) });
    const created = await save(payload);
    assert.equal(created.status, 200, await created.clone().text()); catalog = await created.json();
    const asset = catalog.project.assets.find(item => item.id === payload.id);
    assert.ok(asset.available); assert.match(asset.source, /^artwork\/studio\/studio\.sprite-[a-f0-9]{32}\.png$/);
    assert.deepEqual(await readFile(path.join(fixture, asset.source)), png);
    const layers = await fetch(`${studio.url}/api/artwork/${payload.id}?project=${catalog.revision}`);
    assert.equal(layers.status, 200); assert.deepEqual(await layers.json(), JSON.parse(payload.artwork));
    assert.equal((await save(payload, 0)).status, 409);
    assert.equal((await save(payload)).status, 400); // Create never overwrites an existing ID.
    assert.equal((await save({ ...payload, id: "../escape" })).status, 400);
    assert.equal((await save({ ...payload, id: "bad.grid", kind: "tileset", tileSize: [7, 7] })).status, 400);
    assert.equal((await save({ ...payload, id: "bad.png", png: Buffer.from("invalid").toString("base64") })).status, 400);
    assert.equal((await save({ ...payload, mode: "update", expectedHash: "0".repeat(64) })).status, 400);
    assert.equal((await fetch(`${studio.url}/api/artwork/${payload.id}?project=0`)).status, 409);
    const afterErrors = await (await fetch(`${studio.url}/api/project`)).json();
    assert.equal(afterErrors.revision, catalog.revision); assert.deepEqual(afterErrors.project.assets, catalog.project.assets);
    art.layers[1].name = "Revised Outline";
    const update = await save({ ...payload, mode: "update", expectedHash: asset.sha256, expectedSource: asset.source, artwork: encodeArtwork(art) });
    assert.equal(update.status, 200, await update.clone().text()); catalog = await update.json();
    const revised = catalog.project.assets.find(item => item.id === payload.id);
    assert.notEqual(revised.source, asset.source);
    assert.equal((await save({ ...payload, mode: "update", expectedHash: asset.sha256, expectedSource: asset.source })).status, 400); // Layer-only changes still invalidate older editors.
    assert.equal((await readdir(path.join(fixture, "artwork", "studio"))).filter(name => name.startsWith(payload.id + "-")).length, 2); // PNG + layers; no accumulating managed versions.
    const revisedLayers = await (await fetch(`${studio.url}/api/artwork/${payload.id}?project=${catalog.revision}`)).json();
    assert.equal(revisedLayers.layers[1].name, "Revised Outline");
    assert.deepEqual(await readFile(path.join(fixture, "artwork", "platforms.png")), png);
    // External edits are rejected even if the browser still has the registry's hash.
    await writeFile(path.join(fixture, revised.source), Buffer.concat([png, Buffer.from("external")]));
    assert.equal((await save({ ...payload, mode: "update", expectedHash: revised.sha256, expectedSource: revised.source })).status, 400);
    await writeFile(path.join(fixture, revised.source), png);
    if (engine) {
      const play = await fetch(`${studio.url}/api/playtest/play`, { method: "POST", headers: { Origin: studio.url } });
      assert.equal(play.status, 202);
      let status;
      const deadline = Date.now() + 45_000;
      do { status = await (await fetch(`${studio.url}/api/playtest`)).json(); if (["running", "failed"].includes(status.phase)) break; await delay(100); } while (Date.now() < deadline);
      assert.equal(status.phase, "running", status.logs.join("\n"));
      const imported = path.join(status.runtime, "resources", "imported");
      assert.match(await readFile(path.join(imported, "registry.txt"), "utf8"), /texture studio\.sprite/);
      assert.deepEqual(await readFile(path.join(imported, "texture-studio.sprite.png")), png);
    }
  } finally {
    await studio?.close();
    const target = await realpath(fixture); if (inside(root, target) && target === fixture) await rm(target, { recursive: true, force: true });
  }
});
