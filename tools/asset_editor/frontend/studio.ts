import { mountStudioHelp } from "./components/studio-help/studio-help.js";
import { mountEditorTooltips } from "./components/ui-tooltip/ui-tooltip.component.js";
import type { Asset, AssetType, PlaytestAction, PlaytestStatus, ProjectFolders, StudioProject } from "../shared/contracts.js";
import { mountAnimation } from "./workspaces/animation/animation.js";
import { createButton } from "./components/ui-button/ui-button.component.js";
import { setButtonIcon } from "./components/ui-icon/ui-icon.component.js";
import { createModal } from "./components/ui-modal/ui-modal.component.js";
import { navigate, startNavigation } from "./composables/use-navigation.js";
import { isActivePlaytest, usePlaytest } from "./composables/use-playtest.js";
import { assetMediaUrl, getProjectFolders, getStudioProject, openStudioProject } from "./services/studio-api.js";

mountEditorTooltips();
mountStudioHelp();

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const importModal = createModal({
  id: "project-import",
  title: "Import Project",
  description: "Open an existing Doeville X project from this computer.",
  content: byId<HTMLTemplateElement>("project-import-content"),
});
const list = byId<HTMLUListElement>("asset-list");
const search = byId<HTMLInputElement>("asset-search");
const filter = byId<HTMLSelectElement>("asset-filter");
const refresh = byId<HTMLButtonElement>("refresh");
const preview = byId("preview-stage");
const footer = byId("preview-footer");
const details = byId<HTMLDListElement>("asset-details");
const editImage = setButtonIcon(byId<HTMLButtonElement>("library-edit-image"), "pencil-line", "Edit In Paint");
const animateImage = createButton({ size: "small" });
animateImage.textContent = "Animate";
animateImage.hidden = true;
editImage.after(animateImage);
animateImage.onclick = () => { if (selectedId) openAnimation(selectedId); };
function openAnimation(id: string, cell?: {width: number; height: number}) {
  if (!loaded) return;
  animation ??= mountAnimation(renderProject, editAnimationFrame);
  animation.setProject(loaded, id, cell);
  navigate("animation");
}
const errorBox = byId("request-error");
const log = byId<HTMLPreElement>("playtest-log");
const controls = document.querySelectorAll<HTMLButtonElement>("[data-action]");
const recentProjects = byId<HTMLUListElement>("recent-projects");
const importForm = byId<HTMLFormElement>("import-form");
const importError = byId("import-error");
const projectInput = byId<HTMLInputElement>("project-path");
const openButton = byId<HTMLButtonElement>("open-project");
const browseButton = byId<HTMLButtonElement>("browse-folders");
const folderBrowser = byId("folder-browser");
const folderParent = byId<HTMLButtonElement>("folder-parent");
const folderUse = byId<HTMLButtonElement>("folder-use");
const folderList = byId<HTMLUListElement>("folder-list");
const labels: Record<AssetType, string> = { texture: "Texture", tileset: "Tileset", sound: "Sound", music: "Music" };
const typeMarks: Record<AssetType, string> = { texture: "TX", tileset: "TS", sound: "FX", music: "MU" };

let loaded: StudioProject | undefined;
let selectedId: string | undefined;
let selectedAsset: Asset | undefined;
let catalogRevision = 0;
let currentView = "dashboard";
let openingProject = false;
let browsing = false;
let folders: ProjectFolders | undefined;
let paint: ReturnType<typeof import("./workspaces/pixel-art/pixel-art.js").mountPaintWorkspace> | undefined;
let animation: ReturnType<typeof mountAnimation> | undefined;
let paintLoading: Promise<void> | undefined;
const playtest = usePlaytest({ onStatus: renderStatus, onError: showError, onPendingChange: updateControls });

function text(id: string, value: string) {
  byId(id).textContent = value;
}

function element(tag: "p" | "span" | "li" | "dt" | "dd", value: string, className = "") {
  const node = document.createElement(tag);
  node.textContent = value;
  node.className = className;
  return node;
}

function showError(error?: unknown, output = errorBox) {
  output.hidden = error === undefined;
  output.textContent = error instanceof Error ? error.message : String(error ?? "");
}

async function loadProject() {
  if (openingProject) return;
  const request = ++catalogRevision;
  refresh.disabled = true;
  showError();
  try {
    const data = await getStudioProject();
    if (request === catalogRevision) renderProject(data);
  } catch (error) {
    if (request !== catalogRevision) return;
    showError(error);
    if (!loaded) text("project-title", "Project Unavailable");
  } finally {
    if (request === catalogRevision) refresh.disabled = false;
  }
}

