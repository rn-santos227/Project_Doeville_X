interface Options {
  canvas: HTMLCanvasElement;
  viewport: HTMLElement;
  stage: HTMLElement;
  select: HTMLSelectElement;
  size(): { width: number; height: number };
  zoom(): number;
  change(value: number): void;
  canZoom(): boolean;
}

export function mountPaintViewport(options: Options) {
  const { canvas, viewport, stage, select } = options;
  function levels() {
    const { width, height } = options.size();
    return [...select.options].map(option => Number(option.value)).filter(value => value * Math.max(width, height) <= 8192);
  }
  function change(value: number, pointer?: { x: number; y: number }) {
    const before = canvas.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
    const anchor = pointer ?? { x: bounds.left + viewport.clientLeft + viewport.clientWidth / 2, y: bounds.top + viewport.clientTop + viewport.clientHeight / 2 };
    const old = options.zoom();
    const pixelX = (anchor.x - before.left) / old, pixelY = (anchor.y - before.top) / old;
    options.change(value);
    const after = canvas.getBoundingClientRect();
    // The stage may change from centered to scrollable. Use its actual position,
    // so the same artwork pixel stays beneath the pointer wherever scrolling permits.
    viewport.scrollLeft += after.left + pixelX * value - anchor.x;
    viewport.scrollTop += after.top + pixelY * value - anchor.y;
  }
  function step(direction: number, pointer?: { x: number; y: number }) {
    const values = levels(), next = values[values.indexOf(options.zoom()) + direction];
    if (next !== undefined) change(next, pointer);
  }
  function fit() {
    const style = getComputedStyle(stage), { width, height } = options.size();
    const availableWidth = Math.max(1, viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    const availableHeight = Math.max(1, viewport.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom));
    const values = levels();
    options.change(values.filter(value => width * value <= availableWidth && height * value <= availableHeight).at(-1) ?? values[0]!);
    viewport.scrollTo(0, 0);
  }
  let accumulated = 0, lastWheel = 0;
  viewport.addEventListener("wheel", event => {
    // Shift+wheel retains horizontal scrolling for panning large artwork.
    if (event.shiftKey || event.deltaY === 0) return;
    event.preventDefault();
    if (!options.canZoom()) return;
    const now = performance.now(), pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1);
    if (now - lastWheel > 180 || Math.sign(accumulated) !== Math.sign(pixels)) accumulated = 0;
    lastWheel = now; accumulated += pixels;
    if (Math.abs(accumulated) < (event.ctrlKey ? 4 : 40)) return;
    step(accumulated < 0 ? 1 : -1, { x: event.clientX, y: event.clientY });
    accumulated = 0;
  }, { passive: false });
  return { levels, fit, change, step };
}
