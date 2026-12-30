import { createIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { button, el } from "../../paint-dom.js";
import type { Adjustments } from "./adjustments.js";

export function mountAdjustments(update: () => void) {
  const trigger = button("adjust");
  trigger.prepend(createIcon("sliders-horizontal"));
  attachTooltip(trigger, "Adjust hue, saturation, brightness and contrast.");
  const values: Adjustments = { hue: 0, saturation: 0, brightness: 0, contrast: 0 };
  const resets: (() => void)[] = [];
  for (const key of Object.keys(values) as (keyof Adjustments)[]) {
    const label = document.createElement("label"), slider = document.createElement("input");
    const output = document.createElement("output"), limit = key === "hue" ? 180 : 100;
    const title = key[0]!.toUpperCase() + key.slice(1);
    slider.type = "range";
    slider.min = String(-limit);
    slider.max = String(limit);
    slider.setAttribute("aria-label", title);
    function show(value: number) {
      values[key] = value;
      const text = (value > 0 ? "+" : "") + value + (key === "hue" ? "°" : "%");
      output.value = text;
      slider.setAttribute("aria-valuetext", text);
    }
    slider.oninput = () => { show(slider.valueAsNumber); update(); };
    resets.push(() => { slider.value = "0"; show(0); });
    label.append(title, slider, output);
    el("adjust-sliders").append(label);
  }
  function reset() { for (const clear of resets) clear(); }
  button("adjust-reset").onclick = () => { reset(); update(); };
  return { trigger, values, reset };
}
