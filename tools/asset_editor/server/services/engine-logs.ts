import { open, stat } from "node:fs/promises";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";

const readLimit = 64 * 1024;

export async function engineLogs(runtime: string, append: (source: string, line: string) => void) {
  const files = await Promise.all([
    { name: "logs.txt", label: "Engine" }, { name: "lua_logs.txt", label: "Lua" },
  ].map(async ({ name, label }) => {
    const file = path.join(runtime, "resources", "logs", name);
    // A restart appends to the same log files. Begin at their pre-launch ends.
    let offset = await stat(file).then(info => info.size, () => 0);
    let decoder = new StringDecoder("utf8");
    let pending = "";
    async function read() {
      const handle = await open(file, "r").catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (!handle) return;
      try {
        const { size } = await handle.stat();
        if (size < offset) {
          offset = 0;
          pending = "";
          decoder = new StringDecoder("utf8");
        }
        if (size === offset) return;
        const buffer = Buffer.alloc(Math.min(readLimit, size - offset));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
        offset += bytesRead;
        const lines = (pending + decoder.write(buffer.subarray(0, bytesRead))).split(/\r?\n/);
        pending = (lines.pop() ?? "").slice(-1_600);
        for (const line of lines) if (line) append(label, line);
      } finally {
        await handle.close();
      }
    }
    return { read };
  }));

  let reading: Promise<void> | undefined;
  let reportedError = false;
  const poll = () => reading ??= Promise.all(files.map(file => file.read())).then(() => {}, error => {
    if (!reportedError) append("Studio", `Could not read the engine logs: ${error.message}`);
    reportedError = true;
  }).finally(() => { reading = undefined; });
  const timer = setInterval(() => void poll(), 300);
  timer.unref();
  return async (flush: boolean) => {
    clearInterval(timer);
    await reading;
    if (flush) await poll();
  };
}
