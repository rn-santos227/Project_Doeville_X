import { line } from "../../paint-model.js";
export type Point = readonly [number, number];
type Plot = (x: number, y: number) => void;

export function curve(start: Point, control: Point, end: Point, plot: Plot) {
  const length = Math.hypot(control[0] - start[0], control[1] - start[1]) + Math.hypot(end[0] - control[0], end[1] - control[1]);
  const steps = Math.max(1, Math.ceil(length * 2)); let last = start;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, a = (1 - t) ** 2, b = 2 * (1 - t) * t, c = t * t;
    const next: Point = [Math.round(a * start[0] + b * control[0] + c * end[0]), Math.round(a * start[1] + b * control[1] + c * end[1])];
    line(...last, ...next, plot); last = next;
  }
}
export function polygon(points: readonly Point[], filled: boolean, plot: Plot, closed = true) {
  if (!points.length) return;
  if (filled && closed && points.length >= 3) {
    const top = Math.min(...points.map(p => p[1])), bottom = Math.max(...points.map(p => p[1]));
    for (let y = top; y <= bottom; y++) {
      const scan = y + .5, intersections: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const a = points[i]!, b = points[(i + 1) % points.length]!;
        if ((a[1] > scan) !== (b[1] > scan)) intersections.push(a[0] + (scan - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
      intersections.sort((a, b) => a - b);
      for (let i = 0; i + 1 < intersections.length; i += 2) for (let x = Math.ceil(intersections[i]! - .5); x < intersections[i + 1]! - .5; x++) plot(x, y);
    }
  }
  for (let i = 1; i < points.length; i++) line(...points[i - 1]!, ...points[i]!, plot);
  if (closed && points.length > 1) line(...points[points.length - 1]!, ...points[0]!, plot);
  else if (points.length === 1) plot(...points[0]!);
}
