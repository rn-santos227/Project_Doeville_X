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

const page = await assemble("index.html");

// Only selected Lucide SVGs are shipped, with their license. No browser icon runtime.
const iconRoot = new URL("../node_modules/lucide-static/", import.meta.url);
const names = JSON.parse(await readFile(new URL("./icon-names.json", import.meta.url), "utf8"));
for (const [, icon] of page.matchAll(/data-icon="([a-z0-9-]+)"/g)) {
  if (!names.includes(icon)) names.push(icon);
}
const license = await readFile(new URL("LICENSE", iconRoot), "utf8");
const symbols = await Promise.all(names.map(async name => {
  const svg = await readFile(new URL(`icons/${name}.svg`, iconRoot), "utf8");
  const body = /<svg\b[^>]*>([\s\S]*?)<\/svg>/.exec(svg)?.[1];
  if (!body) throw new Error(`Invalid icon: ${name}`);
  return `<symbol id="${name}" viewBox="0 0 24 24">${body}</symbol>`;
}));
const sprite = `<!-- ${license} -->\n<svg xmlns="http://www.w3.org/2000/svg" class="ui-icon-sprite" width="0" height="0" aria-hidden="true">${symbols.join("")}</svg>`;
await writeFile(new URL("../dist/frontend/index.html", import.meta.url), `${page.replace("</body>", `${sprite}\n</body>`)}\n`);
