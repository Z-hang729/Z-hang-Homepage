import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const routePaths = [
  '/',
  '/notes/',
  '/notes/electrodynamics/',
  '/files/',
  '/files/cd72635e-49c0-4206-aad6-1f5937bfeb0c/',
];
const setups = [
  { name: 'mobile', width: 390, height: 844, mobile: true, cpu: 4, latencyMs: 75, downMbps: 4, upMbps: 2 },
  { name: 'desktop', width: 1440, height: 900, mobile: false, cpu: 1, latencyMs: 35, downMbps: 12, upMbps: 6 },
];
const mime = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.xml': 'application/xml',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
}));
const compressible = new Set(['.html', '.css', '.js', '.mjs', '.svg', '.json', '.xml', '.wasm']);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const settleMs = 2500;
const round = n => Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null;

function parseArguments() {
  const usage = 'node scripts/performance-qa.mjs --baseline DIST [--candidate DIST] [--base /Z-hang-Homepage] [--runs 3] [--routes /,/notes/] [--device mobile] [--language zh-CN] [--verify-language yes] [--report .local/performance-qa/results.json]';
  if (process.argv.includes('--help')) {
    console.log(usage);
    return null;
  }
  const accepted = new Set(['baseline', 'candidate', 'base', 'runs', 'routes', 'device', 'language', 'verify-language', 'report']);
  const options = {};
  for (let i = 2; i < process.argv.length; i += 2) {
    const arg = process.argv[i];
    const value = process.argv[i + 1];
    if (!arg.startsWith('--') || !accepted.has(arg.slice(2)) || !value || value.startsWith('--')) throw new Error(usage);
    options[arg.slice(2)] = value;
  }
  const base = (options.base ?? '/Z-hang-Homepage').replace(/\/$/, '');
  const runs = Number(options.runs ?? 3);
  if (!options.baseline || !/^(?:\/[a-zA-Z0-9_-]+)*$/.test(base) || !Number.isInteger(runs) || runs < 1 || runs > 9) throw new Error(usage);
  const routes = options.routes ? options.routes.split(',') : routePaths;
  if (!routes.every(route => /^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(route))) throw new Error(usage);
  const profiles = options.device ? setups.filter(setup => setup.name === options.device) : setups;
  if (!profiles.length) throw new Error(usage);
  const language = options.language ?? 'en';
  if (!['en', 'zh-CN'].includes(language)
    || (options['verify-language'] && (options['verify-language'] !== 'yes' || !options.candidate || language !== 'en'))) throw new Error(usage);
  return { ...options, base, runs, routes, profiles, language, report: path.resolve(options.report ?? '.local/performance-qa/results.json') };
}

async function loadBuild(directory, name) {
  const root = path.resolve(directory);
  const files = new Map();
  for (const rel of await readdir(root, { recursive: true })) {
    const file = path.join(root, rel);
    const extension = path.extname(file).toLowerCase();
    if (!compressible.has(extension) || !(await stat(file)).isFile()) continue;
    const bytes = await readFile(file);
    const compressed = bytes.length >= 1024 ? gzipSync(bytes) : null;
    files.set(rel.replaceAll('\\', '/'), { bytes, compressed });
  }
  if (!files.has('index.html')) throw new Error('Missing generated homepage in ' + root);
  return { name, root, files };
}

function startServer(base, currentBuild) {
  return createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (!pathname.startsWith(base + '/')) throw new Error('Missing deployed base');
      const clean = pathname.slice(base.length + 1);
      const rel = pathname.endsWith('/') ? clean + 'index.html' : clean;
      const build = currentBuild();
      const file = path.resolve(build.root, rel);
      if (!file.startsWith(build.root + path.sep)) throw new Error('Outside build directory');
      const extension = path.extname(file).toLowerCase();
      const cached = build.files.get(rel);
      const gzip = cached?.compressed && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '');
      const bytes = gzip ? cached.compressed : cached?.bytes ?? await readFile(file);
      response.writeHead(200, {
        'Content-Type': mime.get(extension) ?? 'application/octet-stream',
        'Content-Length': bytes.length,
        'Cache-Control': 'no-store',
        ...(gzip ? { 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding' } : {}),
      });
      response.end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
}

async function chromeConnection(profile) {
  let info;
  for (let i = 0; i < 100 && !info; i++) {
    try { info = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8'); } catch { await sleep(150); }
  }
  if (!info) throw new Error('Chrome did not start a DevTools endpoint.');
  const port = info.split(/\s+/)[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find(target => target.type === 'page');
  if (!page) throw new Error('Chrome did not start a page.');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const pending = new Map();
  let id = 0;
  let listener;
  socket.addEventListener('message', message => {
    const data = JSON.parse(message.data);
    const job = pending.get(data.id);
    if (job) {
      pending.delete(data.id);
      clearTimeout(job.timeout);
      if (data.error) job.reject(new Error(data.error.message));
      else job.resolve(data.result);
      return;
    }
    listener?.(data.method, data.params);
  });
  function send(method, params = {}) {
    const commandId = ++id;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        pending.delete(commandId);
        reject(new Error('Timed out waiting for ' + method));
      }, 18000);
      pending.set(commandId, { resolve, reject, timeout });
      socket.send(JSON.stringify({ id: commandId, method, params }));
    });
  }
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  return { send, evaluate, listen: callback => { listener = callback; }, close: () => socket.close() };
}

