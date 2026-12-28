import { createHash, randomUUID } from "node:crypto";
import { lstat, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import { validateLibrary, type PaletteResponse } from "../../frontend/workspaces/pixel-art/components/paint-palette/palettes.js";

const limit = 512 * 1024;
const token = (data: string) => createHash("sha256").update(data).digest("hex");

export async function projectPalettes(root: string, request?: IncomingMessage): Promise<PaletteResponse> {
  const file = path.join(root, "palettes.json");
  async function read(): Promise<PaletteResponse> {
    try {
      const info = await lstat(file);
      if (!info.isFile() || info.size > limit) throw new Error("Invalid project palette file.");
      const data = await readFile(file, "utf8");
      return { token: token(data), library: validateLibrary(JSON.parse(data)) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return { token: "", library: { version: 1, palettes: [] } };
    }
  }
  if (!request) return read();
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") throw new Error("Expected JSON.");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if ((size += chunk.length) > limit) throw new Error("Palette library exceeds 512 KB.");
    chunks.push(chunk);
  }
  const library = validateLibrary(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  const data = JSON.stringify(library) + "\n";
  const temp = file + "." + randomUUID() + ".tmp";
  const lock = file + ".lock";
  const handle = await open(lock, "wx").catch(() => { throw new Error("Cannot lock palettes. Retry after the other save."); });
  try {
    if ((await read()).token !== request.headers["x-palette-version"])
      throw new Error("Palettes changed on disk. Reload before saving.");
    await writeFile(temp, data, { flag: "wx" });
    await rename(temp, file);
    return { library, token: token(data) };
  } finally {
    await handle.close();
    await unlink(lock);
    await unlink(temp).catch(() => {});
  }
}
