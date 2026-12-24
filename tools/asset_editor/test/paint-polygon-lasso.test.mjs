import assert from "node:assert/strict";
import { test } from "node:test";
import { mountPaintPaths } from "../dist/frontend/workspaces/pixel-art/components/paint-paths/paint-paths.js";
import { cloneArtwork, contains, newArtwork } from "../dist/frontend/workspaces/pixel-art/paint-model.js";

function setup(t, initial) {
  class Control extends EventTarget {
    attributes = {}; classList = { add() {} }; hidden = false; disabled = false;
    setAttribute(name, value) { this.attributes[name] = value; }
    append() {} replaceChildren() {}
  }
  const ids = new Map(["path-finish", "path-cancel", "path-actions", "path-hint"].map(id => [`paint-${id}`, new Control()]));
  const keys = ["document", "requestAnimationFrame", "cancelAnimationFrame"], previous = keys.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  const frames = new Map(); let frame = 0;
  Object.assign(globalThis, { document: { getElementById: id => ids.get(id), createElementNS: () => new Control() }, requestAnimationFrame: callback => { frames.set(++frame, callback); return frame; }, cancelAnimationFrame: id => frames.delete(id) });
  t.after(() => keys.forEach((key, i) => { if (previous[i]) Object.defineProperty(globalThis, key, previous[i]); else delete globalThis[key]; }));
  const art = newArtwork(12, 12); let selected = initial, applied = 0, error, previewed = 0;
  const paths = mountPaintPaths({ artwork: () => art, selection: () => selected, color: () => [255, 0, 0, 255], size: () => 1, filled: () => false,
    changed() {}, preview() { previewed++; }, apply() { applied++; }, selected: next => { selected = next; }, error: next => { error = next; } });
  return { art, paths, ids, selection: () => selected, applied: () => applied, error: () => error, previewed: () => previewed,
    flush() { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback()); } };
}
test("polygonal lasso captures Shift-add on the first click and ignores uncommitted hover when closing", t => {
  const initial = { x: 0, y: 0, width: 2, height: 2 }, f = setup(t, initial), before = cloneArtwork(f.art);
  f.paths.click("polygon-lasso", 5, 5, "add"); f.paths.click("polygon-lasso", 9, 5); f.paths.click("polygon-lasso", 5, 9);
  f.paths.hover(11, 11); f.flush(); assert.equal(f.paths.outline.length, 4); assert.equal(f.previewed(), 0);
  assert.equal(f.selection(), initial); f.paths.finish();
  assert.equal(f.paths.pending, false); assert.equal(contains(f.selection(), 0, 0), true); assert.equal(contains(f.selection(), 6, 6), true);
  assert.equal(contains(f.selection(), 11, 11), false); assert.equal(f.applied(), 0); assert.deepEqual(f.art, before);
});
test("polygonal lasso subtracts holes and duplicate double-click points do not create another corner", t => {
  const f = setup(t, { x: 0, y: 0, width: 12, height: 12 });
  f.paths.click("polygon-lasso", 3, 3, "subtract"); f.paths.click("polygon-lasso", 7, 3); f.paths.click("polygon-lasso", 7, 7); f.paths.click("polygon-lasso", 3, 7); f.paths.click("polygon-lasso", 3, 7);
  assert.equal(f.paths.outline.length, 5); // Four committed corners, plus an identical hover point.
  f.ids.get("paint-path-finish").dispatchEvent(new Event("click"));
  assert.equal(contains(f.selection(), 4, 4), false); assert.equal(contains(f.selection(), 1, 1), true); assert.equal(f.applied(), 0);
});
test("cancel preserves the previous selection and incomplete outlines can be corrected with Backspace", t => {
  const initial = { x: 1, y: 1, width: 2, height: 2 }, f = setup(t, initial);
  f.paths.click("polygon-lasso", 4, 4); f.paths.click("polygon-lasso", 5, 5); f.paths.finish();
  assert.ok(f.error()); assert.equal(f.paths.pending, true);
  f.paths.click("polygon-lasso", 6, 6); f.paths.finish(); assert.ok(f.error()); assert.equal(f.selection(), initial);
  f.paths.back(); f.paths.click("polygon-lasso", 4, 8); f.paths.render("polygon-lasso"); assert.equal(f.ids.get("paint-path-finish").disabled, false);
  f.paths.cancel(); assert.equal(f.paths.pending, false); assert.equal(f.selection(), initial); assert.equal(f.error(), undefined);
});
