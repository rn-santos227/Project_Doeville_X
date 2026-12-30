import { createButton } from "../../../../components/ui-button/ui-button.component.js";
import { setButtonIcon } from "../../../../components/ui-icon/ui-icon.component.js";
import { attachTooltip } from "../../../../components/ui-tooltip/ui-tooltip.component.js";
import { moveLayer, updateGroup } from "./groups.js";
import type { Artwork, Layer } from "../../paint-model.js";

export function groupRow(art: Artwork, first: Layer, active: Layer, collapsed: Set<string>,
    edit: (action: () => void) => void, refresh: () => void, dragged: () => string | undefined) {
  const group = first.group!, folded = collapsed.has(group.id);
  const row = document.createElement("div");
  row.className = "paint-group-row";
  row.dataset.active = String(active.group?.id === group.id);
  function action(icon: string, title: string, run: () => void) {
    const button = setButtonIcon(createButton({ variant: "quiet" }), icon, title + " · " + group.name);
    button.onclick = run;
    row.append(button);
    return button;
  }
  const expand = action(folded ? "chevron-right" : "chevron-down", folded ? "Expand" : "Collapse", () => {
    if (folded) collapsed.delete(group.id);
    else collapsed.add(group.id);
    refresh();
  });
  expand.classList.add("paint-group-expand");
  expand.setAttribute("aria-expanded", String(!folded));
  const name = document.createElement("input");
  name.className = "ui-control";
  name.value = group.name;
  name.maxLength = 100;
  name.setAttribute("aria-label", "Group name · " + group.name);
  name.onchange = () => {
    const value = name.value.trim();
    if (value && value !== group.name) edit(() => updateGroup(art, group, { name: value }));
    else name.value = group.name;
  };
  name.onkeydown = event => {
    if (event.key === "Escape") { event.stopPropagation(); name.value = group.name; }
    if (event.key === "Enter" || event.key === "Escape") name.blur();
  };
  row.append(name);
  function add(id: string) {
    if (art.layers.find(layer => layer.id === id)?.group?.id === group.id) return;
    edit(() => { moveLayer(art, id, first.id, group); collapsed.delete(group.id); });
  }
  const plus = action("plus", "Add active layer", () => add(active.id));
  plus.disabled = group.locked || !!active.group?.locked || active.group?.id === group.id;
  attachTooltip(plus, "Move the selected layer to the top of this group.");
  row.ondragover = event => { if (dragged() && !group.locked) event.preventDefault(); };
  row.ondrop = event => { event.preventDefault(); const id = dragged(); if (id) add(id); };
  action(group.hidden ? "eye-off" : "eye", group.hidden ? "Show group" : "Hide group",
    () => edit(() => updateGroup(art, group, { hidden: !group.hidden }))).ariaPressed = String(!group.hidden);
  action(group.locked ? "lock-keyhole" : "lock-keyhole-open", group.locked ? "Unlock group" : "Lock group",
    () => edit(() => updateGroup(art, group, { locked: !group.locked }))).ariaPressed = String(group.locked);
  const release = action("ungroup", "Ungroup", () => edit(() => updateGroup(art, group)));
  release.disabled = group.locked;
  attachTooltip(release, "Remove this folder and keep its layers.");
  return row;
}
