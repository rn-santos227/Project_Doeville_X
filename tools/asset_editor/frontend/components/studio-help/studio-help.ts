import { createButton } from "../ui-button/ui-button.component.js";
import { createIcon, setButtonIcon } from "../ui-icon/ui-icon.component.js";
import { createModal } from "../ui-modal/ui-modal.component.js";
import { attachTooltip } from "../ui-tooltip/ui-tooltip.component.js";

export function mountStudioHelp() {
  const trigger = document.querySelector<HTMLButtonElement>("#studio-help-open")!;
  setButtonIcon(trigger, "circle-help", "Studio Help");
  attachTooltip(trigger, "Search documentation and keyboard shortcuts (F1)");
  trigger.setAttribute("aria-keyshortcuts", "F1");
  const modal = createModal({
    id: "studio-help", title: "Studio Help",
    content: document.querySelector<HTMLTemplateElement>("#studio-help-content")!
  });
  const dialog = modal.element;
  const search = dialog.querySelector("input")!;
  const status = dialog.querySelector<HTMLElement>("[role=status]")!;
  const reader = dialog.querySelector<HTMLElement>(".docs-reader")!;
  const empty = reader.querySelector<HTMLElement>(":scope > p")!;
  const nav = dialog.querySelector("nav")!;
  const sections = [...reader.querySelectorAll("section")];
  const topics = sections.flatMap(section => {
    const label = section.querySelector("h4")!.textContent!;
    const group = document.createElement("div");
    const heading = document.createElement("h4");
    heading.append(createIcon(section.dataset.symbol!), label);
    group.append(heading);
    nav.append(group);
    return [...section.querySelectorAll("article")].map(article => {
      const link = createButton({ variant: "quiet", size: "small" });
      link.textContent = article.querySelector("h3")!.textContent;
      group.append(link);
      link.onclick = () => show(article);
      const text = (label + " " + article.textContent).toLowerCase();
      return { section, group, link, article, text };
    });
  });

  function show(current?: HTMLElement) {
    for (const mark of reader.querySelectorAll("mark")) {
      const parent = mark.parentNode!;
      mark.replaceWith(mark.textContent!);
      parent.normalize();
    }
    empty.hidden = !!current;
    for (const section of sections) section.hidden = !current || !section.contains(current);
    for (const { article, link } of topics) {
      article.hidden = article !== current;
      if (article === current) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    reader.scrollTop = 0;
    if (!current || !search.value.trim()) return;
    const words = search.value.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const pattern = new RegExp("(" + words.join("|") + ")", "gi");
    const walker = document.createTreeWalker(current, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode as Text);
    for (const node of nodes) {
      const parts = node.data.split(pattern);
      if (parts.length < 2) continue;
      node.replaceWith(...parts.map((part, i) => {
        if (!(i % 2)) return part;
        const mark = document.createElement("mark");
        mark.textContent = part;
        return mark;
      }));
    }
    current.querySelector("mark")?.scrollIntoView({ block: "nearest" });
  }

  function filter() {
    const query = search.value.trim().toLowerCase();
    const terms = query.split(/\s+/);
    const matches = topics.filter(topic => {
      topic.link.hidden = !terms.every(term => topic.text.includes(term));
      return !topic.link.hidden;
    });
    for (const { group } of topics) group.hidden = !group.querySelector("button:not([hidden])");
    const preferred = matches.find(t => t.section.dataset.viewId === location.hash.slice(1));
    const first = query ? matches[0] : preferred ?? matches[0];
    show(first?.article);
    status.textContent = matches.length + (matches.length === 1 ? " topic" : " topics");
    nav.scrollTop = 0;
    first?.link.scrollIntoView({ block: "nearest" });
  }
  function open() {
    if (document.querySelector("dialog[open]")) return;
    search.value = "";
    modal.open(trigger);
    filter();
    search.focus();
  }
  trigger.onclick = open;
  search.oninput = filter;
  document.addEventListener("keydown", event => {
    if (event.key !== "F1") return;
    event.preventDefault();
    if (dialog.open) search.select();
    else open();
  });
  window.addEventListener("hashchange", () => modal.close());
}
