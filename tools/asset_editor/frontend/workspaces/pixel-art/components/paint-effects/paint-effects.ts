import { mountAdjustments } from "./adjustment-controls.js";
import { adjustColors } from "./adjustments.js";
import { createIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { createModal } from "../../../../components/ui-modal/ui-modal.component.js";
import { button, el, input } from "../../paint-dom.js";
import { cloneArtwork, currentLayer, type Artwork, type Box } from "../../paint-model.js";
import { createRenderer } from "../../paint-render.js";
import { extractColors } from "../paint-palette/palette-model.js";
import { swatches } from "../paint-palette/swatches.js";
import { outline, replaceColor } from "./effects-model.js";

interface Options {
  artwork(): Artwork;
  selection(): Box | undefined;
  attempt(action: () => void): void;
  apply(next: Artwork, replay: (target: Artwork) => void): void;
}

export function mountEffects(options: Options) {
  const modal = createModal({ id: "paint-effects", title: "Pixel Effects", content: el<HTMLTemplateElement>("effects-template") });
  const root = modal.element;
  const canvas = root.querySelector("canvas")!;
  const draw = createRenderer();
  const preview = button("effect-preview"), apply = button("effect-apply"), trace = button("outline-composite");
  const layers = el<HTMLSelectElement>("effect-layers"), edge = el<HTMLSelectElement>("outline-edge");
  const count = el("effect-count"), hint = el("effect-hint");
  const replace = button("replace-color"), border = button("outline");
  const samples = el("match-swatches");
  for (const b of [replace, border, preview, trace, apply, button("adjust-reset")]) b.prepend(createIcon(b.dataset.icon!));
  const adjustments = mountAdjustments(update);
  let replacing = false, adjusting = false;
  let original: Artwork | undefined, result: Artwork | undefined, silhouette: Uint8ClampedArray | undefined;
  let colors: string[] = [];

  function colorInput(id: string) {
    const picker = input(id + "-color"), hex = input(id + "-hex");
    function set(value: string) { picker.value = hex.value = value; }
    picker.oninput = () => { hex.value = picker.value; update(); };
    hex.oninput = () => {
      if (/^#[\da-f]{6}$/i.test(hex.value)) picker.value = hex.value;
      update();
    };
    return { set, value: () => hex.value.toLowerCase() };
  }
  const match = colorInput("match"), output = colorInput("output");

  function update() {
    if (!original) return;
    const selection = options.selection();
    const inner = edge.value === "inner";
    trace.disabled = inner;
    if (inner) trace.ariaPressed = "false";
    hint.textContent = (selection ? "Selection only. " : "") + (adjusting ? "" : replacing
      ? "Pick a source swatch. Tolerance applies to each RGB channel. Pixel opacity stays unchanged."
      : "Writes to the active layer. Outer edges need transparent space inside the canvas and selection.");
    if (replacing) {
      const selected = match.value();
      for (const [i, b] of Array.from(samples.children).entries()) b.ariaPressed = String(colors[i] === selected);
    }
    result = undefined;
    apply.disabled = true;
    try {
      const art = cloneArtwork(original);
      const changed = adjusting ? adjustColors(art, adjustments.values, layers.value === "all", selection) : replacing
        ? replaceColor(art, match.value(), output.value(), input("effect-tolerance").valueAsNumber, layers.value === "all", selection)
        : outline(art, output.value(), input("outline-width").valueAsNumber, inner, selection, trace.ariaPressed === "true" ? silhouette : undefined);
      count.textContent = changed + (changed === 1 ? " pixel" : " pixels") + " affected";
      if (changed) { result = art; apply.disabled = false; }
    } catch (error) { count.textContent = (error as Error).message; }
    draw(preview.ariaPressed === "true" && result ? result : original, canvas);
  }

  function sources() {
    if (!original) return;
    const targets = layers.value === "active" ? [currentLayer(original)] : original.layers.filter(l => l.visible && !l.locked && !l.group?.hidden && !l.group?.locked);
    const unique = new Set<string>();
    for (const layer of targets) {
      if (layer.pixels.some((v, i) => i % 4 === 3 && v > 0)) {
        for (const hex of extractColors(layer.pixels)) unique.add(hex);
      }
    }
    colors = [...unique].slice(0, 256);
    swatches(samples, colors, i => { match.set(colors[i]!); update(); }, -1);
    if (!colors.includes(match.value())) match.set(colors.find(c => c !== output.value()) ?? colors[0] ?? "#000000");
  }

  for (const trigger of [replace, border, adjustments.trigger]) trigger.onclick = () => options.attempt(() => {
    original = options.artwork();
    replacing = trigger === replace;
    adjusting = trigger === adjustments.trigger;
    adjustments.reset();
    root.querySelector<HTMLElement>("[data-adjust]")!.hidden = !adjusting;
    root.querySelector<HTMLElement>("[data-scope]")!.hidden = trigger === border;
    root.querySelector<HTMLElement>("[data-tolerance]")!.hidden = adjusting;
    root.querySelector<HTMLElement>("[data-output]")!.hidden = adjusting;
    root.querySelector<HTMLElement>("[data-modal-title]")!.textContent = adjusting ? "Color Adjustments" : replacing ? "Replace Color" : "Automatic Outline";
    root.querySelector<HTMLElement>("[data-replace]")!.hidden = !replacing;
    root.querySelector<HTMLElement>("[data-outline]")!.hidden = trigger !== border;
    preview.ariaPressed = "true";
    trace.ariaPressed = "false";
    layers.value = "active";
    edge.value = "outer";
    input("effect-tolerance").value = "0";
    input("outline-width").value = "1";
    output.set(input("color").value);
    if (replacing) sources();
    else if (!adjusting) {
      draw(original, canvas);
      silhouette = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    }
    update();
    modal.open(trigger);
  });
  layers.onchange = () => { if (replacing) sources(); update(); };
  edge.onchange = update;
  input("effect-tolerance").oninput = input("outline-width").oninput = update;
  preview.onclick = () => {
    preview.ariaPressed = String(preview.ariaPressed !== "true");
    if (original) draw(preview.ariaPressed === "true" && result ? result : original, canvas);
  };
  trace.onclick = () => {
    trace.ariaPressed = String(trace.ariaPressed !== "true");
    update();
  };
  apply.onclick = () => {
    if (!result || original !== options.artwork()) return;
    options.apply(result, target => {
      const selection = options.selection();
      if (adjusting) adjustColors(target, adjustments.values, layers.value === "all", selection);
      else if (replacing) replaceColor(target, match.value(), output.value(), input("effect-tolerance").valueAsNumber, layers.value === "all", selection);
      else {
        let mask: Uint8ClampedArray | undefined;
        if (trace.ariaPressed === "true") {
          draw(target, canvas);
          mask = canvas.getContext("2d")!.getImageData(0, 0, target.width, target.height).data;
        }
        outline(target, output.value(), input("outline-width").valueAsNumber, edge.value === "inner", selection, mask);
      }
    });
    modal.close();
  };
  root.addEventListener("close", () => { original = result = silhouette = undefined; });
}
