export type Curve = [number, number, number, number];
export const defaultCurve: Curve = [.25, .1, .25, 1];

export function validCurve(value: unknown): value is Curve {
  return Array.isArray(value) && value.length === 4 &&
    value.every(n => Number.isFinite(n) && n >= 0 && n <= 1);
}

function coordinate(t: number, a: number, b: number) {
  const u = 1 - t;
  return 3 * u * u * t * a + 3 * u * t * t * b + t ** 3;
}

// Solve the time axis first, including curves with horizontal or vertical tangents.
export function bezier(time: number, [x1, y1, x2, y2]: Curve) {
  if (time <= 0 || time >= 1) return Math.max(0, Math.min(1, time));
  let lo = 0, hi = 1;
  for (let i = 0; i < 32; i++) {
    const t = (lo + hi) / 2;
    const x = coordinate(t, x1, x2);
    if (x === time) return coordinate(t, y1, y2);
    if (x < time) lo = t;
    else hi = t;
  }
  return coordinate((lo + hi) / 2, y1, y2);
}
