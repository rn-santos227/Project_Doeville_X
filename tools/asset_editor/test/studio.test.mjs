import assert from "node:assert/strict";
import { access, appendFile, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { findEngine, inside, repoRoot } from "../dist/server/services/project.js";
import { startStudio } from "../dist/server/api/studio.js";

const python = process.env.DOEVILLE_STUDIO_TEST_PYTHON ?? (process.platform === "win32" ? "python" : "python3");
const starter = path.join(repoRoot, "projects", "starter");
const starterIds = Object.keys(JSON.parse(await readFile(path.join(starter, "assets.json"), "utf8")).assets).sort();
const workRoot = path.join(repoRoot, "build", "studio-tests");

async function poll(url, predicate) {
  const deadline = Date.now() + 45_000;
  let status;
  do {
    const response = await fetch(`${url}/api/playtest`);
    assert.equal(response.status, 200);
    status = await response.json();
    if (predicate(status)) return status;
    await delay(100);
  } while (Date.now() < deadline);
  assert.fail(JSON.stringify(status, null, 2));
}

test("starter catalog, image preview, and seekable audio", async () => {
  const studio = await startStudio({ port: 0, projectFile: starter, python, engine: null, workRoot });
  try {
    const page = await fetch(studio.url);
    const html = await page.text();
    assert.match(html, /Playtest controls/);
    assert.match(html, /aria-label="Asset Library"/);
    assert.match(html, /<template id="studio-modal-template">/);
    assert.doesNotMatch(html, /<!-- include:/);
    assert.equal((await fetch(`${studio.url}/frontend/composables/use-playtest.js`)).status, 200);
    assert.equal((await fetch(`${studio.url}/frontend/components/ui-button/ui-button.component.js`)).status, 200);
    assert.equal((await fetch(`${studio.url}/server/main.js`)).status, 404);
    const { project, engine } = await (await fetch(`${studio.url}/api/project`)).json();
    assert.equal(engine, null);
    assert.equal(project.title, "Doeville Starter");
    assert.deepEqual(project.assets.map(asset => asset.id).sort(), starterIds);
    assert.deepEqual(project.assets.find(asset => asset.id === "starter.platforms").tileSize, [16, 16]);
    const png = await fetch(`${studio.url}/api/media/starter.platforms`);
    assert.equal(png.headers.get("content-type"), "image/png");
    assert.equal(Buffer.from(await png.arrayBuffer()).subarray(1, 4).toString(), "PNG");
    const wav = await fetch(`${studio.url}/api/media/starter.theme`, { headers: { Range: "bytes=0-11" } });
    assert.equal(wav.status, 206);
    assert.equal(Buffer.from(await wav.arrayBuffer()).subarray(8).toString(), "WAVE");
    assert.equal((await fetch(`${studio.url}/api/media/unknown`)).status, 404);
  } finally {
    await studio.close();
  }
});

test("browse and switch local projects without replacing the current one on errors", async () => {
  await mkdir(workRoot, { recursive: true });
  const root = await realpath(workRoot);
  const fixture = await mkdtemp(path.join(root, "project import "));
  const projectFolder = path.join(fixture, "Second Project");
  let studio;
  try {
    await mkdir(path.join(projectFolder, "scripts"), { recursive: true });
    const manifest = path.join(projectFolder, "project.json");
    await writeFile(manifest, JSON.stringify({ schema_version: 1, id: "second-project", version: "1.0.0" }));
    await writeFile(path.join(projectFolder, "config.ini"), "[Window]\ntitle = Second Project\n");

    studio = await startStudio({ port: 0, projectFile: starter, python, engine: null, workRoot });
    const post = (route, body) => fetch(`${studio.url}/api/project/${route}`, {
      method: "POST", headers: { Origin: studio.url, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const currentProject = async () => (await fetch(`${studio.url}/api/project`)).json();

    const folders = await (await post("folders", { path: fixture })).json();
    assert.deepEqual(folders.directories, [{ name: "Second Project", path: projectFolder }]);
    assert.equal((await (await post("folders", { path: projectFolder })).json()).manifest, manifest);
    assert.equal((await post("open", { path: fixture })).status, 400);
    assert.equal((await currentProject()).project.id, "doeville-starter");

    const opened = await post("open", { path: `"${manifest}"` });
    assert.equal(opened.status, 200);
    const result = await opened.json();
    assert.equal(result.project.title, "Second Project");
    assert.deepEqual(result.project.assets, []);
    assert.equal(result.revision, 1);
    assert.equal(result.recent.length, 2);
    assert.equal((await currentProject()).project.id, "second-project");
    const stale = await fetch(`${studio.url}/api/media/starter.platforms?project=0`);
    assert.equal(stale.status, 409);

    assert.equal((await post("open", { path: starter })).status, 200);
    assert.deepEqual((await currentProject()).project.assets.map(asset => asset.id).sort(), starterIds);
  } finally {
    await studio?.close();
    const target = await realpath(fixture);
    if (inside(root, target) && target === fixture) await rm(target, { recursive: true, force: true });
  }
});

test("native play, stop, saved restart, clean playtest and failed rebuild", {
  skip: !process.env.DOEVILLE_STUDIO_TEST_ENGINE, timeout: 120_000,
}, async () => {
  const engine = await findEngine(process.env.DOEVILLE_STUDIO_TEST_ENGINE);
  assert.ok(engine, "DOEVILLE_STUDIO_TEST_ENGINE must point to a built launcher");
  await mkdir(workRoot, { recursive: true });
  const safeRoot = await realpath(workRoot);
  const fixture = await mkdtemp(path.join(safeRoot, "starter copy "));
  let studio;
  process.env.SDL_VIDEODRIVER = "dummy";
  process.env.SDL_AUDIODRIVER = "dummy";
  try {
    await cp(starter, fixture, { recursive: true });
    studio = await startStudio({ port: 0, projectFile: fixture, python, engine, workRoot });
    async function act(action, expected) {
      const response = await fetch(`${studio.url}/api/playtest/${action}`, { method: "POST", headers: { Origin: studio.url } });
      assert.equal(response.status, 202, await response.text());
      const state = await poll(studio.url, next => next.phase === expected || next.phase === "failed");
      assert.equal(state.phase, expected, state.logs.join("\n"));
      return state;
    }
    const firstRun = await act("play", "running");
    assert.match(firstRun.logs.join("\n"), /Imported tileset 'starter\.platforms' loaded/);
    await access(path.join(firstRun.runtime, "resources", "imported", "registry.txt"));
    const blockedSwitch = await fetch(`${studio.url}/api/project/open`, {
      method: "POST", headers: { Origin: studio.url, "Content-Type": "application/json" }, body: JSON.stringify({ path: starter }),
    });
    assert.equal(blockedSwitch.status, 409);
    assert.match((await blockedSwitch.json()).error, /Stop the current playtest/);
    await act("stop", "stopped");
    const marker = "test-save-marker.scene";
    await mkdir(path.join(firstRun.runtime, "saves"), { recursive: true });
    await writeFile(path.join(firstRun.runtime, "saves", marker), "test only");
    const restarted = await act("restart", "running");
    assert.equal(restarted.runtime, firstRun.runtime);
    await access(path.join(restarted.runtime, "saves", marker));
    await act("stop", "stopped");
    const clean = await act("clean", "running");
    assert.notEqual(clean.runtime, restarted.runtime);
    await assert.rejects(access(path.join(clean.runtime, "saves", marker)), { code: "ENOENT" });
    await act("stop", "stopped");
    await appendFile(path.join(fixture, "audio", "tick.wav"), "changed");
    const failed = await act("play", "failed");
    assert.match(failed.logs.join("\n"), /Source changed/);
    assert.equal(failed.hasBuild, true);
    const recovered = await act("restart", "running");
    assert.equal(recovered.runtime, clean.runtime);
    await act("stop", "stopped");
  } finally {
    await studio?.close();
    const target = await realpath(fixture);
    if (inside(safeRoot, target) && target === fixture) await rm(target, { recursive: true, force: true });
  }
});
