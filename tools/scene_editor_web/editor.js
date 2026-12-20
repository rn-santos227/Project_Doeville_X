"use strict";

const byId = id => document.getElementById(id);
const view = byId("viewport");
const list = byId("entity-list");
const inspector = byId("selection");
const templateSelect = byId("template");
const placeButton = byId("place");
const saveButton = byId("save");
const message = byId("save-state");
const help = byId("placement-help");
const model = {
  scene: null, templates: {}, viewport: null, revision: "", selected: null,
  changes: 0, saved: 0, saving: false, placing: false, drag: null,
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setStatus(text, error = false) {
  message.textContent = text;
  message.classList.toggle("error", error);
}

function markChanged() {
  model.changes += 1;
  if (!model.saving) saveButton.disabled = false;
  setStatus("Unsaved changes");
}

function selectedEntity() {
  return model.scene?.entities.find(entity => entity.id === model.selected);
}

function templateInfo(name) {
  return Object.hasOwn(model.templates, name) ? model.templates[name] : {};
}

function selectEntity(id) {
  model.selected = id;
  renderHierarchy();
  renderViewport();
  renderInspector();
}

function renderHierarchy() {
  const groups = new Map();
  const entities = [...model.scene.entities].sort((a, b) => a.id.localeCompare(b.id));
  for (const entity of entities) {
    if (!groups.has(entity.layer)) groups.set(entity.layer, []);
    groups.get(entity.layer).push(entity);
  }
  list.replaceChildren();
  byId("entity-count").value = entities.length;
  if (!entities.length) list.append(element("p", "layer", "No entities"));
  for (const [layer, children] of groups) {
    const group = element("section");
    const label = element("h3", "layer", layer || "Default layer");
    group.append(label);
    for (const entity of children) {
      const row = element("button", "entity-row", entity.id);
      row.type = "button";
      row.title = entity.template;
      row.setAttribute("aria-pressed", entity.id === model.selected);
      row.addEventListener("click", () => selectEntity(entity.id));
      group.append(row);
    }
    list.append(group);
  }
}

function positionMarker(marker, entity) {
  marker.style.setProperty("--x", `${entity.x / model.viewport.width * 100}%`);
  marker.style.setProperty("--y", `${entity.y / model.viewport.height * 100}%`);
}

function renderViewport() {
  const {width, height} = model.viewport;
  view.replaceChildren();
  for (const entity of [...model.scene.entities].sort((a, b) => a.z - b.z)) {
    const preview = templateInfo(entity.template).preview;
    const marker = element("button", "object");
    marker.type = "button";
    marker.dataset.entityId = entity.id;
    marker.setAttribute("aria-label", entity.id);
    marker.setAttribute("aria-pressed", entity.id === model.selected);
    marker.classList.toggle("inactive", !entity.active);
    positionMarker(marker, entity);
    marker.style.setProperty("--width", `${(preview?.width || 12) / width * 100}%`);
    marker.style.setProperty("--height", `${(preview?.height || 12) / height * 100}%`);
    if (preview) {
      marker.classList.add("with-image");
      const image = element("img");
      image.alt = "";
      image.draggable = false;
      image.src = "/api/texture/" + encodeURIComponent(preview.asset);
      marker.append(image);
    }
    marker.append(element("span", "object-label", entity.id));
    marker.addEventListener("click", event => {
      if (event.detail === 0) selectEntity(entity.id);
    });
    view.append(marker);
  }
}

function numberField(title, value, apply) {
  const field = element("label");
  field.append(element("span", "", title));
  const input = element("input");
  input.type = "number";
  input.step = "any";
  input.value = value;
  input.addEventListener("change", () => {
    const next = input.valueAsNumber;
    if (!Number.isFinite(next) || Math.abs(next) > 3.4028234663852886e38) {
      input.value = value;
      return;
    }
    if (value === next) return;
    value = next;
    apply(next);
    markChanged();
  });
  field.append(input);
  return field;
}

function renderInspector() {
  const entity = selectedEntity();
  inspector.replaceChildren();
  if (!entity) {
    inspector.append(element("p", "muted", "Select an entity to inspect it."));
    return;
  }
  const identity = element("section", "inspector-block");
  identity.append(element("h3", "entity-id", entity.id), element("p", "entity-template", entity.template));
  inspector.append(identity);

  const transform = element("section", "inspector-block");
  transform.append(element("h3", "", "Transform"));
  const coordinates = element("div", "control-row");
  for (const [axis, label] of [["x", "X"], ["y", "Y"], ["z", "Z"]]) {
    coordinates.append(numberField(label, entity[axis], value => {
      entity[axis] = value;
      renderViewport();
    }));
  }
  const active = element("label", "active-control");
  const checkbox = element("input");
  checkbox.type = "checkbox";
  checkbox.checked = entity.active;
  checkbox.addEventListener("change", () => {
    entity.active = checkbox.checked;
    markChanged();
    renderViewport();
  });
  active.append(checkbox, " Active");
  transform.append(coordinates, active);
  inspector.append(transform);

  const components = element("section", "inspector-block");
  components.append(element("h3", "", "Components"));
  const template = templateInfo(entity.template);
  const componentNames = new Set([...Object.keys(template.components || {}), ...Object.keys(entity.numeric)]);
  if (!componentNames.size) components.append(element("p", "property", "No declared components"));
  for (const name of componentNames) {
    const component = element("div", "component");
    component.append(element("h4", "component-title", name));
    if (template.components?.[name] === "GraphicsComponent" && template.preview) {
      component.append(element("p", "property", template.preview.asset));
    }
    const override = Object.hasOwn(entity.numeric, name);
    const values = (override ? entity.numeric[name] : template.numeric?.[name]) || {};
    for (const [property, number] of Object.entries(values)) {
      component.append(element("p", "property", property));
      const fields = element("div", "control-row two");
      for (const [key, title] of [["value", "Value"], ["limit", "Limit"]]) {
        fields.append(numberField(title, number[key], value => {
          if (!Object.hasOwn(entity.numeric, name)) entity.numeric[name] = structuredClone(values);
          entity.numeric[name][property][key] = value;
        }));
      }
      component.append(fields);
    }
    components.append(component);
  }
  inspector.append(components);

  const remove = element("button", "remove", "Remove entity");
  remove.type = "button";
  remove.addEventListener("click", () => {
    model.scene.entities = model.scene.entities.filter(item => item.id !== entity.id);
    markChanged();
    selectEntity(model.scene.entities[0]?.id ?? null);
  });
  inspector.append(remove);
}

function setPlacement(enabled) {
  model.placing = enabled;
  view.classList.toggle("placing", enabled);
  placeButton.setAttribute("aria-pressed", enabled);
  placeButton.textContent = enabled ? "Cancel placement" : "Place entity";
  help.textContent = enabled ? "Click the viewport to place the template." : "Drag an entity or use the arrow keys to move it.";
}

function pointerPosition(event) {
  const rect = view.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width * model.viewport.width,
    y: (event.clientY - rect.top) / rect.height * model.viewport.height,
  };
}

