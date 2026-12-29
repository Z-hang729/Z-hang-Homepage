import { searchAssets } from './search-loader';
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
const autoToggle = document.querySelector<HTMLButtonElement>("button[data-theme-auto]");
const systemLight = matchMedia("(prefers-color-scheme: light)");
const updateThemeLabel = () => {
  if (!themeToggle) return;
  const dark = document.documentElement.dataset.theme === "dark";
  themeToggle.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  autoToggle?.setAttribute("aria-pressed", String(document.documentElement.hasAttribute("data-follow-system")));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0b1424" : "#f3f7fb");
};
function selectTheme(next: "dark" | "light" | "auto", remember = true) {
  document.documentElement.toggleAttribute("data-follow-system", next === "auto");
  document.documentElement.dataset.theme = next === "auto" ? (systemLight.matches ? "light" : "dark") : next;
  if (remember) {
    try { localStorage.setItem("zh-theme", next); } catch {}
  }
  updateThemeLabel();
  document.dispatchEvent(new Event("themechange"));
}
updateThemeLabel();
themeToggle?.addEventListener("click", () => selectTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
autoToggle?.addEventListener("click", () => selectTheme(
  autoToggle.getAttribute("aria-pressed") === "true" ? (systemLight.matches ? "light" : "dark") : "auto"
));
systemLight.addEventListener("change", () => {
  if (document.documentElement.hasAttribute("data-follow-system")) selectTheme("auto", false);
});
window.addEventListener("pageshow", event => {
  if (!event.persisted) return;
  try {
    const saved = localStorage.getItem("zh-theme");
    if (saved === "dark" || saved === "light" || saved === "auto") selectTheme(saved, false);
  } catch {}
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
  ].filter(Boolean).map(value => value === "Demo"
    ? '<span class="search-demo">Demo</span>' : `<span>${escapeSearchMeta(value)}</span>`);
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
// Stable English source labels let the shared i18n switch restore text in either order.
const searchLabels = {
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
};
const dialog = document.querySelector<HTMLDialogElement>("#search-dialog");
const inlineSearch = document.querySelector<HTMLElement>(".search-page");
const root = document.querySelector<HTMLElement>("[data-site-search]")!;
const host = root.querySelector<HTMLElement>("#global-search")!;
const retry = root.querySelector<HTMLButtonElement>("[data-search-retry]")!;
const loading = root.querySelector<HTMLElement>("[data-search-loading]")!;
const failure = root.querySelector<HTMLElement>("[data-search-failure]")!;
const routes = document.querySelector<HTMLElement>("[data-search-routes]");
const copyQuery = root.querySelector<HTMLButtonElement>("[data-share]");
const fullSearch = root.querySelector<HTMLAnchorElement>("[data-search-page-link]");
const trigger = document.querySelector<HTMLButtonElement>("[data-search-open]");
// Only archive and library pages own their local q. Other old shares still use q.
const siteQueryKey = document.querySelector("[data-owner-archive], [data-file-library]") ? "siteQ" : "q";
const sharedTerm = () => new URLSearchParams(location.search).get(siteQueryKey) || "";
let state: "idle" | "loading" | "ready" | "failed" = "idle";
let returnTarget: HTMLElement | null = null;
let input: HTMLInputElement | null = null;
let focusRequested = false;
let restoring = false;

function updateBrowse(value: string) {
  const term = value.trim();
  if (routes) routes.hidden = state === "ready" && !!term;
  if (copyQuery) copyQuery.hidden = !term;
  // Moving to the dedicated page carries just the global term. The library
  // or archive retains its own q, filters and anchor in its history entry.
  if (fullSearch) fullSearch.search = term ? new URLSearchParams({ q: term }).toString() : "";
}

function restoreSearch() {
  if (!input || state !== "ready") return;
  const term = sharedTerm();
  if (input.value !== term) {
    restoring = true;
    input.value = term;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    restoring = false;
  }
  updateBrowse(term);
}

function unavailable() {
  const shouldFocus = focusRequested || host.contains(document.activeElement);
  state = "failed";
  host.hidden = loading.hidden = true;
  host.removeAttribute("aria-busy");
  retry.hidden = failure.hidden = false;
  if (import.meta.env.DEV) root.querySelector("[data-search-dev]")?.removeAttribute("hidden");
  // Clear the widget's pending debounce, preserving the URL and its checked filters.
  if (input) {
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  updateBrowse(sharedTerm());
  if (shouldFocus && (inlineSearch || dialog?.open)) retry.focus();
  focusRequested = false;
}

async function mountSearch() {
  if (state === "loading") return;
  state = "loading";
  retry.hidden = failure.hidden = true;
  loading.hidden = false;
  host.setAttribute("aria-busy", "true");
  if (import.meta.env.DEV) root.querySelector("[data-search-dev]")?.setAttribute("hidden", "");
  try {
    const { client, UI, bundlePath } = await searchAssets();
    if (input) {
      // Only the index failed. Reuse the mounted widget and its handlers.
      if (!client.restart()) return;
      void client.filters();
    } else {
      client.onFailure(unavailable);
      const ui = new UI({
        element: host,
        bundlePath,
        baseUrl: base,
        showSubResults: true,
        showImages: false,
        debounceTimeoutMs: 180,
        processResult: decorateSearchResult,
        translations: searchLabels,
      });
      input = host.querySelector<HTMLInputElement>(".pagefind-ui__search-input");
      if (!input) {
        ui.destroy();
        throw Error("Missing Pagefind input");
      }
      input.setAttribute("aria-label", "Search this site");
      input.autocomplete = "off";
    }
    loading.hidden = true;
    host.hidden = false;
    host.removeAttribute("aria-busy");
    state = "ready";
    if (inlineSearch || dialog?.open) {
      restoreSearch();
      if (focusRequested) input.focus();
    }
    focusRequested = false;
  } catch {
    if (!input) host.replaceChildren();
    unavailable();
  }
}

function openSearch(event?: Event) {
  closeMenu();
  if (dialog && !dialog.open) {
    returnTarget = event?.currentTarget instanceof HTMLElement ? event.currentTarget
      : document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : trigger;
    dialog.showModal();
    trigger?.setAttribute("aria-expanded", "true");
    updateBrowse(sharedTerm());
  }
  if (state === "ready") {
    restoreSearch();
    input?.focus();
    if (inlineSearch && input) {
      const box = input.getBoundingClientRect();
      if (box.top < (document.querySelector(".site-header")?.clientHeight || 0) || box.bottom > innerHeight) {
        input.scrollIntoView({ block: "center" });
      }
    }
  } else if (state === "failed") {
    retry.focus();
  } else {
    focusRequested = true;
    void mountSearch();
  }
}

function writeSearch(value: string) {
  updateQuery({ [siteQueryKey]: value.trim() }, true);
  updateBrowse(value);
}

root.addEventListener("input", event => {
  if (input && event.target === input && !restoring && state === "ready") writeSearch(input.value);
});
root.addEventListener("click", event => {
  // Pagefind's Clear button does not dispatch an input event.
  if (event.target instanceof Element && event.target.closest(".pagefind-ui__search-clear")) {
    writeSearch("");
    input?.focus();
  }
});
root.addEventListener("keydown", event => {
  if (event.isComposing) return;
  if (event.key === "Escape" && (dialog?.open || event.target === input)) {
    event.preventDefault();
    event.stopPropagation();
    if (dialog) dialog.close();
    else {
      writeSearch("");
      restoreSearch();
    }
    return;
  }
  if (!["ArrowDown", "ArrowUp"].includes(event.key) || !(event.target instanceof HTMLElement)) return;
  const links = [...host.querySelectorAll<HTMLAnchorElement>(".pagefind-ui__result-link")];
  const index = links.findIndex(link => link === event.target);
  if (!links.length || (index < 0 && event.target !== input)) return;
  event.preventDefault();
  const next = index + (event.key === "ArrowDown" ? 1 : -1);
  (next < 0 ? input : links[Math.min(next, links.length - 1)])?.focus();
}, true);
retry.addEventListener("click", () => {
  if (state !== "failed") return;
  focusRequested = true;
  void mountSearch();
});
document.querySelectorAll("[data-search-open]").forEach(el => el.addEventListener("click", openSearch));
dialog?.querySelector("[data-search-close]")?.addEventListener("click", () => dialog.close());
dialog?.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
dialog?.addEventListener("close", () => {
  // The native close event is queued. A quick reopen (even while assets are
  // loading) already owns focus and the disclosure state.
  if (dialog.open) return;
  focusRequested = false;
  trigger?.setAttribute("aria-expanded", "false");
  returnTarget?.focus();
});
document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    openSearch();
  }
});
function syncLocation() {
  if (inlineSearch || dialog?.open) restoreSearch();
}
window.addEventListener("popstate", syncLocation);
window.addEventListener("pageshow", syncLocation);
if (inlineSearch) void mountSearch();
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
  let initialized = false;

  function pulseTransition(target: Element, className: string) {
    target.classList.remove(className);
    void (target as HTMLElement).offsetWidth;
    target.classList.add(className);
  }

  function setLayout(view: string) {
    if (results.dataset.layout === view) return;
    results.append(...(view === "timeline" ? timelineOrder(gridOrder) : gridOrder));
    results.dataset.layout = view;
    if (sortHint) sortHint.hidden = view !== "timeline";
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.view === view));
    if (initialized) pulseTransition(results, "is-filtering-enter");
  }

  function filterCards() {
    const query = normalizeArchiveText(search.value);
    const catalog = new URLSearchParams(location.search).get("catalog");
    const scope = archiveScope(catalog, query, archive.dataset.ownerInstalled === "true");
    for (const button of scopes) button.setAttribute("aria-pressed", String(button.dataset.entryScope === scope));
    const active = selects.filter(select => select.value);
    let count = 0;
    let examples = 0;
    let changed = false;
    for (const card of gridOrder) {
      const demo = card.dataset.archiveDemo === "true";
      const show = inArchiveScope(scope, demo) && (!query || card.dataset.archiveSearch!.includes(query)) && active.every(select => {
        const key = select.dataset.filter!;
        const value = card.dataset[key] || "";
        return key === "tags" ? value.split("|").includes(select.value) : value === select.value;
      });
      if (card.hidden !== !show) {
        card.hidden = !show;
        changed = true;
      }
      if (show) count++;
      if (show && demo) examples++;
    }
    if (count !== lastCount) {
      counter.textContent = `${count} ${count === 1 ? "entry" : "entries"}`;
      if (initialized) pulseTransition(counter, "is-count-updated");
      lastCount = count;
    }
    if (initialized && changed && count > 0) pulseTransition(results, "is-filtering-enter");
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
    initialized = true;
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
