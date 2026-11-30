import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Run against the site served by `npm run preview` after building.
const base = (process.env.SITE_BASE_PATH || '/').replace(/\/$/, '');
const site = new URL(process.env.QA_URL || `http://127.0.0.1:4321${base}/`);
const browser = process.env.BROWSER_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].find(existsSync);
assert.ok(browser, 'Set BROWSER_PATH to a Chromium executable.');
const scratch = await realpath(tmpdir());
const profile = await mkdtemp(path.join(scratch, 'academic-bilingual-qa-'));
const chrome = spawn(browser, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ...(process.env.QA_PROXY ? [`--proxy-server=${process.env.QA_PROXY}`] : []),
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
const errors = [], failedResponses = [], fontRequests = new Set();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

let socket;
try {
  const debuggerURL = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chromium debugging did not start.')), 10000);
    let output = '';
    chrome.once('error', error => { clearTimeout(timer); reject(error); });
    chrome.stderr.on('data', data => {
      output += data;
      const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
      if (!match) return;
      clearTimeout(timer);
      resolve(new URL(match[1]));
    });
  });
  const response = await fetch(`http://${debuggerURL.host}/json/list`);
  const target = (await response.json()).find(item => item.type === 'page');
  assert.ok(target, 'Chromium should open a page target.');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const operation = pending.get(message.id);
      if (!operation) return;
      pending.delete(message.id);
      if (message.error) operation.reject(new Error(message.error.message));
      else operation.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails);
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map(arg => arg.value || arg.description));
    } else if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) {
      const { url, status } = message.params.response;
      failedResponses.push({ url, status });
    } else if (message.method === 'Network.requestWillBeSent') {
      const url = new URL(message.params.request.url);
      if (/^(?:core|han-[1-4]|han-extended|symbols)(?:[.-][\w-]+)?\.woff2$/.test(path.posix.basename(url.pathname))) {
        fontRequests.add(url.pathname);
      }
    }
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  async function until(expression) {
    for (let i = 0; i < 100; i++) {
      try { if (await evaluate(expression)) return; } catch { /* Navigation can briefly replace the document. */ }
      await wait(100);
    }
    throw new Error(`Browser condition timed out: ${expression}`);
  }
  const fontReady = () => evaluate('document.body.getBoundingClientRect(); document.fonts.ready.then(() => true)');
  async function go(route, language) {
    const url = new URL(route, site).href;
    fontRequests.clear();
    await call('Page.navigate', { url });
    await until(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && document.documentElement.lang === ${JSON.stringify(language)}`);
    await fontReady();
  }
  async function fonts(selector) {
    const { root } = await call('DOM.getDocument');
    const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector });
    assert.ok(nodeId, `Cannot find text to inspect: ${selector}`);
    return (await call('CSS.getPlatformFontsForNode', { nodeId })).fonts;
  }
  const clickLanguage = () => evaluate("document.querySelector('[data-language-toggle]').click()");
  const hasHan = /\p{Script=Han}/u;
  function assertOnlyCommonFont(route) {
    const assets = [...fontRequests].map(url => path.posix.basename(url));
    assert.equal(assets.length, 1, `Only one font should load on ${route}: ${assets.join(', ')}`);
    assert.match(assets[0], /^core(?:[.-][\w-]+)?\.woff2$/, 'Ordinary Chinese text should use the core font shard.');
    return assets[0];
  }
  function assertKai(fontsInUse, selector) {
    assert.ok(fontsInUse.some(font => font.isCustomFont && font.familyName === 'Site Kai' && font.glyphCount > 0),
      `${selector} must use actual self-hosted Kai glyphs: ${JSON.stringify(fontsInUse)}`);
  }

  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable');
  await call('Network.setCacheDisabled', { cacheDisabled: true });
  await call('DOM.enable');
  await call('CSS.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  // Simulate machines that do not have any of the operating system Kai fonts.
  const { identifier: withoutNativeFonts } = await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.setProperty('--font-chinese', '"Site Kai", serif');
    }, { once: true });
  ` });

  await go('', 'en');
  const englishTitle = await evaluate('document.title');
  assert.doesNotMatch(englishTitle, hasHan);
  assert.equal(fontRequests.size, 0, 'Default English homepage should fetch no Kai fonts.');
  await clickLanguage();
  await until("document.documentElement.lang === 'zh-CN'");
  await fontReady();
  assert.match(await evaluate('document.title'), hasHan);
  assert.match(await evaluate("document.querySelector('#main-nav').getAttribute('aria-label')"), hasHan);
  const homeFonts = await fonts('h1');
  assertKai(homeFonts, 'Chinese homepage heading');
  const homeFont = assertOnlyCommonFont('Chinese homepage');

  // Check that newly authored Chinese text can request only its additional shard.
  fontRequests.clear();
  await evaluate(`(() => {
    const sample = document.createElement('p');
    sample.id = 'bilingual-glyph-check';
    sample.textContent = '\\u9F49';
    document.querySelector('main').append(sample);
    return true;
  })()`);
  await fontReady();
  const rareFonts = await fonts('#bilingual-glyph-check');
  assertKai(rareFonts, 'Rare Chinese glyph outside the core');
  const rareAssets = [...fontRequests].map(url => path.posix.basename(url));
  assert.equal(rareAssets.length, 1, 'A new character should load exactly one additional subset.');
  assert.match(rareAssets[0], /^han-4(?:[.-][\w-]+)?\.woff2$/);

  await go('research/', 'zh-CN');
  assert.match(await evaluate('document.title'), hasHan);
  const researchFonts = await fonts('#main-nav a');
  assertKai(researchFonts, 'Chinese research navigation');
  const researchFont = assertOnlyCommonFont('Chinese research archive');
  await call('Page.reload');
  await until("document.readyState === 'complete' && document.documentElement.lang === 'zh-CN'");
  assert.equal(await evaluate("localStorage.getItem('zh-language')"), 'zh-CN');

  await go('research/tio-image-alignment/logs/2026-10-02/', 'zh-CN');
  assert.match(await evaluate("document.querySelector('.log-header .eyebrow').textContent"), hasHan);
  assert.match(await evaluate("document.querySelector('.log-neighbors').getAttribute('aria-label')"), hasHan);

  await go('files/', 'zh-CN');
  const fileActionLabels = await evaluate(`(() => {
    const card = document.querySelector('[data-file-card]');
    return { name: card.dataset.fileDisplayName, labels: [...card.querySelectorAll('.file-actions [aria-label]')].map(item => item.getAttribute('aria-label')) };
  })()`);
  assert.equal(fileActionLabels.labels.length, 3);
  for (const label of fileActionLabels.labels) assert.match(label, hasHan);
  assert.ok(fileActionLabels.labels[0].includes(fileActionLabels.name), 'File display names should survive switching language.');

  await go('owner/', 'zh-CN');
  const owner = await evaluate(`new Promise(resolve => {
    const state = () => ({ ready: document.documentElement.dataset.ownerReady === 'true',
      configured: !!document.querySelector('meta[name="owner-backend"]')?.content,
      enabled: !document.querySelector('[data-owner-sign-in]').disabled,
      status: document.querySelector('[data-owner-login-status]').textContent });
    const observe = new MutationObserver(() => { if (state().ready) finish(); });
    const timer = setTimeout(finish, 5000);
    function finish() { observe.disconnect(); clearTimeout(timer); resolve(state()); }
    observe.observe(document.documentElement, { attributes: true, attributeFilter: ['data-owner-ready'] });
    if (state().ready) finish();
  })`);
  assert.equal(owner.ready, true, `Built Owner sign-in module did not start: ${owner.status}`);
  assert.equal(owner.enabled, owner.configured, 'Owner sign-in should be enabled when the backend URL is configured.');
  assert.match(owner.status, hasHan, 'Owner readiness status should follow the selected language.');

  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await go('notes/electrodynamics/', 'zh-CN');
  const noteHeading = await evaluate("document.querySelector('h1').textContent");
  assert.equal(noteHeading, 'Electromagnetism');
  assert.match(await evaluate('document.title'), /^Electromagnetism\s/);
  assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Chinese mobile article should fit the viewport.');
  await clickLanguage();
  await until("document.documentElement.lang === 'en'");
  assert.equal(await evaluate("document.querySelector('h1').textContent"), noteHeading);
  await go('', 'en');
  assert.equal(await evaluate('document.title'), englishTitle);
  assert.equal(fontRequests.size, 0, 'Returning to English should stop fetching the Chinese fonts.');

  await call('Page.removeScriptToEvaluateOnNewDocument', { identifier: withoutNativeFonts });
  await go('', 'en');
  await clickLanguage();
  await until("document.documentElement.lang === 'zh-CN'");
  await fontReady();
  const platformFonts = await fonts('h1');
  const nativeKai = platformFonts.some(font => !font.isCustomFont && /^(?:KaiTi|STKaiti|DFKai-SB)$/i.test(font.familyName));
  if (nativeKai) assert.equal(fontRequests.size, 0, 'Native Kai fonts should avoid downloads.');
  else assertKai(platformFonts, 'Unmodified Chinese homepage heading');
  assert.deepEqual(errors, [], 'Browser errors');
  assert.deepEqual(failedResponses, [], 'Failed browser requests');
  console.log(JSON.stringify({ homeFont, researchFont, rareAssets, homeFonts, researchFonts, platformFonts,
    bilingualRoutes: 6, mobileWidth: 390, fileActionLabels, owner, errors }, null, 2));
} finally {
  socket?.close();
  chrome.kill();
  const resolvedProfile = await realpath(profile);
  if (path.dirname(resolvedProfile) === scratch) await rm(resolvedProfile, { recursive: true, force: true, maxRetries: 5 });
}
