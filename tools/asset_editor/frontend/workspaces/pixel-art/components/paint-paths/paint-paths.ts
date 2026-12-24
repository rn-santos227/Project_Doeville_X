import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { button, el } from "../../paint-dom.js";
import { cloneArtwork, currentLayer, putPixel } from "../../paint-model.js";
import type { Artwork, Box, Color } from "../../paint-model.js";
import { curve, polygon } from "./path-model.js";
import type { Point } from "./path-model.js";
import { lassoSelection } from "../paint-selection/lasso.js";
import { combineSelection } from "../paint-selection/selection-geometry.js";
import type { SelectionMode } from "../paint-selection/selection-geometry.js";

type PathTool = "curve" | "polygon" | "polygon-lasso";
interface Options {
  artwork(): Artwork; selection(): Box | undefined; color(): Color; size(): number; filled(): boolean;
  preview(art?: Artwork): void; changed(): void; apply(before: Artwork, next: Artwork): void; error(error?: unknown): void;
  selected(selection: Box | undefined): void;
}
export function mountPaintPaths(options: Options) {
  let session: { tool: PathTool; before: Artwork; selection?: Box; mode: SelectionMode; color: Color; size: number; filled: boolean; points: Point[]; hover: Point } | undefined;
  let frame: number | undefined;
  function stopFrame() { if (frame !== undefined) cancelAnimationFrame(frame); frame = undefined; }
  function artwork() {
    const s = session!, art = cloneArtwork(s.before), pixels = currentLayer(art).pixels;
    const pixel = (x: number, y: number) => putPixel(art, pixels, x, y, s.color, s.selection);
    const brush = (x: number, y: number) => {
      const first = -Math.floor(s.size / 2);
      for (let row = first; row < first + s.size; row++) for (let col = first; col < first + s.size; col++) pixel(x + col, y + row);
    };
    if (s.tool === "curve") {
      const start = s.points[0]!, end = s.points[1] ?? s.hover;
      const control = s.points.length > 1 ? s.hover : [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2] as Point;
      curve(start, control, end, brush);
    } else polygon([...s.points, ...(s.hover === s.points.at(-1) ? [] : [s.hover])], s.filled, s.filled ? pixel : brush);
    return art;
  }
  function preview() { stopFrame(); if (session?.tool === "polygon-lasso") options.changed(); else if (session) options.preview(artwork()); }
  function cancel() { if (!session) return; stopFrame(); session = undefined; options.error(); options.preview(); options.changed(); }
  function finish() {
    if (!session) return;
    if (session.points.length < (session.tool === "curve" ? 2 : 3)) { options.error(new Error(session.tool === "curve" ? "Click an end point before finishing the curve." : "Add at least three polygon corners.")); return; }
    if (session.tool === "polygon-lasso") {
      const area = lassoSelection(session.points, session.before.width, session.before.height);
      if (!area) { options.error(new Error("The selection needs at least three corners enclosing an area.")); return; }
      const next = combineSelection(session.selection, area, session.mode);
      stopFrame(); session = undefined; options.error(); options.selected(next); return;
    }
    if (session.tool === "polygon") session.hover = session.points.at(-1)!;
    const before = session.before, next = artwork(); stopFrame(); session = undefined; options.error();
    if (currentLayer(next).pixels.some((value, i) => value !== currentLayer(before).pixels[i])) options.apply(before, next);
    else { options.preview(); options.changed(); }
  }
  setButtonIcon(button("path-finish"), "check", "Finish Shape (Enter)").addEventListener("click", finish);
  setButtonIcon(button("path-cancel"), "x", "Cancel Shape (Escape)").addEventListener("click", cancel);
  return {
    get pending() { return Boolean(session); },
    get outline(): readonly Point[] | undefined { return session?.tool === "polygon-lasso" ? [...session.points, ...(session.hover === session.points.at(-1) ? [] : [session.hover])] : undefined; },
    click(tool: PathTool, x: number, y: number, mode: SelectionMode = "replace") {
      const point: Point = [x, y];
      if (!session) session = { tool, before: tool === "polygon-lasso" ? options.artwork() : cloneArtwork(options.artwork()), selection: options.selection(), mode, color: options.color(), size: options.size(), filled: options.filled(), points: [point], hover: point };
      else {
        session.hover = point;
        if (tool === "curve" && session.points.length === 2) { finish(); return; }
        if (session.points.at(-1)?.[0] !== x || session.points.at(-1)?.[1] !== y) {
          if (session.points.length >= 256) { options.error(new Error("Use up to 256 polygon corners.")); return; }
          session.points.push(point);
        }
      }
      options.error(); preview(); options.changed();
    },
    hover(x: number, y: number) { if (session) { session.hover = [x, y]; frame ??= requestAnimationFrame(() => { frame = undefined; preview(); }); } },
    back() { if (!session) return; session.points.pop(); if (!session.points.length) cancel(); else { session.hover = session.points.at(-1)!; preview(); options.changed(); } },
    finish, cancel,
    render(tool: string) {
      el("path-actions").hidden = !["curve", "polygon", "polygon-lasso"].includes(tool) && !session;
      const selecting = (session?.tool ?? tool) === "polygon-lasso";
      for (const [id, label] of [["path-finish", selecting ? "Finish Selection (Enter)" : "Finish Shape (Enter)"], ["path-cancel", selecting ? "Cancel Selection (Escape)" : "Cancel Shape (Escape)"]] as const) { button(id).setAttribute("aria-label", label); button(id).title = label; }
      button("path-finish").disabled = !session || session.points.length < (session.tool === "curve" ? 2 : 3);
      button("path-cancel").disabled = !session;
      el("path-hint").textContent = selecting ? "Click selection corners · Enter/double-click closes · Escape cancels" : session?.tool === "curve" && session.points.length === 2 ? "Click the bend · Enter applies · Escape cancels" : tool === "curve" ? "Click start, end, then bend" : "Click corners · Enter or double-click finishes";
    },
  };
}
