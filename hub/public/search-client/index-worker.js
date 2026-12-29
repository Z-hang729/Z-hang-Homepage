// Run the official Pagefind JS API in its own worker. Pagefind 1.5 can catch
// a failed chunk internally and return zero matches. Report that failure before
// the UI can consume those counts. Only this worker's own fetch is affected.
const nativeFetch = self.fetch.bind(self);
let failed = false;
function unavailable() {
  if (!failed) self.postMessage({ failed: true });
  failed = true;
}
self.fetch = async (...args) => {
  try {
    const response = await nativeFetch(...args);
    if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
      throw Error('Search resource unavailable');
    }
    return response;
  } catch (error) {
    unavailable();
    throw error;
  }
};
self.addEventListener('unhandledrejection', event => {
  event.preventDefault();
  unavailable();
});

let engine;
const hits = new Map();
async function initialize(settings) {
  const { createInstance } = await import('../pagefind/pagefind.js');
  return createInstance({
    ...settings,
    basePath: new URL('../pagefind/', import.meta.url).href,
    noWorker: true,
    metaCacheTag: 'site',
  });
}

self.onmessage = async ({ data: { id, method, args } }) => {
  if (failed) return;
  try {
    if (method === 'start') {
      engine = initialize(args[0]);
      return;
    }
    if (method === 'release') {
      hits.delete(args[0]);
      return;
    }
    const api = await engine;
    let value;
    if (method === 'data') {
      // Preserve Pagefind's lazy fragments, including for Load more.
      const hit = hits.get(args[0])?.[args[1]];
      if (!hit) return;
      value = await hit.data();
    } else if (method === 'search') {
      value = await api.search(...args);
      hits.set(id, value.results);
      value = { ...value, results: value.results.map(({ data, ...result }) => result) };
    } else if (method === 'filters') value = await api.filters();
    else if (method === 'preload') value = await api.preload(...args);
    if (!failed) self.postMessage({ id, value });
  } catch {
    unavailable();
  }
};