function boundedPosition(position, entity) {
  const preview = templateInfo(entity.template).preview;
  const grid = byId("snap").checked ? 16 : 1;
  const cap = (value, max) => Math.max(0, Math.min(max, Math.round(value / grid) * grid));
  return {
    x: cap(position.x, model.viewport.width - (preview?.width || 1)),
    y: cap(position.y, model.viewport.height - (preview?.height || 1)),
  };
}

function placeEntity(position) {
  const template = templateSelect.value;
  const prefix = template.replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 115) || "entity";
  const ids = new Set(model.scene.entities.map(entity => entity.id));
  let id;
  do {
    id = `${prefix}.${crypto.randomUUID().slice(0, 8)}`;
  } while (ids.has(id));
  const entity = {
    id, template, layer: selectedEntity()?.layer ?? model.scene.entities[0]?.layer ?? "",
    z: 0, active: true, numeric: structuredClone(templateInfo(template).numeric || {}),
  };
  Object.assign(entity, boundedPosition(position, entity));
  model.scene.entities.push(entity);
  setPlacement(false);
  markChanged();
  selectEntity(entity.id);
  view.focus({preventScroll: true});
}

view.addEventListener("pointerdown", event => {
  if (!model.scene || event.button !== 0) return;
  const position = pointerPosition(event);
  if (model.placing) {
    placeEntity(position);
    return;
  }
  const id = event.target.closest("[data-entity-id]")?.dataset.entityId;
  if (!id) return;
  event.preventDefault();
  selectEntity(id);
  view.focus({preventScroll: true});
  const entity = selectedEntity();
  const marker = Array.from(view.children).find(node => node.dataset.entityId === id);
  model.drag = {id, marker, offsetX: position.x - entity.x, offsetY: position.y - entity.y,
                startX: event.clientX, startY: event.clientY, changed: false};
  view.setPointerCapture(event.pointerId);
});