function renderProject(next: StudioProject) {
  const changed = next.revision !== loaded?.revision;
  loaded = next;
  animation?.setProject(next);
  void paint?.setProject(next);
  const { project, engine, manifest } = next;
  text("drawer-project", project.title);
  text("project-title", project.title);
  document.title = `${project.title} · Doeville Studio`;
  text("project-id", project.id);
  text("project-meta", `Version ${project.version}`);
  text("project-manifest", manifest);
  text("dashboard-assets", String(project.assets.length));
  text("dashboard-entry", project.entryState || "Default");
  text("engine-path", engine ?? "Engine unavailable. Start the studio with --engine PATH.");
  if (changed || !project.assets.some(asset => asset.id === selectedId)) {
    selectedId = project.assets.find(asset => asset.type === "tileset")?.id ?? project.assets[0]?.id;
  }
  if (changed) {
    search.value = "";
    filter.value = "all";
    selectedAsset = undefined;
    preview.replaceChildren();
    folders = undefined;
    folderBrowser.hidden = true;
    browseButton.setAttribute("aria-expanded", "false");
    browseButton.textContent = "Browse Folders";
  }
  renderRecent();
  renderLibrary();
  if (currentView === "assets") renderPreview();
  updateControls();
}

function renderRecent() {
  if (!loaded) return;
  recentProjects.replaceChildren(...loaded.recent.map(item => {
    const row = document.createElement("li");
    const activeProject = item.manifest === loaded?.manifest;
    const button = createButton({ variant: "quiet", className: "project-row", disabled: activeProject || openingProject });
    button.append(element("span", item.title, "project-row-title"), element("span", item.manifest, "project-row-path"));
    if (activeProject) {
      const badge = element("span", "Active", "ui-badge project-row-tag");
      badge.dataset.tone = "success";
      button.append(badge);
    }
    button.addEventListener("click", () => void openProject(item.manifest));
    row.append(button);
    return row;
  }));
}

function importMessage(message: string) {
  const output = byId("import-status");
  output.hidden = !message;
  output.textContent = message;
}

async function openProject(path: string) {
  if (openingProject || playtest.pending || browsing || !path.trim()) return;
  const fromModal = importModal.element.open;
  openingProject = true;
  catalogRevision++;
  playtest.suspend();
  showError();
  showError(undefined, importError);
  importModal.setBusy(true);
  importMessage("Opening project…");
  projectInput.readOnly = true;
  openButton.disabled = true;
  browseButton.disabled = true;
  updateControls();
  renderRecent();
  try {
    const next = await openStudioProject(path);
    renderProject(next);
    projectInput.value = "";
    importMessage("");
    importModal.close();
    navigate("dashboard");
  } catch (error) {
    importMessage("");
    showError(error, fromModal ? importError : errorBox);
  } finally {
    openingProject = false;
    importModal.setBusy(false);
    projectInput.readOnly = false;
    openButton.disabled = false;
    browseButton.disabled = false;
    refresh.disabled = false;
    renderRecent();
    await playtest.refresh();
    updateControls();
  }
}

async function browse(path?: string) {
  if (browsing || openingProject) return;
  browsing = true;
  folderParent.disabled = true;
  folderUse.disabled = true;
  browseButton.disabled = true;
  openButton.disabled = true;
  for (const button of folderList.querySelectorAll("button")) button.disabled = true;
  text("folder-current", "Loading folders…");
  try {
    folders = await getProjectFolders(path);
    text("folder-current", folders.path);
    folderUse.hidden = !folders.manifest;
    folderList.replaceChildren(...folders.directories.map(directory => {
      const row = document.createElement("li");
      const button = createButton({ variant: "quiet", className: "folder-row" });
      button.append(element("span", directory.name), element("span", "›", "folder-arrow"));
      button.addEventListener("click", () => void browse(directory.path));
      row.append(button);
      return row;
    }));
    if (!folders.directories.length) folderList.append(element("li", "No subfolders.", "empty-list"));
  } catch (error) {
    text("folder-current", error instanceof Error ? error.message : String(error));
  } finally {
    browsing = false;
    folderParent.disabled = !folders?.parent;
    folderUse.disabled = !folders?.manifest;
    browseButton.disabled = false;
    openButton.disabled = false;
    for (const button of folderList.querySelectorAll("button")) button.disabled = false;
  }
}

