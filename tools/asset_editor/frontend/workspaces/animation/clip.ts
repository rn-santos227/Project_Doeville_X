export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
  duration: number;
}

export const limit = 512;

export function sliceSheet(width: number, height: number, w: number, h: number, duration: number): Frame[] {
  if (![w, h, duration].every(value => Number.isSafeInteger(value) && value > 0)
      || duration > 60000 || w > width || h > height) {
    throw new Error("Use whole cell sizes within the sheet and 1–60000 ms per frame.");
  }
  const columns = Math.floor(width / w);
  const count = columns * Math.floor(height / h);
  if (count > limit) throw new Error("Increase cell size to fit at most 512 cells.");
  return Array.from({ length: count }, (_, i) => ({
    x: i % columns * w, y: Math.floor(i / columns) * h, w, h, duration
  }));
}

export function frameAt(frames: Frame[], elapsed: number, loop: boolean) {
  const total = frames.reduce((sum, frame) => sum + frame.duration, 0);
  if (!total || (!loop && elapsed >= total)) return -1;
  let time = elapsed % total;
  return frames.findIndex(frame => (time -= frame.duration) < 0);
}

export function exportLua(asset: string, name: string, frames: (Frame & { geometry?: import("./components/animation-guides/geometry.js").Guides })[], loop: boolean) {
  if (!frames.length || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error("Add frames and use a clip name like walk_left.");
  }
  const id = asset.replace(/[\\"\x00-\x1f]/g, char => "\\" + String(char.charCodeAt(0)).padStart(3, "0"));
  const round = (n: number) => Number(n.toFixed(4));
  function fields(g?: import("./components/animation-guides/geometry.js").Guides) {
    if (!g) return "";
    const boxes = g.boxes.map(b => `{ kind = "${b.kind}", x = ${round(b.x)}, y = ${round(b.y)}, w = ${round(b.w)}, h = ${round(b.h)} }`);
    return `, pivot = { x = ${round(g.pivot.x)}, y = ${round(g.pivot.y)} }, hitboxes = { ${boxes.join(", ")} }`;
  }
  const rows = frames.map(({ x, y, w, h, duration, geometry }) =>
    `        { x = ${x}, y = ${y}, w = ${w}, h = ${h}, duration_ms = ${duration}${fields(geometry)} },`);
  return `return {
  component = "GraphicsComponent",
  asset_name = "${id}",
  animation = {
    initial = "${name}",
    clips = {
      ["${name}"] = { loop = ${loop}, frames = {
${rows.join("\n")}
      } },
    },
    states = { ["${name}"] = { clip = "${name}" } },
  },
}
`;
}
