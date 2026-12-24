import assert from "node:assert/strict";
import { test } from "node:test";
import { mountPaintPan } from "../dist/frontend/workspaces/pixel-art/components/paint-viewport/paint-pan.js";

function setup(t) {
  class Surface extends EventTarget {
    constructor() {
      super(); this.scrollLeft = 200; this.scrollTop = 150; this.captured = new Set(); this.classes = new Set();
      this.classList = { toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name) };
    }
    contains(target) { return target === this; }
    closest() { return null; }
    focus() {}
    setPointerCapture(id) { this.captured.add(id); }
    hasPointerCapture(id) { return this.captured.has(id); }
    releasePointerCapture(id) { this.captured.delete(id); }
  }
  const previous = Object.fromEntries(["document", "window", "Node", "Element"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const document = new EventTarget(), window = new EventTarget(), viewport = new Surface(), stage = new Surface();
  Object.assign(globalThis, { document, window, Node: Surface, Element: Surface });
  t.after(() => { for (const [key, descriptor] of Object.entries(previous)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
  let hand = false, enabled = true;
  const pan = mountPaintPan({ viewport, stage, active: () => true, enabled: () => enabled, handSelected: () => hand });
  function send(receiver, type, values = {}, target = receiver) {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, values); Object.defineProperty(event, "target", { value: target });
    receiver.dispatchEvent(event); return event;
  }
  const pointer = (type, x = 100, y = 100) => send(viewport, type, { pointerId: 7, button: 0, clientX: x, clientY: y }, stage);
  return { viewport, stage, document, window, pan, send, pointer, Surface,
    hand(value) { hand = value; pan.sync(); }, enabled(value) { enabled = value; } };
}

test("Hand drag moves only the viewport and releases capture on pointer-up", t => {
  const f = setup(t); f.hand(true);
  assert.ok(f.viewport.classes.has("is-pan-ready"));
  assert.equal(f.pointer("pointerdown").defaultPrevented, true);
  assert.ok(f.viewport.captured.has(7));
  f.pointer("pointermove", 135, 80);
  assert.deepEqual([f.viewport.scrollLeft, f.viewport.scrollTop], [165, 170]);
  f.pointer("pointerup", 135, 80);
  assert.equal(f.pan.isPanning(), false); assert.equal(f.viewport.captured.size, 0);
  assert.ok(f.viewport.classes.has("is-pan-ready")); // Hand remains selected.
});

test("Space temporarily pans from a drawing tool and release ends the drag", t => {
  const f = setup(t);
  const space = f.send(f.document, "keydown", { code: "Space", key: " ", repeat: false });
  assert.equal(space.defaultPrevented, true); assert.equal(f.pan.wantsPan(), true);
  f.pointer("pointerdown"); f.pointer("pointermove", 70, 65);
  assert.deepEqual([f.viewport.scrollLeft, f.viewport.scrollTop], [230, 185]);
  f.send(f.window, "keyup", { code: "Space", key: " " });
  assert.equal(f.pan.wantsPan(), false); assert.equal(f.pan.isPanning(), false); assert.equal(f.viewport.captured.size, 0);
  f.pointer("pointermove", 50, 50);
  assert.deepEqual([f.viewport.scrollLeft, f.viewport.scrollTop], [230, 185]);
});

test("Space still types in fields and a busy drawing gesture cannot start a pan", t => {
  const f = setup(t), field = new f.Surface(); field.closest = () => field;
  assert.equal(f.send(f.document, "keydown", { code: "Space", key: " " }, field).defaultPrevented, false);
  assert.equal(f.pan.wantsPan(), false);
  f.hand(true); f.enabled(false);
  assert.equal(f.pointer("pointerdown").defaultPrevented, false); assert.equal(f.pan.isPanning(), false);
});

test("focus loss, cancellation and navigation never leave temporary pan stuck", t => {
  const f = setup(t);
  for (const end of [() => f.send(f.window, "blur"), () => f.send(f.window, "hashchange"), () => f.send(f.document, "keydown", { key: "Escape" })]) {
    f.send(f.document, "keydown", { code: "Space", key: " ", repeat: false }); f.pointer("pointerdown");
    end(); assert.equal(f.pan.isPanning(), false); assert.equal(f.pan.wantsPan(), false); assert.equal(f.viewport.captured.size, 0);
  }
  f.send(f.document, "keydown", { code: "Space", key: " ", repeat: true });
  assert.equal(f.pan.wantsPan(), false); // A held key cannot reactivate after focus loss.
});
