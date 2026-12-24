import assert from "node:assert/strict";
import { test } from "node:test";
import { contains, currentLayer, newArtwork, newLayer, putPixel } from "../dist/frontend/workspaces/pixel-art/paint-model.js";
import { magicWand } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/magic-wand.js";
import { combineSelection } from "../dist/frontend/workspaces/pixel-art/components/paint-selection/selection-geometry.js";
import { curve, polygon } from "../dist/frontend/workspaces/pixel-art/components/paint-paths/path-model.js";

const red = [200, 20, 30, 255];
test("wand distinguishes connected colors from separate islands without changing layers", () => {
  const art = newArtwork(6, 4), base = currentLayer(art);
  for (const [x, y] of [[0, 0], [1, 0], [1, 1], [4, 0], [5, 1]]) putPixel(art, base.pixels, x, y, red);
  const above = newLayer(6, 4, "Ignored"); above.pixels.fill(255); art.layers.push(above);
  const before = base.pixels.slice(), connected = magicWand(art, 0, 0), all = magicWand(art, 0, 0, 0, false);
  assert.equal(contains(connected, 1, 1), true); assert.equal(contains(connected, 4, 0), false);
  assert.equal(contains(all, 4, 0), true); assert.equal(contains(all, 5, 1), true); assert.equal(contains(all, 3, 0), false);
  assert.deepEqual(base.pixels, before); assert.ok(above.pixels.every(value => value === 255));
});
test("wand tolerance compares against the seed, includes alpha, and treats fully transparent RGB alike", () => {
  const art = newArtwork(5, 1), pixels = currentLayer(art).pixels;
  pixels.set([100, 100, 100, 255, 110, 100, 100, 255, 120, 100, 100, 255, 0, 0, 0, 0, 200, 90, 80, 0]);
  assert.deepEqual(magicWand(art, 0, 0), { x: 0, y: 0, width: 1, height: 1 });
  assert.deepEqual(magicWand(art, 0, 0, 10), { x: 0, y: 0, width: 2, height: 1 }); // No gradual color drift.
  assert.deepEqual(magicWand(art, 3, 0), { x: 3, y: 0, width: 2, height: 1 });
  assert.deepEqual(magicWand(art, 0, 0, 255), { x: 0, y: 0, width: 5, height: 1 });
  assert.equal(magicWand(art, -1, 0), undefined);
  pixels.set([200, 200, 200, 128], 4);
  assert.equal(contains(magicWand(art, 0, 0, 20), 1, 0), false);
});
test("wand selections preserve holes and can add or subtract islands", () => {
  const art = newArtwork(7, 7), pixels = currentLayer(art).pixels;
  for (let y = 1; y < 6; y++) for (let x = 1; x < 6; x++) if (x === 1 || x === 5 || y === 1 || y === 5) putPixel(art, pixels, x, y, red);
  putPixel(art, pixels, 3, 3, red);
  const ring = magicWand(art, 1, 1), island = magicWand(art, 3, 3);
  assert.equal(contains(ring, 3, 3), false);
  const added = combineSelection(ring, island, "add"); assert.equal(contains(added, 3, 3), true); assert.equal(contains(added, 2, 2), false);
  assert.deepEqual(combineSelection(added, island, "subtract"), ring);
});
const collect = draw => { const points = new Set(); draw((x, y) => { assert.ok(Number.isInteger(x) && Number.isInteger(y)); points.add(`${x},${y}`); }); return points; };
test("quadratic curves contain both endpoints and rasterize a connected bend with exact pixels", () => {
  const points = collect(plot => curve([0, 0], [4, 8], [8, 0], plot));
  for (const point of ["0,0", "4,4", "8,0"]) assert.ok(points.has(point));
  assert.ok(!points.has("4,8"));
  const pending = [points.values().next().value], visited = new Set(pending);
  while (pending.length) { const [x, y] = pending.pop().split(",").map(Number); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const key = `${x + dx},${y + dy}`; if (points.has(key) && !visited.has(key)) { visited.add(key); pending.push(key); } } }
  assert.equal(visited.size, points.size);
  assert.deepEqual([...collect(plot => curve([2, 2], [2, 2], [2, 2], plot))], ["2,2"]);
});
test("polygon outlines close, filled concave interiors keep cutouts, and open previews stay open", () => {
  const corners = [[0, 0], [5, 0], [5, 2], [2, 2], [2, 5], [0, 5]];
  const outline = collect(plot => polygon(corners, false, plot)), filled = collect(plot => polygon(corners, true, plot));
  assert.ok(outline.has("0,3")); assert.ok(!outline.has("1,1")); assert.ok(filled.has("1,1"));
  assert.ok(filled.has("1,4")); assert.ok(!filled.has("4,4"));
  const open = collect(plot => polygon([[0, 0], [4, 0], [4, 4]], false, plot, false)); assert.ok(!open.has("2,2"));
  for (const point of outline) assert.ok(filled.has(point));
});
