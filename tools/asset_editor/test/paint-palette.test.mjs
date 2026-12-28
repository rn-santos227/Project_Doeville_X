import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { projectPalettes } from "../dist/server/services/palettes.js";
import { newArtwork, currentLayer } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { extractColors, parsePalette, ramp, swapColors } from "../dist/frontend/workspaces/pixel-art/components/paint-palette/palette-model.js";
import { validateLibrary } from "../dist/frontend/workspaces/pixel-art/components/paint-palette/palettes.js";

const steel = { name: "Steel", colors: ["#131d31", "#50749b"] };
test("extract ranks visible RGB by frequency and ignores opacity and clear pixels", () => {
  assert.deepEqual(extractColors(new Uint8ClampedArray([
    50, 0, 0, 0, 1, 2, 3, 255, 255, 0, 0, 128, 255, 0, 0, 255
  ])), ["#ff0000", "#010203"]);
  assert.throws(() => extractColors(new Uint8ClampedArray(4)), /visible/);
});

test("import JSON, HEX and GIMP palettes and reject malformed input", () => {
  assert.deepEqual(parsePalette(JSON.stringify(steel), "Other"), steel);
  assert.deepEqual(parsePalette("#131D31\n50749B", "Steel"), steel);
  assert.deepEqual(parsePalette("GIMP Palette\nName: Steel\n#\n19 29 49 dark\n80 116 155 light", "Other"), steel);
  assert.throws(() => parsePalette("GIMP Palette\n256 0 0", "Invalid"), /GIMP/);
  assert.throws(() => parsePalette("#123", "Invalid"), /format/);
  assert.throws(() => validateLibrary({ version: 1, palettes: [steel, { ...steel, name: "steel" }] }), /unique/);
});

test("ramps include their endpoints and enforce bounds", () => {
  assert.deepEqual(ramp("#000000", "#ffffff", 3), ["#000000", "#808080", "#ffffff"]);
  for (const n of [1, 2.5, 33]) assert.throws(() => ramp("#000000", "#ffffff", n), /steps/);
});

test("swaps are simultaneous, respect mask holes, locks and alpha", () => {
  const art = newArtwork(4, 1), layer = currentLayer(art);
  layer.pixels.set([1,2,3,155, 4,5,6,255, 1,2,3,255, 4,5,6,0]);
  const from = ["#010203","#040506"], to = [...from].reverse();
  assert.equal(swapColors(art, from, to, { x: 0, y: 0, width: 4, height: 1, mask: new Uint8Array([1,1,0,1]) }), 2);
  assert.deepEqual([...layer.pixels], [4,5,6,155, 1,2,3,255, 1,2,3,255, 4,5,6,0]);
  layer.locked = true;
  assert.throws(() => swapColors(art, from, to), /unlocked/);
  assert.throws(() => swapColors(art, from, []), /sizes/);
});

test("project palettes round trip, reject stale saves and leave the old file intact", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-palettes-"));
  const write = (token, palettes) => {
    const req = Readable.from([Buffer.from(JSON.stringify({ version: 1, palettes }))]);
    req.headers = { "content-type": "application/json", "x-palette-version": token };
    return projectPalettes(root, req);
  };
  try {
    const empty = await projectPalettes(root);
    const saved = await write(empty.token, [steel]);
    assert.deepEqual(await projectPalettes(root), saved);
    await assert.rejects(write(empty.token, []), /changed/);
    await assert.rejects(write(saved.token, [steel, steel]), /unique/);
    assert.deepEqual(JSON.parse(await readFile(path.join(root, "palettes.json"), "utf8")), saved.library);
    assert.deepEqual((await write(saved.token, [])).library.palettes, []);
  } finally { await rm(root, { recursive: true, force: true }); }
});
