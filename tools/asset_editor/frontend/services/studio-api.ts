import type { PaletteResponse } from "../workspaces/pixel-art/components/paint-palette/palettes.js";
import type { AnimationDocument } from "../workspaces/animation/document.js";
import type { PlaytestAction, PlaytestStatus, ProjectFolders, StudioProject } from "../../shared/contracts.js";

async function request<T>(route: string, options?: RequestInit): Promise<T> {
  const response = await fetch(route, options);
  const data = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status}).`);
  return data;
}

function postProject<T>(route: string, path?: string) {
  return request<T>(route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(path === undefined ? {} : { path }),
  });
}

export function projectClips(id: string, revision: number, text?: string, token = "") {
  return request<{ clips: AnimationDocument[]; token: string }>("/api/animations?asset=" + encodeURIComponent(id), {
    method: text ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Studio-Project": String(revision), "X-Clip-Version": token },
    body: text
  });
}

export function getStudioProject() {
  return request<StudioProject>("/api/project");
}

export function openStudioProject(path: string) {
  return postProject<StudioProject>("/api/project/open", path);
}

export function getProjectFolders(path?: string) {
  return postProject<ProjectFolders>("/api/project/folders", path);
}

export function assetMediaUrl(id: string, revision: number) {
  return `/api/media/${encodeURIComponent(id)}?project=${revision}`;
}

export interface PaintUpload { layout?: import("../workspaces/animation/components/animation-sheet/layout.js").Layout; id: string; mode: "create" | "update"; kind: "texture" | "tileset"; expectedHash?: string; expectedSource?: string; tileSize?: [number, number]; png: string; artwork: string; }
export function savePaintArtwork(payload: PaintUpload, revision: number) {
  return request<StudioProject>(payload.layout ? "/api/paint/sheet" : "/api/paint/save", { method: "POST", headers: { "Content-Type": "application/json", "X-Studio-Project": String(revision) }, body: JSON.stringify(payload) });
}

export function getPlaytestStatus() {
  return request<PlaytestStatus>("/api/playtest");
}

export function runPlaytestAction(action: PlaytestAction, revision: number) {
  return request<PlaytestStatus>(`/api/playtest/${action}`, {
    method: "POST", headers: { "X-Studio-Project": String(revision) },
  });
}

export function projectPalettes(revision: number, update?: PaletteResponse) {
  return request<PaletteResponse>("/api/palettes", {
    method: update ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Studio-Project": String(revision), "X-Palette-Version": update?.token ?? "" },
    body: update ? JSON.stringify(update.library) : undefined
  });
}
