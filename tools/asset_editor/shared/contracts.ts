export type AssetType = "texture" | "tileset" | "sound" | "music";

export interface Asset {
  id: string;
  type: AssetType;
  source: string;
  available: boolean;
  sha256: string;
  tileSize?: [number, number];
}

export interface Project {
  id: string;
  version: string;
  root: string;
  title: string;
  entryState: string;
  assets: Asset[];
}

export type PlaytestAction = "play" | "stop" | "restart" | "clean";

export interface PlaytestStatus {
  phase: "idle" | "building" | "starting" | "running" | "stopping" | "stopped" | "failed";
  message: string;
  hasBuild: boolean;
  canStop: boolean;
  runtime: string | null;
  logs: string[];
}

export interface StudioProject {
  project: Project;
  engine: string | null;
  manifest: string;
  revision: number;
  recent: RecentProject[];
}

export interface RecentProject {
  title: string;
  manifest: string;
}

export interface ProjectFolders {
  path: string;
  parent: string | null;
  manifest: string | null;
  directories: { name: string; path: string }[];
}
