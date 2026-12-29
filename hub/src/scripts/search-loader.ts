type PagefindUI = new (options: Record<string, unknown>) => { destroy(): void };
type SearchClient = {
  onFailure: (callback: () => void) => void;
  restart: () => void;
  filters: () => Promise<unknown>;
};

const root = import.meta.env.BASE_URL.replace(/\/$/, "") + "/";
let flight: ReturnType<typeof load> | undefined;
let failedImports = 0;

function append(node: HTMLScriptElement | HTMLLinkElement) {
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => finish(false), 20000);
    const finish = (ok: boolean) => {
      clearTimeout(timeout);
      node.onload = node.onerror = null;
      if (ok) resolve();
      else reject(Error("Search asset unavailable"));
    };
    node.onload = () => finish(true);
    node.onerror = () => finish(false);
    document.head.append(node);
  });
}

async function load() {
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = root + "pagefind/pagefind-ui.css";
  const script = document.createElement("script");
  script.src = root + "pagefind/pagefind-ui.js";
  // PagefindUI imports bundlePath + "pagefind.js" on focus. Resolve that
  // exact module first so a failed import cannot strand its internal wait loop.
  const bundlePath = root + "search-client/" + (failedImports ? `pagefind.js?retry=${failedImports}&module=` : "");
  const path = bundlePath + "pagefind.js";
  const api: Promise<SearchClient> = import(/* @vite-ignore */ path).catch((error) => {
    // Browsers remember failed module URLs. Only explicit retries reach load() again.
    failedImports++;
    throw error;
  });
  try {
    const [client] = await Promise.all([api, append(style), append(script)]);
    const UI = (window as Window & { PagefindUI?: PagefindUI }).PagefindUI;
    if (!UI) throw Error("Missing Pagefind UI");
    return { client, UI, bundlePath };
  } catch (error) {
    style.remove();
    script.remove();
    flight = undefined;
    throw error;
  }
}

export function searchAssets() {
  return flight ??= load();
}
