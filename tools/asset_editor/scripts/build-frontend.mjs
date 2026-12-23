import { readFile, writeFile } from "node:fs/promises";

const source = new URL("../frontend/", import.meta.url);
const partial = /^([ \t]*)<!-- include:((?:[a-z0-9-]+\/)*[a-z0-9.-]+\.html) -->[ \t]*$/gm;

async function assemble(file, parents = []) {
  if (parents.includes(file)) throw new Error(`Circular frontend template include: ${[...parents, file].join(" → ")}`);
  const html = (await readFile(new URL(file, source), "utf8")).replaceAll("\r\n", "\n");
  const parts = [];
  let offset = 0;
  for (const match of html.matchAll(partial)) {
    const [marker, indent, child] = match;
    const fragment = await assemble(child, [...parents, file]);
    parts.push(html.slice(offset, match.index), fragment.split("\n").map(line => line ? indent + line : "").join("\n"));
    offset = match.index + marker.length;
  }
  parts.push(html.slice(offset));
  return parts.join("").trimEnd();
}

await writeFile(new URL("../dist/frontend/index.html", import.meta.url), `${await assemble("index.html")}\n`);
