type PagefindUI = new (options: Record<string, unknown>) => { destroy(): void };
type SearchClient = {
  onFailure: (callback: () => void) => void;
  restart: () => boolean;
  filters: () => Promise<unknown>;
};

const root = import.meta.env.BASE_URL.replace(/\/$/, "") + "/";
let flight: ReturnType<typeof load> | undefined;
let failedImports = 0;

function append(node: HTMLScriptElement | HTMLLinkElement) {
  return new Promise<void>((resolve, reject) => {
    node.onload = () => resolve();
    node.onerror = () => reject(Error("Search asset unavailable"));
    document.head.append(node);
  });
}

async function load() {
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = root + "pagefind/pagefind-ui.css";
  const script = document.createElement("script");
  script.src = root + "pagefind/pagefind-ui.js";
  // On an explicit open, prioritize the input over the adapter and index.
  script.fetchPriority = "high";
  // PagefindUI imports bundlePath + "pagefind.js" on focus. Resolve that
  // exact module first so a failed import cannot strand its internal wait loop.
  const bundlePath = root + "search-client/" + (failedImports ? `pagefind.js?retry=${failedImports}&module=` : "");
  const path = bundlePath + "pagefind.js";
  let timer: number | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(Error("Search load timed out")), 20000);
  });
  const ui = append(script);
  const css = append(style);
  const api: Promise<SearchClient> = Promise.race([import(/* @vite-ignore */ path), deadline]).catch((error) => {
    // Browsers remember failed module URLs. Only explicit retries reach load() again.
    failedImports++;
    throw error;
  });
  try {
    const [client] = await Promise.race([Promise.all([api, css, ui]), deadline]);
    const UI = (window as Window & { PagefindUI?: PagefindUI }).PagefindUI;
    if (!UI) throw Error("Missing Pagefind UI");
    return { client, UI, bundlePath };
  } catch (error) {
    style.remove();
    script.remove();
    flight = undefined;
    throw error;
  } finally {
    clearTimeout(timer);
    style.onload = style.onerror = script.onload = script.onerror = null;
  }
}

export function searchAssets() {
  return flight ??= load();
}
