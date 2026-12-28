import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { IncomingMessage } from "node:http";
import type { Asset, Project } from "../../shared/contracts.js";
import { inside, repoRoot, resolveMedia } from "./project.js";

export async function readPaintUpload(request: IncomingMessage) {
  if (request.headers["content-type"]?.split(";", 1)[0] !== "application/json") throw new Error("Send artwork as JSON.");
  const limit = 24 * 1024 * 1024, chunks: Buffer[] = [];
  let size = 0;
  if (Number(request.headers["content-length"]) > limit) throw new Error("The artwork exceeds the save limit.");
  for await (const chunk of request) {
    const data = Buffer.from(chunk); size += data.length;
    if (size > limit) throw new Error("The artwork exceeds the save limit.");
    chunks.push(data);
  }
  const source = Buffer.concat(chunks);
  const payload = JSON.parse(source.toString("utf8")) as { id?: unknown; layout?: import("../../frontend/workspaces/animation/components/animation-sheet/layout.js").Layout };
  if (!payload || typeof payload !== "object" || typeof payload.id !== "string") throw new Error("Enter an asset ID.");
  return { source, id: payload.id, layout: payload.layout };
}

export async function savePaint(python: string, manifest: string, payload: Buffer) {
  const folder = await mkdtemp(path.join(tmpdir(), "doeville-paint-"));
  try {
    const file = path.join(folder, "request.json");
    await writeFile(file, payload);
    await promisify(execFile)(python, ["-B", path.join(repoRoot, "tools", "asset_editor", "scripts", "save-paint.py"), manifest, file], {
      timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true,
    });
  } catch (error) {
    const failure = error as Error & { stderr?: string };
    throw new Error(failure.stderr?.trim() || failure.message);
  } finally { await rm(folder, { recursive: true, force: true }); }
}

export async function readLayeredArtwork(project: Project, asset: Asset) {
  if (asset.type !== "texture" && asset.type !== "tileset") return null;
  const media = await resolveMedia(project, asset);
  if (!media) return null;
  const file = await realpath(media.file.replace(/\.png$/i, ".dxpaint")).catch(() => null);
  if (!file || !inside(project.root, file)) return null;
  const content = await readFile(file);
  if (content.length > 12_000_000) throw new Error("The layered artwork is too large.");
  return content;
}
