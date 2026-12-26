import { bezier, defaultCurve, type Curve } from "./bezier.js";

export function mountCurve(change: (curve: Curve, commit: boolean) => void) {
  const panel = document.getElementById("anim-curve")!;
  const svg = panel.querySelector("svg")!;
  const fields = panel.querySelector("fieldset")!;
  const handles = [...svg.querySelectorAll<SVGCircleElement>(".handle")];
  const inputs = [...fields.querySelectorAll("input")];
  let curve = defaultCurve;
  let drag: { id: number; offset: number } | undefined;
  const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;

  fields.querySelector("button")!.onclick = () => change([...defaultCurve], true);
  inputs.forEach((input, i) => {
    input.onchange = () => {
      const updated: Curve = [...curve];
      if (input.value !== "") updated[i] = clamp(input.valueAsNumber);
      change(updated, true);
    };
  });
  handles.forEach((handle, i) => {
    handle.onpointerdown = event => {
      if (fields.disabled || drag || event.button !== 0) return;
      svg.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, offset: i * 2 };
    };
  });
  svg.onpointermove = event => {
    if (!drag || drag.id !== event.pointerId || fields.disabled) return;
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const updated: Curve = [...curve];
    updated[drag.offset] = clamp((point.x - 12) / 240);
    updated[drag.offset + 1] = clamp((152 - point.y) / 140);
    change(updated, false);
  };
  svg.onlostpointercapture = event => {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    if (!fields.disabled) change(curve, true);
  };

  function place(circle: SVGCircleElement, x: number, y: number) {
    circle.setAttribute("cx", String(x));
    circle.setAttribute("cy", String(y));
  }
  return (value: Curve | undefined, time: number, disabled: boolean) => {
    panel.hidden = !value;
    fields.disabled = disabled;
    panel.ariaDisabled = String(disabled);
    if (!value) return;
    curve = value;
    const [a, b, c, d] = value;
    const x = 12 + 240 * a, y = 152 - 140 * b;
    const u = 12 + 240 * c, v = 152 - 140 * d;
    place(handles[0]!, x, y);
    place(handles[1]!, u, v);
    place(svg.querySelector(".sample")!, 12 + 240 * time, 152 - 140 * bezier(time, value));
    svg.querySelector(".arms")!.setAttribute("d", `M12 152L${x} ${y} M252 12L${u} ${v}`);
    svg.querySelector(".curve")!.setAttribute("d", `M12 152C${x} ${y} ${u} ${v} 252 12`);
    inputs.forEach((input, i) => { input.value = String(value[i]); });
  };
}
