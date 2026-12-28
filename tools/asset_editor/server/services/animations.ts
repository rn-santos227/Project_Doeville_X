import { dimensions, remap, type Layout } from "../../frontend/workspaces/animation/components/animation-sheet/layout.js";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import type { Project } from "../../shared/contracts.js";
import { checkTexture, decodeAnimation, type AnimationDocument } from "../../frontend/workspaces/animation/document.js";
import { resolveMedia } from "./project.js";

const maxBytes = 16 * 1024 * 1024;
const hash = (data: string) => createHash("sha256").update(data).digest("hex");
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

export async function readClipUpload(request: IncomingMessage) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") throw new Error("Expected JSON.");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 4 * 1024 * 1024) throw new Error("Clip exceeds 4 MB.");
    chunks.push(chunk);
  }
  return decodeAnimation(Buffer.concat(chunks).toString("utf8"));
}

export async function projectClips(project: Project, id: string, edit?: { clip: AnimationDocument; token: string }) {
  const asset = project.assets.find(a => a.id === id && a.type === "texture" && a.available);
  if (!asset || !/^[a-zA-Z0-9_.-]+$/.test(id)) throw new Error("Select an available project texture.");
  const folder = path.join(project.root, "animations");
  const file = path.join(folder, "texture-" + id + ".clips.json");
  if (edit) await mkdir(folder, { recursive: true });
  let token = "";
  let clips: AnimationDocument[] = [];
  try {
    const directory = await lstat(folder);
    if (!directory.isDirectory() || directory.isSymbolicLink()) throw new Error("Invalid animation directory.");
    const info = await lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size > maxBytes) throw new Error("Invalid clip library.");
    const data = await readFile(file, "utf8");
    const library = JSON.parse(data);
    if (library.version !== 1 || library.asset !== id || !Array.isArray(library.clips)) throw new Error("Invalid clip library.");
    clips = library.clips.map((clip: unknown) => decodeAnimation(JSON.stringify(clip)));
    if (clips.some(c => c.asset !== id) || new Set(clips.map(c => c.name)).size !== clips.length) throw new Error("Invalid clip entries.");
    token = hash(data);
  } catch (error) {
    if (!missing(error)) throw error;
  }
  if (!edit) return { clips, token };
  if (token !== edit.token) throw new Error("Clips changed on disk. Refresh the clip list before saving.");
  const { clip } = edit;
  if (!clip.frames.length || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(clip.name)) throw new Error("Add frames and use a name like walk_left.");
  const media = await resolveMedia(project, asset);
  if (!media) throw new Error("Texture is unavailable.");
  const png = await open(media.file, "r");
  try {
    const header = Buffer.alloc(24);
    await png.read(header, 0, 24, 0);
    checkTexture(clip, id, header.readUInt32BE(16), header.readUInt32BE(20));
  } finally { await png.close(); }
  const index = clips.findIndex(c => c.name === clip.name);
  if (index === -1) clips.push(clip);
  else clips[index] = clip;
  const data = JSON.stringify({ version: 1, asset: id, clips }) + "\n";
  if (Buffer.byteLength(data) > maxBytes) throw new Error("Texture clip library exceeds 16 MB.");
  const temp = path.join(folder, randomUUID() + ".tmp");
  const lock = file + ".lock";
  const handle = await open(lock, "wx").catch(() => {
    throw new Error("Cannot lock the clip library. Check folder permissions or retry after the other save.");
  });
  try {
    const latest = await readFile(file, "utf8").then(hash, error => {
      if (missing(error)) return "";
      throw error;
    });
    if (latest !== token) throw new Error("Clips changed during save. Refresh the clip list.");
    await writeFile(temp, data, { flag: "wx" });
    await rename(temp, file);
  } finally {
    await handle.close();
    await unlink(lock);
    await unlink(temp).catch(() => {});
  }
  return { clips, token: hash(data) };
}

export async function saveSheet(project: Project, id: string, layout: Layout, save: () => Promise<void>) {
  dimensions(layout);
  const folder = path.join(project.root, "animations");
  await mkdir(folder, { recursive: true });
  // Validate the directory and asset before constructing a lock path.
  await projectClips(project, id);
  const file = path.join(folder, "texture-" + id + ".clips.json");
  const lock = file + ".lock";
  const handle = await open(lock, "wx");
  const temp = path.join(folder, randomUUID() + ".tmp");
  try {
    const library = await projectClips(project, id);
    if (!library.clips.length) return await save();
    const clips = library.clips.map(doc => remap(doc, layout));
    const data = JSON.stringify({ version: 1, asset: id, clips }) + "\n";
    if (Buffer.byteLength(data) > maxBytes) throw new Error("Texture clip library exceeds 16 MB.");
    const previous = await readFile(file, "utf8");
    if (hash(previous) !== library.token) throw new Error("Clips changed. Retry the edit.");
    await writeFile(temp, data, { flag: "wx" });
    await rename(temp, file);
    try { await save(); }
    catch (error) {
      await writeFile(temp, previous, { flag: "wx" });
      await rename(temp, file);
      throw error;
    }
  } finally {
    await handle.close();
    await unlink(lock);
    await unlink(temp).catch(() => {});
  }
}