function renderLibrary() {
  const query = search.value.trim().toLowerCase();
  const assets = (loaded?.project.assets ?? []).filter(asset =>
    (filter.value === "all" || asset.type === filter.value) && `${asset.id} ${asset.source}`.toLowerCase().includes(query));
  const total = loaded?.project.assets.length ?? 0;
  text("asset-count", total === assets.length ? String(total) : `${assets.length}/${total}`);

  list.replaceChildren(...assets.map(asset => {
    const row = document.createElement("li");
    const button = createButton({ variant: "quiet", className: "asset-row" });
    button.dataset.asset = asset.id;
    button.setAttribute("aria-pressed", String(asset.id === selectedId));
    const badge = element("span", typeMarks[asset.type], `asset-mark ${asset.type}`);
    badge.setAttribute("aria-hidden", "true");
    const label = element("span", "", "asset-label");
    label.append(element("span", asset.id, "asset-id"), element("span", asset.available ? labels[asset.type] : "Source Unavailable", "asset-kind"));
    button.append(badge, label);
    row.append(button);
    return row;
  }));
  if (!assets.length) list.append(element("li", total ? "No matching assets." : "No registered assets.", "empty-list"));
}

function pair(term: string, value: string) {
  details.append(element("dt", term), element("dd", value));
}

function renderPreview() {
  const asset = loaded?.project.assets.find(entry => entry.id === selectedId);
  editImage.hidden = !asset?.available || (asset.type !== "texture" && asset.type !== "tileset");
  animateImage.hidden = !asset?.available || asset.type !== "texture";
  selectedAsset = asset;
  details.replaceChildren();
  preview.replaceChildren();
  preview.classList.remove("checkerboard");
  footer.textContent = "Asset Preview";
  text("preview-type", asset ? labels[asset.type] : "");
  text("preview-title", asset?.id ?? "Preview");
  if (!asset) {
    preview.append(element("p", "Select an asset to preview it."));
    return;
  }
  pair("Asset ID", asset.id);
  pair("Source", asset.source);
  pair("Type", labels[asset.type]);
  if (asset.tileSize) pair("Cell Size", asset.tileSize.join(" × ") + " px");
  if (!asset.available) {
    preview.append(element("p", "The registered source is unavailable."));
    return;
  }
  const url = assetMediaUrl(asset.id, loaded?.revision ?? 0);
  const badMedia = () => {
    if (selectedAsset !== asset) return;
    preview.classList.remove("checkerboard");
    preview.replaceChildren(element("p", "This source could not be previewed."));
  };
  if (asset.type === "texture" || asset.type === "tileset") {
    const image = new Image();
    image.addEventListener("load", () => {
      if (selectedAsset !== asset) return;
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      const scale = Math.max(1, Math.min(8, Math.floor(360 / Math.max(width, height))));
      const canvas = document.createElement("canvas");
      canvas.width = width * scale;
      canvas.height = height * scale;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `${asset.id}, ${width} by ${height} pixels`);
      const drawing = canvas.getContext("2d");
      if (!drawing) return badMedia();
      drawing.imageSmoothingEnabled = false;
      drawing.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (asset.tileSize) {
        const [cellWidth, cellHeight] = asset.tileSize;
        drawing.strokeStyle = "#a8efaa";
        drawing.beginPath();
        for (let x = cellWidth * scale; x < canvas.width; x += cellWidth * scale) {
          drawing.moveTo(x + 0.5, 0);
          drawing.lineTo(x + 0.5, canvas.height);
        }
        for (let y = cellHeight * scale; y < canvas.height; y += cellHeight * scale) {
          drawing.moveTo(0, y + 0.5);
          drawing.lineTo(canvas.width, y + 0.5);
        }
        drawing.stroke();
      }
      preview.classList.add("checkerboard");
      preview.replaceChildren(canvas);
      pair("Image Size", `${width} × ${height} px`);
      footer.textContent = asset.tileSize ? "Grid Shows Registered Tileset Cells" : "Transparency Shown Over Checkerboard";
    });
    image.addEventListener("error", badMedia);
    image.src = url;
    return;
  }
  const audio = document.createElement("audio");
  audio.controls = true;
  audio.preload = "metadata";
  audio.setAttribute("aria-label", `Play ${asset.id}`);
  audio.addEventListener("loadedmetadata", () => {
    if (selectedAsset === asset && Number.isFinite(audio.duration)) pair("Duration", `${audio.duration.toFixed(2)} s`);
  }, { once: true });
  audio.addEventListener("error", badMedia);
  audio.src = url;
  preview.append(audio);
  footer.textContent = "Source WAV";
}