const observerSource = `(() => {
  const result = { lcp:null, lcpElement:null, fcp:null, layoutShifts:[], readingToggles:[], longTasks:[] };
  for (const [type, record] of [
    ['paint', entry => { if (entry.name === 'first-contentful-paint') result.fcp = entry.startTime; }],
    ['largest-contentful-paint', entry => {
      result.lcp = entry.startTime;
      result.lcpElement = {tag:entry.element?.tagName, id:entry.element?.id, url:entry.url};
    }],
    ['layout-shift', entry => {
      if (entry.hadRecentInput) return;
      const identify = node => node?.nodeName + (node?.id ? '#' + node.id : '') +
        [...(node?.classList ?? [])].slice(0, 3).map(name => '.' + name).join('');
      result.layoutShifts.push({
        time:entry.startTime, value:entry.value,
        sources:(entry.sources ?? []).map(({node, previousRect, currentRect}) => ({
          node:identify(node), previous:[previousRect.x,previousRect.y,previousRect.width,previousRect.height],
          current:[currentRect.x,currentRect.y,currentRect.width,currentRect.height],
        })),
      });
    }],
    ['longtask', entry => result.longTasks.push({time:entry.startTime,duration:entry.duration})],
  ]) {
    if (PerformanceObserver.supportedEntryTypes.includes(type)) {
      new PerformanceObserver(list => list.getEntries().forEach(record)).observe({type,buffered:true});
    }
  }
  new MutationObserver(changes => changes.forEach(change => {
    const target = change.target;
    if (target.matches('[data-toc], .course-navigation-panel')) {
      result.readingToggles.push({time:performance.now(), open:target.open, kind:target.matches('[data-toc]') ? 'toc' : 'chapters'});
    }
  })).observe(document, {subtree:true,attributes:true,attributeFilter:['open']});
  window.coldLoadMetrics = result;
})()`;

async function waitFor(cdp, expression, timeoutMs = 35000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { if (await cdp.evaluate(expression)) return; } catch { /* A navigation may change the execution context. */ }
    await sleep(100);
  }
  throw new Error('Timed out: ' + expression);
}

function clusterLayoutShifts(entries) {
  let windowStart = null;
  let previous = null;
  let total = 0;
  let maximum = 0;
  for (const { time, value } of entries) {
    if (windowStart === null || time - windowStart >= 5000 || time - previous >= 1000) {
      windowStart = time;
      total = 0;
    }
    total += value;
    previous = time;
    maximum = Math.max(total, maximum);
  }
  return maximum;
}

function browserError(method, event) {
  if (method === 'Runtime.exceptionThrown') return event.exceptionDetails.exception?.description ?? event.exceptionDetails.text;
  if (method === 'Runtime.consoleAPICalled' && event.type === 'error') {
    return event.args.map(arg => String(arg.value ?? arg.description ?? arg.type)).join(' ');
  }
}

