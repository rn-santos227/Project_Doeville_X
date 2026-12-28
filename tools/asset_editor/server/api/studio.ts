import { projectPalettes } from "../services/palettes.js";
import { saveSheet } from "../services/animations.js";
import { createReadStream } from "node:fs";
import { projectClips, readClipUpload } from "../services/animations.js";
import { readFile, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PlaytestAction, Project, RecentProject, StudioProject } from "../../shared/contracts.js";
import { Playtest } from "../services/playtest.js";
import { readLayeredArtwork, readPaintUpload, savePaint } from "../services/paint.js";
import { browseProjectFolders, inside, inspectProject, localPath, locateManifest, resolveMedia } from "../services/project.js";

interface StudioOptions {
  python: string;
  projectFile: string;
  engine: string | null;
  workRoot: string;
  port: number;
}

const host = "127.0.0.1";
const frontendRoot = fileURLToPath(new URL("../../frontend/", import.meta.url));
const frontendAsset = /^\/frontend\/((?:[a-z0-9-]+\/)*[a-z0-9.-]+\.(js|css|svg))$/;

function json(response: ServerResponse, status: number, data: unknown) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

async function serveFrontend(pathname: string, root: string, response: ServerResponse) {
  const asset = frontendAsset.exec(pathname);
  const name = pathname === "/" ? "index.html" : asset?.[1];
  if (!name) return false;
  const file = await realpath(path.join(root, name)).catch(() => null);
  if (!file || !inside(root, file)) {
    json(response, 404, { error: "Frontend file not found." });
    return true;
  }
  const type = !asset ? "text/html" : asset[2] === "svg" ? "image/svg+xml" : asset[2] === "css" ? "text/css" : "text/javascript";
  const content = await readFile(file);
  response.writeHead(200, { "Content-Type": `${type}; charset=utf-8` }).end(content);
  return true;
}

async function projectPath(request: IncomingMessage): Promise<unknown> {
  if (request.headers["content-type"]?.split(";", 1)[0] !== "application/json") {
    throw new Error("Send the project path as JSON.");
  }
  const limit = 16 * 1024;
  if (Number(request.headers["content-length"]) > limit) throw new Error("The project path is too long.");
  let body = "";
  request.setEncoding("utf8");
  for await (const chunk of request) {
    body += chunk;
    if (body.length > limit) throw new Error("The project path is too long.");
  }
  const payload: unknown = JSON.parse(body);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Send the project path as JSON.");
  }
  return "path" in payload ? payload.path : undefined;
}

