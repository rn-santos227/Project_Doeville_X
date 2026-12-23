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

export function getPlaytestStatus() {
  return request<PlaytestStatus>("/api/playtest");
}

export function runPlaytestAction(action: PlaytestAction, revision: number) {
  return request<PlaytestStatus>(`/api/playtest/${action}`, {
    method: "POST", headers: { "X-Studio-Project": String(revision) },
  });
}