function updateControls() {
  const { status, pending } = playtest;
  for (const button of controls) {
    const action = button.dataset.action as PlaytestAction;
    button.disabled = openingProject || pending || !status || (action === "stop" ? !status.canStop :
      isActivePlaytest(status) || (action === "play" ? !loaded?.engine : !status.hasBuild));
  }
}

function renderStatus(next: PlaytestStatus) {
  const label = next.phase.charAt(0).toUpperCase() + next.phase.slice(1);
  text("session-state", label);
  text("dashboard-status", label);
  byId("state-dot").dataset.phase = next.phase;
  text("playtest-message", next.message);
  const output = next.logs.join("\n");
  if (log.textContent !== output) {
    const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
    log.textContent = output;
    if (follow) log.scrollTop = log.scrollHeight;
  }
  const runtime = byId("runtime-path");
  runtime.hidden = !next.runtime;
  runtime.textContent = next.runtime ? `Test Runtime · ${next.runtime}` : "";
  updateControls();
}

list.addEventListener("click", event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-asset]");
  if (!button || selectedId === button.dataset.asset) return;
  selectedId = button.dataset.asset;
  list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
  button.setAttribute("aria-pressed", "true");
  renderPreview();
});
search.addEventListener("input", renderLibrary);
filter.addEventListener("change", renderLibrary);
refresh.addEventListener("click", () => void loadProject());
for (const button of controls) button.addEventListener("click", () => {
  if (openingProject || playtest.pending) return;
  const action = button.dataset.action as PlaytestAction;
  if (action === "play") navigate("playtest");
  showError();
  void playtest.run(action, loaded?.revision ?? 0);
});
importForm.addEventListener("submit", event => {
  event.preventDefault();
  void openProject(projectInput.value);
});
importModal.element.addEventListener("close", () => showError(undefined, importError));
browseButton.addEventListener("click", () => {
  folderBrowser.hidden = !folderBrowser.hidden;
  browseButton.setAttribute("aria-expanded", String(!folderBrowser.hidden));
  browseButton.textContent = folderBrowser.hidden ? "Browse Folders" : "Hide Folders";
  if (!folderBrowser.hidden && !folders) void browse();
});
folderParent.addEventListener("click", () => { if (folders?.parent) void browse(folders.parent); });
folderUse.addEventListener("click", () => {
  if (!folders?.manifest) return;
  projectInput.value = folders.manifest;
  void openProject(folders.manifest);
});
function openImportLink() {
  if (window.location.hash !== "#import") return;
  window.history.replaceState(null, "", "#dashboard");
  importModal.open(document.querySelector<HTMLElement>("#view-dashboard [data-modal-open]") ?? undefined);
}

window.addEventListener("hashchange", openImportLink);
async function editAnimationFrame(id: string, frame: { x: number; y: number; w: number; h: number }, number: number) {
  const revision = loaded?.revision;
  const controller = await ensurePaint();
  if (!loaded || revision !== loaded.revision || currentView !== "animation") return;
  await controller.openFrame(id, { x: frame.x, y: frame.y, width: frame.w, height: frame.h }, number);
}

async function ensurePaint() {
  paintLoading ??= import("./workspaces/pixel-art/pixel-art.js").then(async module => {
    paint = module.mountPaintWorkspace({ onAnimate: openAnimation, onSaved(data, id) {
      renderProject(data);
      selectedId = id; renderLibrary();
      if (currentView === "assets") renderPreview();
    } });
    if (loaded) await paint.setProject(loaded);
  }).catch(error => { paintLoading = undefined; throw error; });
  await paintLoading;
  return paint!;
}
editImage.addEventListener("click", () => {
  const id = selectedId, revision = loaded?.revision;
  if (!id || openingProject) return;
  navigate("pixel-art");
  void ensurePaint().then(controller => {
    if (loaded?.revision === revision) return controller.openAsset(id);
  }).catch(showError);
});
startNavigation(view => {
  currentView = view;
  if (view === "animation") {
    animation ??= mountAnimation(renderProject, editAnimationFrame);
    if (loaded) animation.setProject(loaded);
  } else animation?.stop();
  if (view === "assets") renderPreview();
  else preview.querySelector("audio")?.pause();
  if (view === "pixel-art") {
    void ensurePaint().catch(showError);
  }
});
openImportLink();
void loadProject();
void playtest.refresh();
