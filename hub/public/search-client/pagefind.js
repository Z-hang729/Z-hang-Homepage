// PagefindUI's bundlePath module. All matching, ranking and filtering stays
// in the one generated Pagefind index. No listeners or fetch patches on window.
let worker, settings, reportFailure, current, latest;
let next = 0;
const pending = new Map();

export function destroy() {
  worker?.terminate();
  worker = current = latest = undefined;
  // The UI does not handle rejected calls. Drop abandoned callbacks on failure
  // instead of resolving a failed search as a successful empty result.
  for (const job of pending.values()) clearTimeout(job.timeout);
  pending.clear();
}

function fail() {
  destroy();
  reportFailure();
}

export function onFailure(callback) {
  reportFailure = callback;
}

export function restart() {
  destroy();
  try {
    const active = new Worker(new URL('./index-worker.js', import.meta.url), { type: 'module' });
    worker = active;
    active.onerror = event => {
      event.preventDefault();
      if (active === worker) fail();
    };
    active.onmessage = ({ data: { id, value, failed } }) => {
      if (active !== worker) return;
      if (failed) return fail();
      const job = pending.get(id);
      if (!job) return;
      pending.delete(id);
      clearTimeout(job.timeout);
      job.resolve(value);
    };
    active.postMessage({ method: 'start', args: [settings] });
    return true;
  } catch {
    fail();
    return false;
  }
}

export function options({ baseUrl, excerptLength }) {
  settings = { baseUrl, excerptLength, language: document.documentElement.lang.toLowerCase() };
  restart();
}

function request(method, args = []) {
  const id = ++next;
  return new Promise(resolve => {
    if (!worker) return;
    pending.set(id, { resolve, timeout: setTimeout(fail, 25000) });
    worker.postMessage({ id, method, args });
  });
}

export const filters = () => request('filters');
export const preload = (...args) => request('preload', args);

export async function search(...args) {
  const task = request('search', args);
  const id = latest = next;
  const response = await task;
  if (latest !== id) {
    worker?.postMessage({ method: 'release', args: [id] });
    return response; // PagefindUI discards superseded queries.
  }
  if (current) worker.postMessage({ method: 'release', args: [current] });
  current = id;
  response.results.forEach((row, index) => { row.data = () => request('data', [id, index]); });
  return response;
}
