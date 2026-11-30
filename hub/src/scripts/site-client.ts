import {installAcademicFigures} from './academic-reader.js';
installAcademicFigures();
const base = import.meta.env.BASE_URL;
const toast = (message: string) => {
  const el = document.querySelector("#toast");
  if (el) {
    el.textContent = message;
    el.classList.add("visible");
    setTimeout(() => el.classList.remove("visible"), 2500);
  }
};
const themeToggle = document.querySelector<HTMLButtonElement>(".theme-toggle");
const updateThemeLabel = () => {
  if (!themeToggle) return;
  const dark = document.documentElement.dataset.theme === "dark";
  themeToggle.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
};
updateThemeLabel();
themeToggle?.addEventListener("click", () => {
  const next =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("zh-theme", next);
  } catch {}
  updateThemeLabel();
  document.dispatchEvent(new Event("themechange"));
});
const menuToggle = document.querySelector<HTMLButtonElement>(".menu-toggle");
const mainNav = document.querySelector<HTMLElement>("#main-nav");
const closeMenu = (restoreFocus = false) => {
  if (!menuToggle || !mainNav) return;
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.setAttribute("aria-label", "Open navigation");
  mainNav.classList.remove("open");
  if (restoreFocus) menuToggle.focus();
};
menuToggle?.addEventListener("click", (event) => {
  const button = event.currentTarget as HTMLButtonElement;
  const open = button.getAttribute("aria-expanded") !== "true";
  button.setAttribute("aria-expanded", String(open));
  button.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  mainNav?.classList.toggle("open", open);
  if (open) mainNav?.querySelector<HTMLElement>("a")?.focus();
});
mainNav?.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => closeMenu()));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuToggle?.getAttribute("aria-expanded") === "true") {
    event.preventDefault();
    closeMenu(true);
  }
});
document.addEventListener("pointerdown", (event) => {
  if (menuToggle?.getAttribute("aria-expanded") !== "true") return;
  const target = event.target as Node;
  if (!mainNav?.contains(target) && !menuToggle.contains(target)) closeMenu();
});
window.addEventListener("resize", () => {
  if (window.innerWidth > 850) closeMenu();
}, { passive: true });
const dialog = document.querySelector("#search-dialog") as HTMLDialogElement;
let searchLoaded = false;
let searchTrigger: HTMLButtonElement | null = null;
const escapeSearchMeta = (value: unknown) => String(value ?? "").replace(/[&<>\"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char] || char));
function decorateSearchResult(result: {meta?: Record<string, unknown>; excerpt?: string}) {
  const meta = result?.meta || {};
  if (result.excerpt?.includes('global-search-meta')) return result;
  const details = [
    meta.type && `Type: ${meta.type}`,
    (meta.updated || meta.date) && `Updated: ${meta.updated || meta.date}`,
    meta.related && `Related: ${meta.related}`,
  ].filter(Boolean).map(escapeSearchMeta);
  if (details.length) result.excerpt = `<span class="global-search-meta">${details.join(" · ")}</span><br>${result.excerpt || ""}`;
  return result;
}
function updateSearchQuery(value: string) {
  const next = new URL(location.href);
  if (value.trim()) next.searchParams.set("q", value.trim());
  else next.searchParams.delete("q");
  history.replaceState(null, "", `${next.pathname}${next.search}${next.hash}`);
}
async function openSearch(event?: Event) {
  searchTrigger = event?.currentTarget instanceof HTMLButtonElement
    ? event.currentTarget
    : document.querySelector<HTMLButtonElement>("[data-search-open]");
  dialog?.showModal();
  searchTrigger?.setAttribute("aria-expanded", "true");
  if(dialog&&!dialog.querySelector('[data-library-search-command]')){
    const command=document.createElement('a');
    command.href=`${base.replace(/\/$/,'')}/files/?focus=search`;
    command.textContent='Search Files ↗';
    command.dataset.librarySearchCommand='';
    command.style.cssText='display:inline-flex;margin:0 0 1rem;color:var(--accent);font-size:.9rem';
    document.querySelector('#global-search')?.before(command);
  }
  if (searchLoaded) {
    dialog?.querySelector<HTMLInputElement>(".pagefind-ui__search-input")?.focus();
    return;
  }
  try {
    if (import.meta.env.DEV) {
      document.querySelector("#search-hint")!.textContent =
        "Full-text search uses the last production build. Run npm run build first, then npm run preview to include new content.";
    }
    const moduleUrl = `${base}pagefind/pagefind-ui.js`;
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = `${base}pagefind/pagefind-ui.css`;
    document.head.append(style);
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = moduleUrl;
      s.onload = () => resolve();
      s.onerror = reject;
      document.head.append(s);
    });
    const PF = (window as any).PagefindUI;
    new PF({
      element: "#global-search",
      // Keep a stable source language so the shared switch can restore every
      // label even when search is first opened while the page is Chinese.
      translations: {
        placeholder: "Search", clear_search: "Clear", load_more: "Load more results",
        search_label: "Search this site", filters_label: "Filters",
        zero_results: "No results for [SEARCH_TERM]", many_results: "[COUNT] results for [SEARCH_TERM]",
        one_result: "[COUNT] result for [SEARCH_TERM]", total_zero_results: "No results",
        total_one_result: "[COUNT] result", total_many_results: "[COUNT] results",
        alt_search: "No results for [SEARCH_TERM]. Showing results for [DIFFERENT_TERM] instead",
        search_suggestion: "No results for [SEARCH_TERM]. Try one of the following searches:",
        searching: "Searching for [SEARCH_TERM]...", results_label: "Search results",
        keyboard_navigate: "navigate", keyboard_select: "select", keyboard_clear: "clear",
        keyboard_close: "close", keyboard_search: "search", error_search: "Search failed",
        filter_selected_one: "[COUNT] selected", filter_selected_many: "[COUNT] selected",
        input_hint: "Results will appear as you type", loading: "Loading",
      },
      showSubResults: true,
      showImages: false,
      processResult: decorateSearchResult,
      baseUrl: base,
      bundlePath: `${base}pagefind/`,
    });
    searchLoaded = true;
    const input = document.querySelector<HTMLInputElement>(".pagefind-ui__search-input");
    const query = new URL(location.href).searchParams.get("q") || "";
    if (input && query) {
      input.value = query;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    input?.addEventListener("input", () => updateSearchQuery(input.value), { passive: true });
    input?.focus();
  } catch {
    document.querySelector("#search-hint")!.textContent =
      "The search index is not built yet. Run npm run build and npm run preview.";
  }
}
document
  .querySelectorAll("[data-search-open]")
  .forEach((el) => el.addEventListener("click", openSearch));
document
  .querySelector("[data-search-close]")
  ?.addEventListener("click", () => dialog.close());
dialog?.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});
dialog?.addEventListener("close", () => {
  searchTrigger?.setAttribute("aria-expanded", "false");
  searchTrigger?.focus();
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    openSearch();
  }
});
document.querySelectorAll<HTMLElement>("pre:not(.mermaid)").forEach((pre) => {
  const button = document.createElement("button");
  button.className = "copy-code";
  button.textContent = "Copy";
  button.setAttribute("aria-label", "Copy code");
  pre.append(button);
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(
        pre.querySelector("code")?.textContent || "",
      );
      toast("Code copied");
    } catch {
      toast("Clipboard unavailable");
    }
  });
});
document.querySelectorAll("[data-share]").forEach((button) =>
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast("Link copied");
    } catch {
      toast("Copy this page URL from your address bar");
    }
  }),
);
const archive = document.querySelector<HTMLElement>("[data-owner-archive]");
const archiveResults = archive?.querySelector<HTMLElement>("[data-cards]");
if (archive && archiveResults) configureArchive(archive, archiveResults);

