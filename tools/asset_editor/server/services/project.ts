import { execFile } from "node:child_process";
import { access, readdir, realpath, stat } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Asset, Project, ProjectFolders } from "../../shared/contracts.js";

export const repoRoot = fileURLToPath(new URL("../../../../../", import.meta.url));
export const projectTool = path.join(repoRoot, "tools", "game_project.py");
export const executableSuffix = process.platform === "win32" ? ".exe" : "";

const runFile = promisify(execFile);

export function localPath(input: unknown): string {
  if (typeof input !== "string") throw new Error("Enter a full project path.");
  const selected = input.trim().replace(/^"(.*)"$/, "$1");
  if (!path.isAbsolute(selected) || selected.includes("\0") ||
      (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(selected))) {
    throw new Error("Enter a full path on this computer.");
  }
  return selected;
}

export async function locateManifest(input: string): Promise<string> {
  const selected = await realpath(input);
  const manifest = (await stat(selected)).isDirectory() ? await realpath(path.join(selected, "project.json")) : selected;
  if (path.extname(manifest).toLowerCase() !== ".json" || !(await stat(manifest)).isFile()) {
    throw new Error("Choose a Doeville project folder or JSON manifest.");
  }
  return manifest;
}

export async function browseProjectFolders(input: string): Promise<ProjectFolders> {
  const folder = await realpath(input);
  const entries = await readdir(folder, { withFileTypes: true });
  const parent = path.dirname(folder);
  const manifest = path.join(folder, "project.json");
  return {
    path: folder,
    parent: parent === folder ? null : parent,
    manifest: await stat(manifest).then(info => info.isFile() ? manifest : null, () => null),
    directories: entries.filter(entry => entry.isDirectory() && !entry.name.startsWith("."))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(entry => ({ name: entry.name, path: path.join(folder, entry.name) })),
  };
}

export async function inspectProject(python: string, input: string): Promise<Project> {
  try {
    const { stdout } = await runFile(python, ["-B", projectTool, "inspect", input], {
      timeout: 15_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
    });
    return JSON.parse(stdout) as Project;
  } catch (error) {
    const failure = error as Error & { stderr?: string };
    throw new Error(failure.stderr?.trim() || `Could not read the project with ${python}: ${failure.message}`);
  }
}

export async function findEngine(requested?: string): Promise<string | null> {
  const binary = `project_doeville_x${executableSuffix}`;
  const candidates = requested ? [path.resolve(requested)] : [
    path.join(repoRoot, "build", "desktop", "bin", "RelWithDebInfo", binary),
    path.join(repoRoot, "build", "desktop", "bin", binary),
    path.join(repoRoot, "bin", binary),
  ];
  for (const candidate of candidates) {
    try {
      if (!(await stat(candidate)).isFile()) continue;
      await access(candidate, constants.X_OK);
      return await realpath(candidate);
    } catch {
      // Try the next standard build location.
    }
  }
  return null;
}

export function inside(directory: string, target: string): boolean {
  const relative = path.relative(directory, target);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export async function resolveMedia(project: Project, asset: Asset) {
  if (!asset.available || path.isAbsolute(asset.source)) return null;
  try {
    const file = await realpath(path.resolve(project.root, asset.source));
    const type = asset.type === "texture" || asset.type === "tileset" ? "image/png" : "audio/wav";
    if (!inside(project.root, file) || path.extname(file).toLowerCase() !== (type === "image/png" ? ".png" : ".wav")) return null;
    const info = await stat(file);
    return info.isFile() ? { file, type, size: info.size } : null;
  } catch {
    return null;
  }
}
