import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { access, cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import type { Readable } from "node:stream";
import path from "node:path";
import type { PlaytestAction, PlaytestStatus } from "../../shared/contracts.js";
import { engineLogs } from "./engine-logs.js";
import { executableSuffix, inside, projectTool, repoRoot } from "./project.js";

interface PlaytestOptions {
  python: string;
  engine: string | null;
  projectFile: string;
  projectId: string;
  workRoot: string;
}

export class Playtest {
  private phase: PlaytestStatus["phase"] = "idle";
  private message = "Ready to build the project.";
  private logs: string[] = [];
  private session?: string;
  private snapshot?: string;
  private runtime?: string;
  private child?: ChildProcess;
  private childSource?: "Build" | "Engine";
  private childDone?: Promise<unknown>;
  private gameDone?: Promise<unknown>;
  private operation?: Promise<void>;
  private closing = false;

  constructor(private readonly options: PlaytestOptions) {
    if (!options.engine) this.message = "Choose an installed engine with --engine to start a playtest.";
  }

  status(): PlaytestStatus {
    return {
      phase: this.phase, message: this.message, hasBuild: Boolean(this.snapshot),
      canStop: this.childSource === "Engine" && (this.phase === "starting" || this.phase === "running"),
      runtime: this.runtime ?? null, logs: [...this.logs],
    };
  }

  isBusy() {
    return Boolean(this.operation || this.child || this.gameDone);
  }

  act(action: PlaytestAction): string | null {
    if (this.closing) return "The studio is closing.";
    if (action === "stop") {
      if (!this.status().canStop || !this.child) return "There is no running game to stop.";
      const game = this.child;
      this.setPhase("stopping", "Stopping the native game…");
      game.kill();
      return null;
    }
    if (this.isBusy()) return "Stop the current playtest before starting another.";
    if (action === "play" && !this.options.engine) return "Choose an installed engine with --engine.";
    if (action !== "play" && !this.snapshot) return "Play the project once before restarting or starting clean.";

    this.setPhase(action === "play" ? "building" : "starting", action === "play" ?
      "Building the project with the Doeville exporter…" : "Starting the native game…");
    this.operation = this.start(action).catch((error: unknown) => {
      if (this.closing) return;
      const message = error instanceof Error ? error.message : String(error);
      this.append("Studio", message);
      this.setPhase("failed", message);
    }).finally(() => { this.operation = undefined; });
    return null;
  }

  async close() {
    this.closing = true;
    this.child?.kill();
    await this.operation;
    await this.childDone;
    await this.gameDone;
    if (this.session) await this.discard(this.session, this.options.workRoot);
  }

  private setPhase(phase: PlaytestStatus["phase"], message: string) {
    this.phase = phase;
    this.message = message;
  }

  private append(source: string, line: string) {
    this.logs.push(`[${source}] ${line.trimEnd().slice(0, 1_600)}`);
    if (this.logs.length > 160) this.logs.shift();
    if (this.phase === "starting" && source === "Engine" && line.includes("Game Engine has been initialized successfully.")) {
      this.setPhase("running", "Doeville X initialized and is running.");
    }
  }

  private logStream(stream: Readable, source: string) {
    stream.setEncoding("utf8");
    let pending = "";
    const appendLine = (line: string) => {
      // The native logger also copies these lines to stdout. The file tail is
      // the authoritative stream since stdout may buffer them when piped.
      if (line && !(source === "Engine stdout" && /^\[(INFO|WARNING|ERROR|LUA)\]/.test(line))) this.append(source, line);
    };
    stream.on("data", (chunk: string) => {
      const lines = (pending + chunk).split(/\r?\n/);
      pending = (lines.pop() ?? "").slice(-1_600);
      for (const line of lines) appendLine(line);
    });
    stream.on("end", () => appendLine(pending));
  }

  private launchProcess(executable: string, args: string[], cwd: string, source: "Build" | "Engine") {
    // Windows' hidden startup mode can also hide SDL's first game window.
    const windowsHide = source === "Build" || process.env.SDL_VIDEODRIVER === "dummy";
    const child = spawn(executable, args, { cwd, windowsHide, stdio: ["ignore", "pipe", "pipe"] });
    this.child = child;
    this.childSource = source;
    this.logStream(child.stdout, source === "Engine" ? "Engine stdout" : source);
    this.logStream(child.stderr, `${source} stderr`);
    let failure: Error | undefined;
    const started = new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.on("error", (error) => {
        failure = error;
        reject(error);
      });
    });
    const done = new Promise<{ code: number | null; signal: NodeJS.Signals | null; failure?: Error }>((resolve) => {
      child.once("close", (code, signal) => {
        this.child = undefined;
        this.childSource = undefined;
        resolve({ code, signal, failure });
      });
    });
    this.childDone = done;
    return { started, done };
  }

  private async discard(directory: string | undefined, parent = this.session) {
    if (!directory || !parent) return;
    try {
      const [root, target] = await Promise.all([realpath(parent), realpath(directory)]);
      if (inside(root, target) && target === path.resolve(directory)) {
        await rm(target, { recursive: true, force: true, maxRetries: 2 });
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.append("Studio", `Could not clean a test directory: ${error}`);
    }
  }

  private async start(action: Exclude<PlaytestAction, "stop">) {
    if (!this.session) {
      await mkdir(this.options.workRoot, { recursive: true });
      const workRoot = await realpath(this.options.workRoot);
      this.session = await mkdtemp(path.join(workRoot, "session-"));
    }
    const bin = `${this.options.projectId}${executableSuffix}`;
    const oldSnapshot = this.snapshot;
    const oldRuntime = this.runtime;
    let snapshot = oldSnapshot;
    let runtime = oldRuntime;
    let stopLogs: Awaited<ReturnType<typeof engineLogs>> | undefined;
    try {
      if (this.closing) return;
      if (action === "play") {
        snapshot = await mkdtemp(path.join(this.session, "build-"));
        if (this.closing) return;
        this.append("Studio", "Building the current project files.");
        const build = this.launchProcess(this.options.python, [
          "-B", projectTool, "build", this.options.projectFile,
          "--engine", this.options.engine!, "--output", path.join(snapshot, "game"),
        ], repoRoot, "Build");
        await build.started;
        const result = await build.done;
        if (result.code !== 0) throw new Error(`Build failed (${result.signal ?? result.code}). See the output below.`);
        await access(path.join(snapshot, "game", bin));
      }
      if (this.closing) return;
      if (!snapshot) throw new Error("Build the project before starting a playtest.");
      this.setPhase("starting", "Starting the native game…");
      if (action !== "restart") {
        runtime = await mkdtemp(path.join(this.session, "run-"));
        await cp(path.join(snapshot, "game"), runtime, { recursive: true });
      }
      if (this.closing) return;
      if (!runtime) throw new Error("There is no previous playtest to restart.");
      const launcher = path.join(runtime, bin);
      stopLogs = await engineLogs(runtime, (source, line) => this.append(source, line));
      if (this.closing) {
        await stopLogs(false);
        return;
      }
      this.append("Studio", `Launching ${launcher}`);
      const game = this.launchProcess(launcher, ["--runtime-dir", runtime, "--no-error-dialog"], runtime, "Engine");
      await game.started;

      this.snapshot = snapshot;
      this.runtime = runtime;
      const finishLogs = stopLogs;
      this.gameDone = game.done.then(async ({ code, signal, failure }) => {
        await finishLogs(!this.closing);
        if (this.closing) return;
        const stopped = this.phase === "stopping";
        const ready = this.phase === "running";
        const message = stopped ? "Playtest stopped." : ready && code === 0 ? "Game exited normally." :
          `Game exited (${failure?.message ?? signal ?? code})${ready ? "" : " before the engine initialized"}. See the output below.`;
        this.append("Studio", message);
        this.setPhase(stopped || (ready && code === 0) ? "stopped" : "failed", message);
      }).finally(() => { this.gameDone = undefined; });
      if (oldSnapshot !== snapshot) await this.discard(oldSnapshot);
      if (oldRuntime !== runtime) await this.discard(oldRuntime);
    } catch (error) {
      await this.childDone;
      await stopLogs?.(true);
      if (snapshot !== oldSnapshot) await this.discard(snapshot);
      if (runtime !== oldRuntime) await this.discard(runtime);
      throw error;
    }
  }
}