view.addEventListener("pointermove", event => {
  const drag = model.drag;
  if (!drag || (!drag.changed && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 3)) return;
  const entity = selectedEntity();
  if (entity?.id !== drag.id) return;
  const point = pointerPosition(event);
  const position = boundedPosition({x: point.x - drag.offsetX, y: point.y - drag.offsetY}, entity);
  if (position.x === entity.x && position.y === entity.y) return;
  Object.assign(entity, position);
  positionMarker(drag.marker, entity);
  if (!drag.changed) markChanged();
  drag.changed = true;
});

function finishDrag() {
  if (model.drag?.changed) renderInspector();
  model.drag = null;
}
view.addEventListener("pointerup", finishDrag);
view.addEventListener("pointercancel", finishDrag);
view.addEventListener("lostpointercapture", finishDrag);

view.addEventListener("keydown", event => {
  const offsets = new Map([["ArrowLeft", [-1, 0]], ["ArrowRight", [1, 0]], ["ArrowUp", [0, -1]], ["ArrowDown", [0, 1]]]);
  const entity = selectedEntity();
  const offset = offsets.get(event.key);
  if (!entity || !offset) return;
  event.preventDefault();
  const scale = event.shiftKey ? 16 : 1;
  entity.x += offset[0] * scale;
  entity.y += offset[1] * scale;
  markChanged();
  renderViewport();
  renderInspector();
  view.focus();
});

async function saveScene() {
  if (!model.scene || model.saving || model.saved === model.changes) return;
  model.saving = true;
  saveButton.disabled = true;
  const changes = model.changes;
  setStatus("Saving…");
  try {
    const response = await fetch("/api/scene", {
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({scene: model.scene, revision: model.revision}),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error);
    model.revision = payload.revision;
    model.saved = changes;
    setStatus(model.saved === model.changes ? "Saved" : "Unsaved changes");
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    model.saving = false;
    saveButton.disabled = model.saved === model.changes;
  }
}

placeButton.addEventListener("click", () => setPlacement(!model.placing));
saveButton.addEventListener("click", saveScene);
document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    saveScene();
  }
  if (event.key === "Escape" && model.placing) setPlacement(false);
});
window.addEventListener("beforeunload", event => {
  if (model.changes !== model.saved) {
    event.preventDefault();
    event.returnValue = true;
  }
});

async function openScene() {
  try {
    const response = await fetch("/api/scene");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    Object.assign(model, data);
    byId("project-name").textContent = data.title;
    byId("scene-file").textContent = data.file;
    const {width, height} = data.viewport;
    byId("dimensions").textContent = `${width} × ${height}`;
    view.style.setProperty("--aspect", `${width} / ${height}`);
    view.style.setProperty("--grid-x", `${16 / width * 100}%`);
    view.style.setProperty("--grid-y", `${16 / height * 100}%`);
    for (const name of Object.keys(data.templates)) {
      const option = element("option", "", name);
      option.value = name;
      templateSelect.append(option);
    }
    templateSelect.disabled = placeButton.disabled = !templateSelect.length;
    if (Object.hasOwn(data.templates, "grass_preview")) templateSelect.value = "grass_preview";
    const initial = data.scene.entities.find(entity => templateInfo(entity.template).preview) || data.scene.entities[0];
    selectEntity(initial?.id ?? null);
    setStatus("Saved");
  } catch (error) {
    setStatus(error.message, true);
  }
}

openScene();