function configureArchive(archive: HTMLElement, results: HTMLElement) {
  const filters = [...archive.querySelectorAll<HTMLSelectElement | HTMLInputElement>("[data-filter]")];
  const gridOrder = [...results.querySelectorAll<HTMLElement>(":scope > [data-card]")];
  const buttons = [...archive.querySelectorAll<HTMLButtonElement>("button[data-view]")];
  const counter = archive.querySelector("[data-result-count]");
  const empty = archive.querySelector<HTMLElement>("[data-empty]");
  const research = archive.dataset.ownerArchive === "research";
  const sortHint = archive.querySelector<HTMLElement>("[data-research-timeline-order]");
  const queryKey = (filter: HTMLInputElement | HTMLSelectElement) =>
    filter.dataset.filter === "title" ? "q" : filter.dataset.filter || "";
  const params = new URL(location.href).searchParams;
  for (const filter of filters) {
    const value = params.get(queryKey(filter));
    if (value !== null) filter.value = value;
  }

  function syncQuery(updateFilters: boolean) {
    const next = new URL(location.href);
    if (updateFilters) {
      for (const filter of filters) {
        const key = queryKey(filter);
        if (!key) continue;
        if (filter.value) next.searchParams.set(key, filter.value);
        else next.searchParams.delete(key);
      }
    }
    if (research) {
      if (results.dataset.layout === "timeline") next.searchParams.set("view", "timeline");
      else next.searchParams.delete("view");
    }
    history.replaceState(history.state, "", `${next.pathname}${next.search}${next.hash}`);
  }

  function setLayout(view: "grid" | "timeline") {
    if (results.dataset.layout === view) return;
    if (research) {
      const order = view === "timeline" ? [...gridOrder].sort((left, right) => {
        const a = left.dataset.researchStart || "";
        const b = right.dataset.researchStart || "";
        // ISO dates sort without locale conversion. Equal dates keep editorial order.
        return a < b ? 1 : a > b ? -1 : 0;
      }) : gridOrder;
      results.append(...order);
      if (sortHint) sortHint.hidden = view !== "timeline";
    }
    results.dataset.layout = view;
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }

  function filterCards() {
    let count = 0;
    for (const card of gridOrder) {
      const show = filters.every(filter => {
        const key = filter.dataset.filter!;
        const value = filter.value.toLowerCase();
        if (!value) return true;
        const text = (card.dataset[key] || "").toLowerCase();
        if (key === "title") return text.includes(value);
        if (key === "tags") return text.split("|").includes(value);
        return text === value;
      });
      card.hidden = !show;
      if (show) count++;
    }
    if (counter) counter.textContent = `${count} ${count === 1 ? "entry" : "entries"}`;
    if (empty) empty.hidden = count > 0;
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      setLayout(button.dataset.view === "timeline" ? "timeline" : "grid");
      if (research) syncQuery(false);
    });
  }
  const syncFilters = () => { filterCards(); syncQuery(true); };
  for (const filter of filters) {
    filter.addEventListener("input", syncFilters);
    filter.addEventListener("change", syncFilters);
  }
  if (research && params.get("view") === "timeline") setLayout("timeline");
  filterCards();
}
const diagrams = document.querySelectorAll<HTMLElement>("pre.mermaid");
if (diagrams.length) {
  import("mermaid")
    .then(async ({ default: mermaid }) => {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme:
          document.documentElement.dataset.theme === "dark"
            ? "dark"
            : "neutral",
      });
      await mermaid.run({ nodes: Array.from(diagrams) });
    })
    .catch(() =>
      toast("Diagram source is available; diagram rendering failed"),
    );
}
