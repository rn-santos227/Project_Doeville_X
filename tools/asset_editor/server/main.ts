import path from "node:path";
import { parseArgs } from "node:util";
import { findEngine, repoRoot } from "./services/project.js";
import { startStudio } from "./api/studio.js";

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      engine: { type: "string" },
      python: { type: "string", default: process.platform === "win32" ? "python" : "python3" },
      port: { type: "string", default: "0" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log("Usage: node dist/server/main.js [project directory or project.json] [--engine PATH] [--python PATH] [--port PORT]");
    return;
  }
  if (positionals.length > 1) throw new Error("Open one project directory or project.json at a time.");
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || !Number.isInteger(port) || port > 65535) throw new Error("--port must be 0–65535.");
  const engine = await findEngine(values.engine);
  if (values.engine && !engine) throw new Error(`Engine executable is missing or cannot be run: ${values.engine}`);
  const studio = await startStudio({
    engine, port, python: values.python,
    projectFile: path.resolve(positionals[0] ?? path.join(repoRoot, "projects", "starter")),
    workRoot: path.join(repoRoot, "build", "studio"),
  });
  console.log(`Doeville Studio at ${studio.url}`);
  if (!engine) console.log("Asset browsing is ready. Supply --engine PATH to enable native playtesting.");
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    await studio.close();
  };
  process.on("SIGINT", () => void stop().catch(fail));
  process.on("SIGTERM", () => void stop().catch(fail));
}

function fail(error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

void main().catch(fail);
