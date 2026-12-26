import { createIcon } from "../components/ui-icon/ui-icon.component.js";

const toolDescriptions: Record<string, string> = {
  "pixel-art": "The pixel art workspace will let you draw sprites and tiles for the active project.",
  world: "The world builder will let you paint tilemaps and place entities in scenes.",
  dialogue: "The storyboard will let you write dialogue, connect choices, and preview branches.",
  music: "The music workspace will let you compose and preview Doeville scores.",
  lua: "The Lua workspace will let you edit project scripts with local suggestions.",
  ai: "The AI workspace will let you request and review a bounded Lua suggestion.",
};

export function navigate(view: string) {
  window.location.hash = view;
}

export function startNavigation(onView: (view: string) => void) {
  const drawer = document.querySelector<HTMLElement>("#studio-drawer")!;
  const toggle = document.querySelector<HTMLButtonElement>("#drawer-toggle")!;
  for (const slot of drawer.querySelectorAll<HTMLElement>("[data-icon]")) {
    slot.replaceChildren(createIcon(slot.dataset.icon!));
  }
  const links = drawer.querySelectorAll<HTMLAnchorElement>("a[data-view]");
  const sections = document.querySelectorAll<HTMLElement>(".workspace");
  const narrow = window.matchMedia("(max-width: 760px)");
  let previous = "";

  function setDrawer(open: boolean) {
    drawer.toggleAttribute("data-collapsed", !open);
    toggle.setAttribute("aria-expanded", String(open));
    const label = open ? "Minimize navigation" : "Expand navigation";
    toggle.setAttribute("aria-label", label);
    toggle.title = label;
  }

  function showView(focusHeading = false) {
    const requested = window.location.hash.slice(1);
    const link = Array.from(links).find(entry => entry.dataset.view === requested);
    const view = link?.dataset.view ?? "dashboard";
    const tool = link?.dataset.tool;
    const visible = `view-${tool ? "tool" : view}`;
    for (const section of sections) section.hidden = section.id !== visible;
    for (const entry of links) {
      if (entry.dataset.view === view) entry.setAttribute("aria-current", "page");
      else entry.removeAttribute("aria-current");
    }
    if (tool) {
      document.getElementById("tool-title")!.textContent = tool;
      document.getElementById("tool-description")!.textContent = toolDescriptions[view] ?? "This tool is planned for a later milestone.";
    }
    if (view === previous) return;
    previous = view;
    if (narrow.matches) setDrawer(false);
    if (focusHeading) {
      const heading = document.getElementById(visible)?.querySelector<HTMLElement>("h1");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus();
      }
    }
    onView(view);
  }

  setDrawer(!narrow.matches);
  toggle.addEventListener("click", () => setDrawer(drawer.hasAttribute("data-collapsed")));
  drawer.addEventListener("click", event => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[data-view]");
    if (narrow.matches && !drawer.hasAttribute("data-collapsed") && link?.dataset.view === previous) {
      setDrawer(false);
      toggle.focus();
    }
  });
  document.addEventListener("keydown", event => {
    if (event.target instanceof Element && event.target.closest("dialog[open]")) return;
    if (event.key === "Escape" && narrow.matches && !drawer.hasAttribute("data-collapsed")) {
      setDrawer(false);
      toggle.focus();
    }
  });
  narrow.addEventListener("change", () => setDrawer(!narrow.matches));
  window.addEventListener("hashchange", () => showView(true));
  showView();
}