async function coldNavigate(cdp, location, origin) {
  const { send, evaluate, listen } = cdp;
  await send('Page.navigate', { url: 'about:blank' });
  await waitFor(cdp, "location.href === 'about:blank' && document.readyState === 'complete'");
  await send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
  await send('Network.clearBrowserCache');
  const requests = new Map();
  const exceptions = [];
  listen((method, event) => {
    const message = browserError(method, event);
    if (message) exceptions.push(message);
    if (method === 'Network.requestWillBeSent' && /^https?:/.test(event.request.url)) {
      const record = { id: event.requestId, kind: event.type ?? 'Other', url: event.request.url, start: event.timestamp, decodedBodyBytes: 0 };
      if (event.redirectResponse) {
        const prior = requests.get(event.requestId);
        if (prior) {
          prior.status = event.redirectResponse.status;
          prior.encodedTransferBytes = event.redirectResponse.encodedDataLength;
          requests.set(event.requestId + '@' + event.timestamp, prior);
        }
      }
      requests.set(event.requestId, record);
      return;
    }
    const record = requests.get(event?.requestId);
    if (!record) return;
    if (method === 'Network.responseReceived') {
      record.kind = event.type ?? record.kind;
      record.status = event.response.status;
      record.mimeType = event.response.mimeType;
      record.encodedBodyBytes = Number(event.response.headers['content-length'] ?? event.response.headers['Content-Length']) || null;
      record.fromCache = Boolean(event.response.fromDiskCache || event.response.fromPrefetchCache || event.response.fromServiceWorker);
    }
    if (method === 'Network.dataReceived') record.decodedBodyBytes += event.dataLength;
    if (method === 'Network.loadingFinished') record.encodedTransferBytes = event.encodedDataLength;
    if (method === 'Network.loadingFailed') record.error = event.errorText;
  });

  const navigation = await send('Page.navigate', { url: location });
  if (navigation.errorText) throw new Error(navigation.errorText);
  await waitFor(cdp, `location.href === ${JSON.stringify(location)} && document.readyState === 'complete' && Boolean(document.querySelector('main'))`);
  // Native lazy loading may continue after the navigation's load event.
  // Wait for visible images so a large cover is not missed in LCP or bytes.
  await waitFor(cdp, `[...document.images].every(image => {
    const rect = image.getBoundingClientRect();
    const visible = rect.width > 0 && rect.height > 0 && rect.top < innerHeight && rect.bottom > 0 && rect.left < innerWidth && rect.right > 0;
    return !visible || image.complete;
  })`);
  await sleep(settleMs);
  const browser = await evaluate(`(() => {
    const entry = performance.getEntriesByType('navigation')[0];
    return { ...window.coldLoadMetrics, load:entry?.loadEventEnd, ttfb:entry?.responseStart,
      viewport:document.documentElement.clientWidth, scroll:document.documentElement.scrollWidth };
  })()`);
  listen(undefined);
  const entries = [...requests.values()].map(({ url, start, ...request }) => ({
    ...request, url: url.startsWith(origin + '/') ? url.slice(origin.length) : url,
  }));
  const total = entries.reduce((counts, request) => {
    const group = counts[request.kind] ??= { requests: 0, wireBytes: 0, bodyBytes: 0 };
    group.requests++;
    group.wireBytes += request.encodedTransferBytes ?? 0;
    group.bodyBytes += request.encodedBodyBytes ?? 0;
    return counts;
  }, {});
  return {
    fcpMs: round(browser.fcp), lcpMs: round(browser.lcp), lcpElement: browser.lcpElement,
    cls: round(clusterLayoutShifts(browser.layoutShifts ?? [])), ttfbMs: round(browser.ttfb),
    loadMs: round(browser.load), viewport: browser.viewport, scroll: browser.scroll,
    layoutShifts: browser.layoutShifts, readingToggles: browser.readingToggles,
    longTasks: browser.longTasks, requests: entries, byType: total, exceptions,
  };
}

async function verifyLanguageToggle(cdp, location, origin) {
  await coldNavigate(cdp, location, origin);
  const { send, evaluate, listen } = cdp;
  const errors = [];
  const requested = [];
  listen((method, event) => {
    const message = browserError(method, event);
    if (message) errors.push(message);
    if (method === 'Network.loadingFailed' && !event.canceled) errors.push(event.errorText);
    if (method === 'Network.responseReceived' && event.response.status >= 400) errors.push(event.response.url);
    if (method === 'Network.requestWillBeSent') requested.push(event.request.url);
  });
  const runtime = 'i18n-runtime';
  const resources = await evaluate("performance.getEntriesByType('resource').map(entry => entry.name)");
  const before = await evaluate("({theme:document.documentElement.dataset.theme, lang:document.documentElement.lang})");
  assert.equal(before.lang, 'en');
  assert.ok(!resources.some(name => name.includes(runtime)), 'Chinese runtime was fetched on the default English page');
  await evaluate("document.querySelector('.theme-toggle').click()");
  const changedTheme = await evaluate('document.documentElement.dataset.theme');
  assert.notEqual(changedTheme, before.theme);
  await evaluate("document.querySelector('[data-language-toggle]').click()");
  await waitFor(cdp, "document.documentElement.lang === 'zh-CN' && document.querySelector('#main-nav').textContent.includes('研究')");
  assert.ok(requested.some(name => name.includes(runtime)), 'Chinese runtime was not fetched when selected');
  const timeOrigin = await evaluate('performance.timeOrigin');
  await send('Page.reload', { ignoreCache: true });
  await waitFor(cdp,
    `performance.timeOrigin !== ${timeOrigin} && document.readyState === 'complete' && document.documentElement.lang === 'zh-CN' && document.querySelector('#main-nav').textContent.includes('研究')`);
  assert.equal(await evaluate("localStorage.getItem('zh-language')"), 'zh-CN');
  assert.equal(await evaluate('document.documentElement.dataset.theme'), changedTheme);
  assert.deepEqual(errors, []);
  listen(undefined);
  return { englishInitialRuntimeRequested: false, requestedOnToggle: true, chineseRestoredOnReload: true, themeRestored: true, errors };
}

