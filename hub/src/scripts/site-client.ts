import {installAcademicFigures} from './academic-reader.js';
import { archiveScope, inArchiveScope, normalizeArchiveText, timelineOrder } from '../lib/archive';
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
const autoToggle = document.querySelector<HTMLButtonElement>("[data-theme-auto]");
const systemLight = matchMedia("(prefers-color-scheme: light)");
const updateThemeLabel = () => {
  if (!themeToggle) return;
  const dark = document.documentElement.dataset.theme === "dark";
  themeToggle.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  autoToggle?.setAttribute("aria-pressed", String(document.documentElement.hasAttribute("data-theme-auto")));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0b1424" : "#f3f7fb");
};
function selectTheme(next: "dark" | "light" | "auto") {
  document.documentElement.toggleAttribute("data-theme-auto", next === "auto");
  document.documentElement.dataset.theme = next === "auto" ? (systemLight.matches ? "light" : "dark") : next;
  try {
    localStorage.setItem("zh-theme", next);
  } catch {}
  updateThemeLabel();
  document.dispatchEvent(new Event("themechange"));
}
updateThemeLabel();
themeToggle?.addEventListener("click", () => selectTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
autoToggle?.addEventListener("click", () => selectTheme(
  autoToggle.getAttribute("aria-pressed") === "true" ? (systemLight.matches ? "light" : "dark") : "auto"
));
systemLight.addEventListener("change", () => {
  if (document.documentElement.hasAttribute("data-theme-auto")) selectTheme("auto");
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
  if (window.innerWidth > 960) closeMenu();
}, { passive: true });
const dialog = document.querySelector("#search-dialog") as HTMLDialogElement;
// Existing archive and library links own q. Elsewhere q still belongs to Pagefind.
const siteQueryKey = document.querySelector("[data-owner-archive], [data-file-library]") ? "siteQ" : "q";
let searchState: "idle" | "loading" | "ready" = "idle";
let searchTrigger: HTMLButtonElement | null = null;
const escapeSearchMeta = (value: unknown) => String(value ?? "").replace(/[&<>\"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char] || char));
function decorateSearchResult(result: {meta?: Record<string, unknown>; excerpt?: string}) {
  const meta = result?.meta || {};
  if (result.excerpt?.includes('global-search-meta')) return result;
  const details = [
    meta.catalog === "Demo" && "Demo",
    meta.type && `Type: ${meta.type}`,
    (meta.updated || meta.date) && `Updated: ${meta.updated || meta.date}`,
    meta.related && `Related: ${meta.related}`,
  ].filter(Boolean).map(escapeSearchMeta);
  if (details.length) result.excerpt = `<span class="global-search-meta">${details.join(" · ")}</span><br>${result.excerpt || ""}`;
  return result;
}
function updateQuery(values: Record<string, string>, replace = false) {
  const next = new URL(location.href);
  for (const [key, value] of Object.entries(values)) {
    if (next.searchParams.get(key) === (value || null)) continue;
    if (value) next.searchParams.set(key, value);
    else next.searchParams.delete(key);
  }
  if (next.href === location.href) return false;
  history[replace ? "replaceState" : "pushState"](history.state, "", next);
  return true;
}
function restoreSearch() {
  const input = dialog.querySelector<HTMLInputElement>(".pagefind-ui__search-input");
  const value = new URLSearchParams(location.search).get(siteQueryKey) || "";
  if (input && input.value !== value) {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  return input;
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
  if (searchState === "ready") {
    restoreSearch()?.focus();
    return;
  }
  if (searchState === "loading") return;
  searchState = "loading";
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
    searchState = "ready";
    const input = restoreSearch();
    input?.addEventListener("input", () => updateQuery({ [siteQueryKey]: input.value.trim() }, true));
    window.addEventListener("popstate", () => { if (dialog.open) restoreSearch(); });
    if (dialog.open) input?.focus();
  } catch {
    searchState = "idle";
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
  // Pagefind's own Clear button changes its internal value without an input event.
  if (e.target instanceof Element && e.target.closest(".pagefind-ui__search-clear")) {
    updateQuery({ [siteQueryKey]: "" }, true);
  }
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
  const search = archive.querySelector<HTMLInputElement>('[data-filter="title"]')!;
  const selects = [...archive.querySelectorAll<HTMLSelectElement>("select[data-filter]")];
  const gridOrder = [...results.querySelectorAll<HTMLElement>(":scope > [data-card]")];
  const buttons = [...archive.querySelectorAll<HTMLButtonElement>("button[data-view]")];
  const scopes = [...archive.querySelectorAll<HTMLButtonElement>("button[data-entry-scope]")];
  const counter = archive.querySelector("[data-result-count]")!;
  const included = archive.querySelector<HTMLElement>("[data-included-examples]")!;
  const empty = archive.querySelector<HTMLElement>("[data-empty]")!;
  const message = empty.querySelector("[data-empty-message]")!;
  const initialMessage = message.getAttribute("data-empty-message")!;
  const reset = archive.querySelector<HTMLButtonElement>("[data-archive-reset]")!;
  const sortHint = archive.querySelector<HTMLElement>("[data-research-timeline-order]");
  let editing = false;
  let lastCount = -1;

  function setLayout(view: string) {
    if (results.dataset.layout === view) return;
    results.append(...(view === "timeline" ? timelineOrder(gridOrder) : gridOrder));
    results.dataset.layout = view;
    if (sortHint) sortHint.hidden = view !== "timeline";
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.view === view));
  }

  function filterCards() {
    const query = normalizeArchiveText(search.value);
    const catalog = new URLSearchParams(location.search).get("catalog");
    const scope = archiveScope(catalog, query, archive.dataset.ownerInstalled === "true");
    for (const button of scopes) button.setAttribute("aria-pressed", String(button.dataset.entryScope === scope));
    const active = selects.filter(select => select.value);
    let count = 0;
    let examples = 0;
    for (const card of gridOrder) {
      const demo = card.dataset.archiveDemo === "true";
      const show = inArchiveScope(scope, demo) && (!query || card.dataset.archiveSearch!.includes(query)) && active.every(select => {
        const key = select.dataset.filter!;
        const value = card.dataset[key] || "";
        return key === "tags" ? value.split("|").includes(select.value) : value === select.value;
      });
      card.hidden = !show;
      if (show) count++;
      if (show && demo) examples++;
    }
    if (count !== lastCount) {
      counter.textContent = `${count} ${count === 1 ? "entry" : "entries"}`;
      lastCount = count;
    }
    included.hidden = scope !== "all" || !count;
    if (!included.hidden) included.textContent = ` (including ${examples} ${examples === 1 ? "example" : "examples"})`;
    empty.hidden = count > 0;
    if (!count) {
      const filtered = query || active.length;
      const messages = {
        published: filtered ? "No non-demo entries match these filters." : initialMessage,
        examples: filtered ? "No examples match these filters." : "No teaching examples yet.",
        all: filtered ? "No entries match these filters." : "This archive has no public entries yet.",
      };
      message.textContent = messages[scope];
    }
    reset.hidden = !search.value && !active.length;
  }

  function restore() {
    editing = false;
    const params = new URLSearchParams(location.search);
    search.value = params.get("q") || "";
    for (const select of selects) {
      select.value = params.get(select.dataset.filter!) || "";
      if (select.selectedIndex < 0) select.value = "";
    }
    setLayout(params.get("view") === "timeline" ? "timeline" : "grid");
    filterCards();
  }

  // Start a history entry per edit, not per keystroke. Discrete actions always push.
  search.addEventListener("input", () => {
    filterCards();
    if (updateQuery({ q: search.value.trim() }, editing)) editing = true;
  });
  search.addEventListener("blur", () => { editing = false; });
  for (const select of selects) {
    select.addEventListener("change", () => {
      filterCards();
      updateQuery({ [select.dataset.filter!]: select.value });
    });
  }
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const view = button.dataset.view!;
      setLayout(view);
      updateQuery({ view: view === "timeline" ? view : "" });
    });
  }
  for (const button of scopes) {
    button.addEventListener("click", () => {
      updateQuery({ catalog: button.dataset.entryScope! });
      filterCards();
    });
  }
  function clearFilters(browseExamples: boolean) {
    const cleared: Record<string, string> = { q: "" };
    if (browseExamples) cleared.catalog = "examples";
    for (const select of selects) cleared[select.dataset.filter!] = "";
    updateQuery(cleared);
    restore();
    if (browseExamples) results.querySelector<HTMLAnchorElement>("[data-card]:not([hidden]) h3 a")?.focus();
    else search.focus();
  }
  reset.addEventListener("click", () => clearFilters(false));
  empty.querySelector("[data-browse-examples]")?.addEventListener("click", () => clearFilters(true));
  // The editor installs its controls asynchronously after a successful connection.
  new MutationObserver(filterCards).observe(archive, { attributes: true, attributeFilter: ["data-owner-installed"] });
  window.addEventListener("popstate", restore);
  restore();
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