function serveMedia(request: IncomingMessage, response: ServerResponse, media: { file: string; type: string; size: number }) {
  const headers: Record<string, string | number> = { "Content-Type": media.type, "Accept-Ranges": "bytes" };
  let start = 0;
  let end = media.size - 1;
  if (request.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
    if (match?.[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(Number(match[2]), end);
    } else if (match?.[2]) {
      start = Math.max(0, media.size - Number(match[2]));
    }
    if (!match || (!match[1] && !match[2]) || start > end) {
      response.writeHead(416, { "Content-Range": `bytes */${media.size}` }).end();
      return;
    }
    headers["Content-Range"] = `bytes ${start}-${end}/${media.size}`;
  }
  response.writeHead(request.headers.range ? 206 : 200, { ...headers, "Content-Length": end - start + 1 });
  if (request.method === "HEAD" || media.size === 0) {
    response.end();
    return;
  }
  const stream = createReadStream(media.file, { start, end });
  stream.on("error", () => response.destroy());
  response.on("close", () => stream.destroy());
  stream.pipe(response);
}

export async function startStudio(options: StudioOptions) {
  const publicRoot = await realpath(frontendRoot);
  function workspace(project: Project, manifest: string) {
    return { project, manifest, playtest: new Playtest({ ...options, projectFile: manifest, projectId: project.id }) };
  }

  const initial = await locateManifest(options.projectFile);
  let current = workspace(await inspectProject(options.python, initial), initial);
  let recent: RecentProject[] = [{ title: current.project.title, manifest: initial }];
  let revision = 0;
  let opening = false;
  let saving = false;
  let origin = "";
  const view = (): StudioProject => ({ project: current.project, manifest: current.manifest, recent, engine: options.engine, revision });
  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    const expectedHost = origin.slice("http://".length);
    if (request.headers.host !== expectedHost || (request.headers.origin && request.headers.origin !== origin)) {
      json(response, 403, { error: "Open the studio using its printed local URL." });
      return;
    }
    const [pathname = "/", query = ""] = (request.url ?? "/").split("?", 2);
    const method = request.method;
    if (method === "POST" && request.headers.origin !== origin) {
      json(response, 403, { error: "This request must originate from the studio." });
      return;
    }
    try {
      if (method === "GET" && await serveFrontend(pathname, publicRoot, response)) return;
      if (method === "GET" && pathname === "/api/project") {
        const active = current;
        const inspectedRevision = revision;
        const refreshed = await inspectProject(options.python, active.manifest);
        if (active !== current || inspectedRevision !== revision || saving) {
          json(response, 200, view());
          return;
        }
        if (refreshed.id !== active.project.id || refreshed.root !== active.project.root) {
          json(response, 409, { error: "The project identity changed. Relaunch the studio to open it." });
          return;
        }
        active.project = refreshed;
        recent = recent.map(item => item.manifest === active.manifest ? { ...item, title: refreshed.title } : item);
        json(response, 200, view());
        return;
      }
      if (method === "POST" && pathname === "/api/project/folders") {
        try {
          const input = await projectPath(request);
          const folder = input === undefined ? path.dirname(current.project.root) : localPath(input);
          json(response, 200, await browseProjectFolders(folder));
        } catch (error) {
          json(response, 400, { error: error instanceof Error ? error.message : "Could not browse this folder." });
        }
        return;
      }
      if (method === "POST" && pathname === "/api/project/open") {
        if (saving || opening || current.playtest.isBusy()) {
          json(response, 409, { error: opening ? "Wait for the current project to open." : "Stop the current playtest before opening a project." });
          return;
        }
        opening = true;
        try {
          const manifest = await locateManifest(localPath(await projectPath(request)));
          const project = await inspectProject(options.python, manifest);
          if (manifest !== current.manifest || project.id !== current.project.id || project.root !== current.project.root) {
            await current.playtest.close();
            current = workspace(project, manifest);
            revision++;
          } else {
            current.project = project;
          }
          recent = [{ title: project.title, manifest }, ...recent.filter(item => item.manifest !== manifest)].slice(0, 6);
          json(response, 200, view());
        } catch (error) {
          const failure = error as Error & { code?: string };
          json(response, 400, { error: failure.code === "ENOENT" ? "That path does not contain a project manifest." : failure.message });
        } finally {
          opening = false;
        }
        return;
      }
      if ((pathname === "/api/animations" || pathname === "/api/palettes") && (method === "GET" || method === "POST")) {
        if (saving || opening || request.headers["x-studio-project"] !== String(revision)) {
          json(response, 409, { error: "Project busy or changed. Refresh before retrying." });
          return;
        }
        const writing = method === "POST";
        if (writing) saving = true;
        try {
          if (pathname === "/api/palettes") {
            json(response, 200, await projectPalettes(current.project.root, writing ? request : undefined));
            return;
          }
          const id = new URLSearchParams(query).get("asset") ?? "";
          const edit = writing ? { clip: await readClipUpload(request), token: String(request.headers["x-clip-version"] ?? "") } : undefined;
          json(response, 200, await projectClips(current.project, id, edit));
        } catch (error) {
          json(response, 400, { error: error instanceof Error ? error.message : "Could not access project clips." });
        } finally {
          if (writing) saving = false;
        }
        return;
      }
      if (method === "POST" && (pathname === "/api/paint/save" || pathname === "/api/paint/sheet")) {
        if (saving || opening || request.headers["x-studio-project"] !== String(revision) || ["building", "starting", "stopping"].includes(current.playtest.status().phase)) {
          json(response, 409, { error: "Wait for the current save or build, then refresh the project before saving." });
          return;
        }
        saving = true;
        try {
          const { source, id, layout } = await readPaintUpload(request);
          const save = () => savePaint(options.python, current.manifest, source);
          if (layout) await saveSheet(current.project, id, layout, save);
          else await save();
          current.project = await inspectProject(options.python, current.manifest);
          revision++;
          json(response, 200, view());
        } catch (error) { json(response, 400, { error: (error as Error).message }); }
        finally { saving = false; }
        return;
      }
      if (method === "GET" && pathname.startsWith("/api/artwork/")) {
        const active = current, openedRevision = revision;
        if (new URLSearchParams(query).get("project") !== String(revision)) {
          json(response, 409, { error: "The active project changed. Refresh the studio." }); return;
        }
        const asset = active.project.assets.find(item => item.id === decodeURIComponent(pathname.slice("/api/artwork/".length)));
        const content = asset && await readLayeredArtwork(active.project, asset);
        if (revision !== openedRevision) json(response, 409, { error: "The active project changed." });
        else if (content) response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }).end(content);
        else json(response, 404, { error: "This asset has no layered artwork." });
        return;
      }
      if ((method === "GET" || method === "HEAD") && pathname.startsWith("/api/media/")) {
        const openedRevision = revision;
        const requestedRevision = new URLSearchParams(query).get("project");
        if (requestedRevision !== null && requestedRevision !== String(revision)) {
          json(response, 409, { error: "The active project changed. Refresh the studio." });
          return;
        }
        const id = decodeURIComponent(pathname.slice("/api/media/".length));
        const project = current.project;
        const asset = project.assets.find(entry => entry.id === id);
        const media = asset && await resolveMedia(project, asset);
        if (openedRevision !== revision) json(response, 409, { error: "The active project changed. Refresh the studio." });
        else if (media) serveMedia(request, response, media);
        else json(response, 404, { error: "The registered source is unavailable." });
        return;
      }
      if (method === "GET" && pathname === "/api/playtest") {
        json(response, 200, current.playtest.status());
        return;
      }
      const action = /^\/api\/playtest\/(play|stop|restart|clean)$/.exec(pathname)?.[1] as PlaytestAction | undefined;
      if (method === "POST" && action) {
        const requestedRevision = request.headers["x-studio-project"];
        if (saving || opening || (requestedRevision !== undefined && requestedRevision !== String(revision))) {
          json(response, 409, { error: "The active project is changing. Refresh the studio before starting a playtest." });
          return;
        }
        const { playtest } = current;
        const error = playtest.act(action);
        if (error) json(response, 409, { error });
        else json(response, 202, playtest.status());
        return;
      }
      json(response, 404, { error: "This studio route does not exist." });
    } catch (error) {
      json(response, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, host, () => {
      const address = server.address();
      if (!address || typeof address === "string") return reject(new Error("Could not find the studio port."));
      origin = `http://${host}:${address.port}`;
      server.off("error", reject);
      resolve();
    });
  });
  return {
    url: origin,
    async close() {
      try {
        await new Promise<void>((resolve, reject) => {
          server.close(error => error ? reject(error) : resolve());
        });
      } finally {
        await current.playtest.close();
      }
    },
  };
}