function median(values) {
  const nums = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!nums.length) return null;
  const middle = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[middle] : (nums[middle - 1] + nums[middle]) / 2;
}

function sampleSummary(samples) {
  const report = {};
  for (const key of ['fcpMs', 'lcpMs', 'cls', 'ttfbMs', 'loadMs']) report[key] = round(median(samples.map(sample => sample[key])));
  for (const key of ['Script', 'Stylesheet', 'Image', 'Font', 'Document']) {
    report[key.toLowerCase() + 'WireBytes'] = median(samples.map(sample => sample.byType[key]?.wireBytes ?? 0));
    report[key.toLowerCase() + 'Requests'] = median(samples.map(sample => sample.byType[key]?.requests ?? 0));
  }
  report.allWireBytes = median(samples.map(sample => sample.requests.reduce((sum, request) => sum + (request.encodedTransferBytes ?? 0), 0)));
  return report;
}

async function run(options) {
  const builds = [await loadBuild(options.baseline, 'baseline')];
  if (options.candidate) builds.push(await loadBuild(options.candidate, 'candidate'));
  let active = builds[0];
  const server = startServer(options.base, () => active);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = process.env.CHROME ?? [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium', '/usr/bin/google-chrome',
  ].find(existsSync);
  if (!browser) { server.close(); throw new Error('Set CHROME to a Chrome or Chromium executable.'); }
  await mkdir(path.dirname(options.report), { recursive: true });
  const profile = await mkdtemp(path.join(path.dirname(options.report), 'cold-profile-'));
  let spawnError;
  const chrome = spawn(browser, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  chrome.on('error', error => { spawnError = error; });
  let cdp;
  try {
    cdp = await chromeConnection(profile);
    const { send } = cdp;
    for (const domain of ['Page', 'Runtime', 'Network']) await send(domain + '.enable');
    const version = await send('Browser.getVersion');
    const source = options.language === 'zh-CN'
      ? "try { localStorage.setItem('zh-language','zh-CN'); } catch {} " + observerSource
      : observerSource;
    await send('Page.addScriptToEvaluateOnNewDocument', { source });
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    const rows = [];
    for (const setup of options.profiles) {
      const { width, height, mobile } = setup;
      await send('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1, screenWidth: width, screenHeight: height });
      await send('Emulation.setCPUThrottlingRate', { rate: setup.cpu });
      await send('Network.emulateNetworkConditions', {
        offline: false, latency: setup.latencyMs,
        downloadThroughput: setup.downMbps * 125000, uploadThroughput: setup.upMbps * 125000,
        connectionType: 'other',
      });
      for (const route of options.routes) {
        const samples = Object.fromEntries(builds.map(build => [build.name, []]));
        for (let trial = 0; trial < options.runs; trial++) {
          const order = trial % 2 === 0 ? builds : [...builds].reverse();
          for (const build of order) {
            active = build;
            const sample = await coldNavigate(cdp, origin + options.base + route, origin);
            const documentRequest = sample.requests.find(entry => entry.kind === 'Document');
            if (documentRequest?.status !== 200) throw new Error(`No successful HTML response for ${build.name} ${route}`);
            samples[build.name].push(sample);
            console.log(`${build.name} ${setup.name} ${route} #${trial + 1}: FCP ${sample.fcpMs} ms, LCP ${sample.lcpMs} ms, CLS ${sample.cls}`);
          }
        }
        rows.push({ route, setup: setup.name, byBuild: Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, { median: sampleSummary(values), samples: values }])) });
      }
    }
    const report = {
      browser: version.product, base: options.base, setups: options.profiles, runs: options.runs, settleMs, language: options.language,
      methodology: 'Headless Chrome lab measurements on one local HTTP origin; gzip for compressible files. Browser cache and service worker bypass, origin storage and browser cache cleared each trial. After the load event and in-viewport image completion, the runner observes 2.5 seconds more, without clicks or scrolls. Medians are not field Core Web Vitals. CDP wire bytes include response headers when reported; incomplete requests are retained without a final wire size.',
      builds: builds.map(({ name, root }) => ({ name, root })), rows,
    };
    await writeFile(options.report, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log('Performance report: ' + options.report);
    if (options['verify-language'] === 'yes') {
      active = builds.at(-1);
      const languageToggle = await verifyLanguageToggle(cdp, origin + options.base + '/', origin);
      await writeFile(options.report, JSON.stringify({ ...report, languageToggle }, null, 2) + '\n', 'utf8');
      console.log('Language and theme checks passed.');
    }
  } catch (error) {
    throw spawnError ?? error;
  } finally {
    cdp?.close();
    chrome.kill();
    server.closeAllConnections();
    server.close();
  }
}

const options = parseArguments();
if (options) await run(options);
