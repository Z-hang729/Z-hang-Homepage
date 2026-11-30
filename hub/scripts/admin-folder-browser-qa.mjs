import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

// All imported files and edits stay in this disposable loopback-hosted copy.
// Pass --static to also build and run the public, read-only admin page.
const root = path.resolve(import.meta.dirname, '..');
const astro = path.join(root, 'node_modules', 'astro', 'bin', 'astro.mjs');
const browserPath = [process.env.BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
].filter(Boolean).find(existsSync);
assert.ok(browserPath, 'Set BROWSER_PATH to a Chrome, Edge or Chromium executable.');
assert.ok(existsSync(astro), 'Install the hub dependencies before running browser QA.');
await mkdir(path.join(root, '.local'), { recursive: true });
const artifacts = await realpath(path.join(root, '.local'));
const scratch = await mkdtemp(path.join(artifacts, 'admin-folder-qa-'));
const site = path.join(scratch, 'site');
const browserProfile = path.join(scratch, 'chrome');
const base = '/admin-folder-qa';
const research = 'solar-folder-qa', notes = 'plasma-course-qa', project = 'code-folder-qa';
const researchLog = '2026-10-17.md', draftLog = '2026-10-18.md';
const checks = [], errors = [], badResponses = [], imports = [], saves = [];

async function directory(name, files) {
  const folder = path.join(scratch, name);
  for (const [relative, contents] of Object.entries(files)) {
    const file = path.join(folder, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, contents);
  }
  return folder;
}

function astroProcess(args, origin) {
  const child = spawn(process.execPath, [astro, ...args], {
    cwd: site,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', SITE_URL: origin, SITE_BASE_PATH: base, PUBLIC_OWNER_BACKEND_URL: '' },
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log = (log + chunk).slice(-24000); });
  child.on('error', error => { log = (log + '\n' + error.message).slice(-24000); });
  return { child, output: () => log };
}

async function startSite(command) {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise(resolve => reservation.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  const server = astroProcess([command, '--host', '127.0.0.1', '--port', String(port)], origin);
  try {
    await until(async () => {
      try { return (await fetch(origin + base + '/admin/', { signal: AbortSignal.timeout(2000) })).ok; }
      catch { return false; }
    }, `Start isolated Astro ${command}`, 120000);
  } catch (error) {
    await stop(server.child);
    throw new Error(error.message + '\n' + server.output(), { cause: error });
  }
  return { ...server, origin };
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit').catch(() => {});
  child.kill();
  await Promise.race([exited, pause(2000, undefined, { ref: false })]);
}

async function until(check, label, timeout = 30000) {
  const deadline = Date.now() + timeout;
  do {
    try { if (await check()) return; }
    catch (error) { if (!/context.*destroyed|cannot find context/i.test(error.message)) throw error; }
    await pause(100);
  } while (Date.now() < deadline);
  throw new Error(`Timed out: ${label}`);
}

let dev, preview, browser, socket;
try {
  await mkdir(site);
  for (const name of ['src', 'public', 'scripts', 'astro.config.mjs', 'package.json', 'tsconfig.json']) {
    await cp(path.join(root, name), path.join(site, name), { recursive: true });
  }
  const config = path.join(site, 'astro.config.mjs');
  const allowed = [site, path.join(root, 'node_modules')];
  // Keep filesystem watching active, but don't discard the form between cases
  // when an earlier import triggers an asynchronous browser reload.
  await writeFile(config, (await readFile(config, 'utf8')).replace('vite: { plugins:',
    `vite: { server: { hmr: false, fs: { allow: ${JSON.stringify(allowed)} } }, plugins:`));

  const publicLog = '---\r\ntitle: Alignment checkpoint\r\ndate: 2026-10-17\r\n---\r\n\r\nReviewed a synthetic local alignment.\r\n';
  const researchFolder = await directory('Solar Folder QA', {
    'README.md': '# Solar folder\n\nIsolated browser import fixture.\n',
    [`logs/${researchLog}`]: publicLog,
    [`logs/${draftLog}`]: '---\ntitle: Draft checkpoint\ndate: 2026-10-18\nvisibility: private\n---\n\nMarkerLocalDraftMustStayLocal\n',
    'data/frames.fits': 'Synthetic raw data omitted by policy.\n',
  });
  const notesFolder = await directory('Plasma Course QA', {
    'README.md': '# Plasma course\n\nA synthetic course packet.\n',
    'Lectures/波动.md': '# Plasma waves\n\nAn original synthetic chapter.\n',
  });
  const projectFolder = await directory('Code Folder QA', { 'src/align.py': 'print("synthetic project")\n' });
  const profile = 'src/data/profile.yaml';
  const profileFile = path.join(site, profile);
  const originalProfile = (await readFile(profileFile, 'utf8')).replace(/\r?\n/g, '\r\n');
  await writeFile(profileFile, originalProfile);

  dev = await startSite('dev');
  browser = spawn(browserPath, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${browserProfile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  browser.on('error', error => { errors.push(error.message); });
  let browserPort;
  await until(async () => {
    try { browserPort = Number((await readFile(path.join(browserProfile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { return false; }
    return Boolean(browserPort);
  }, 'Start isolated Chromium');
  const targets = await (await fetch(`http://127.0.0.1:${browserPort}/json/list`)).json();
  const target = targets.find(candidate => candidate.type === 'page');
  assert.ok(target, 'Chromium did not expose a page target.');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const pending = new Map();
  let requestId = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const operation = pending.get(message.id);
    if (operation) {
      pending.delete(message.id);
      if (message.error) operation.reject(new Error(message.error.message));
      else operation.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map(item => item.value || item.description));
    } else if (message.method === 'Network.responseReceived') {
      const { url, status } = message.params.response;
      if (status >= 400) badResponses.push({ url, status });
      if (/\/api\/local-admin\/save\/?$/.test(url)) saves.push(status);
    } else if (message.method === 'Network.requestWillBeSent') {
      const { url, method, postData } = message.params.request;
      if (method === 'POST' && /\/api\/local-admin\/import(?:\/preview)?\/?$/.test(url)) {
        try { imports.push({ url, payload: JSON.parse(postData) }); }
        catch { errors.push(`The fixture could not read the import request body for ${url}.`); }
      }
    }
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++requestId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  const waitForPage = async (expression, label) => {
    try { await until(() => evaluate(expression), label); }
    catch (error) {
      const details = await evaluate(`['#admin-status', '#admin-editor-state', '#admin-folder-status', '#admin-folder-selection'].map(selector => document.querySelector(selector)?.textContent).filter(Boolean)`).catch(() => []);
      throw new Error([error.message, ...details].join('\n'), { cause: error });
    }
  };
  const go = async (route, origin = dev.origin) => {
    const url = origin + base + route;
    const previousDocument = await evaluate('performance.timeOrigin').catch(() => null);
    await call('Page.navigate', { url });
    await waitForPage(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && performance.timeOrigin !== ${JSON.stringify(previousDocument)}`, `Navigate to ${route}`);
  };
  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const fill = (selector, value) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const selectDirectory = async folder => {
    const { root: document } = await call('DOM.getDocument');
    const { nodeId } = await call('DOM.querySelector', { nodeId: document.nodeId, selector: '#admin-folder[webkitdirectory]' });
    assert.ok(nodeId, 'Directory input is missing.');
    await call('DOM.setFileInputFiles', { nodeId, files: [folder] });
  };
  const setWidth = width => call('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 600 });
  const canLeave = "window.dispatchEvent(new Event('beforeunload', { cancelable: true }))";
  async function admin() {
    await go('/admin/');
    await waitForPage("document.querySelector('#admin-files button') && document.querySelector('#admin-folder-form')", 'Initialize the local editor and folder pane');
  }
  async function plan(slug) {
    await waitForPage("!document.querySelector('#admin-folder-preview').disabled", 'Enable preview for the selected directory');
    await click('#admin-folder-preview');
    await waitForPage(`!document.querySelector('#admin-folder-import').disabled && document.querySelector('#admin-folder-plan').textContent.includes(${JSON.stringify(slug)})`, `Review planned destination ${slug}`);
  }
  const destination = (kind, slug) => path.join(site, 'src', 'content', kind, slug);
  async function apply(kind, slug) {
    await click('#admin-folder-import');
    await until(async () => {
      if (existsSync(path.join(destination(kind, slug), 'index.md'))) return true;
      const problem = await evaluate(`document.querySelector('#admin-folder-status[data-error="true"]')?.textContent`);
      if (problem) throw new Error(problem);
      return false;
    }, `Write ${kind}/${slug}`);
    await waitForPage(`document.querySelector('#admin-folder-status a')?.getAttribute('href') === ${JSON.stringify(`${base}/${kind}/${slug}/`)} && ${canLeave}`, `Show the ${kind}/${slug} receipt and release the navigation guard`);
  }

  await call('Page.enable');
  await call('Runtime.enable');
  await call('Network.enable', { maxPostDataSize: 256 * 1024 });
  await setWidth(1440);
  await admin();
  await click(`#admin-files button[data-path="${profile}"]`);
  await waitForPage(`document.querySelector('#admin-path').value === '${profile}'`, 'Load the profile editor');
  const modifiedProfile = originalProfile + '\n# Unsaved browser fixture\n';
  await fill('#admin-content', modifiedProfile);
  await waitForPage("/unsaved/i.test(document.querySelector('#admin-editor-state').textContent)", 'Show an English dirty-editor status');
  await click('[data-language-toggle]');
  await waitForPage("document.documentElement.lang === 'zh-CN' && /[\u4e00-\u9fff]/.test(document.querySelector('#admin-editor-state').textContent)", 'Translate the dirty-editor status');
  assert.equal(await evaluate("document.querySelector('#admin-content').value"), modifiedProfile.replace(/\r\n/g, '\n'));
  await click('[data-language-toggle]');
  await waitForPage("document.documentElement.lang === 'en' && /unsaved/i.test(document.querySelector('#admin-editor-state').textContent)", 'Restore English without losing edits');
  await setWidth(390);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, 'Local admin should fit a 390px viewport');
  await fill('#admin-content', originalProfile);
  await waitForPage("document.querySelector('#admin-editor-state').textContent.includes('No unsaved changes.')", 'Treat the original CRLF text as unmodified');
  await click('#admin-save');
  // Saving a watched file can reload the page before its transient status is visible.
  await until(() => saves.length === 1, 'Save unmodified profile');
  assert.equal(saves[0], 200);
  assert.equal(await readFile(profileFile, 'utf8'), originalProfile);
  checks.push('Editor dirty state translates without losing text, an unchanged CRLF save preserves bytes, and local admin fits a mobile viewport');

  await admin();
  assert.equal(await evaluate(canLeave), true);
  await selectDirectory(researchFolder);
  await plan(research);
  assert.equal(await evaluate(canLeave), false, 'A reviewed folder plan should guard against an accidental reload.');
  assert.equal(existsSync(destination('research', research)), false);
  assert.equal(existsSync(destination('logs', research)), false);
  assert.equal(existsSync(path.join(site, 'public/uploads/research', research)), false);
  assert.deepEqual((await readdir(site)).filter(name => name.startsWith('.upload-')), []);
  const researchPlan = await evaluate("document.querySelector('#admin-folder-plan').textContent");
  assert.match(researchPlan, /frames\.fits/);
  assert.match(researchPlan, /2026-10-17/);
  assert.doesNotMatch(researchPlan, /MarkerLocalDraftMustStayLocal|2026-10-18/);
  await apply('research', research);
  const canonicalLog = path.join(destination('logs', research), researchLog);
  assert.match(await readFile(canonicalLog, 'utf8'), /Alignment checkpoint/);
  const originals = path.join(site, 'public/uploads/research', research);
  assert.equal(await readFile(path.join(originals, 'logs', researchLog), 'utf8'), publicLog);
  assert.equal(existsSync(path.join(originals, 'logs', draftLog)), false);
  assert.equal(existsSync(path.join(originals, 'data/frames.fits')), false);
  const researchRequests = imports.filter(item => item.payload.kind === 'research');
  assert.equal(researchRequests.length, 2);
  assert.equal(researchRequests[0].payload.sourceLabel, 'Solar Folder QA');
  assert.ok(researchRequests[0].payload.files.some(file => file.path === 'data/frames.fits' && file.omit === true && !Object.hasOwn(file, 'data')));
  assert.deepEqual(researchRequests[0].payload, researchRequests[1].payload);
  checks.push('Directory input previews without writing, protects the review until saved, preserves log bytes, and excludes private logs and raw FITS');

  const adminAPI = `${dev.origin}${base}/api/local-admin`;
  const session = await (await fetch(`${adminAPI}/session/`)).json();
  const conflict = await fetch(`${adminAPI}/import/preview/`, {
    method: 'POST', headers: { Origin: dev.origin, 'X-Local-Admin-Token': session.csrfToken, 'Content-Type': 'application/json' },
    body: JSON.stringify(researchRequests[0].payload),
  });
  assert.ok(!conflict.ok, 'A duplicate target should not produce another valid import plan.');
  assert.equal(await readFile(path.join(originals, 'logs', researchLog), 'utf8'), publicLog);
  const publicLogRoute = `/research/${research}/logs/${researchLog.replace(/\.md$/, '')}/`;
  assert.ok(researchPlan.includes(publicLogRoute), 'The plan reports the canonical dated log route.');
  checks.push('A duplicate preview cannot replace an existing import, and its plan shows the canonical dated log route');

  await admin();
  await fill('#admin-folder-form [name="kind"]', 'notes');
  await fill('#admin-folder-form [name="semester"]', '2026 Fall');
  await selectDirectory(notesFolder);
  await plan(notes);
  await fill('#admin-folder-form [name="description"]', 'Revised course fixture.');
  assert.equal(await evaluate("document.querySelector('#admin-folder-import').disabled"), true);
  assert.equal(existsSync(destination('notes', notes)), false);
  await plan(notes);
  await apply('notes', notes);
  const noteIndex = await readFile(path.join(destination('notes', notes), 'index.md'), 'utf8');
  assert.match(noteIndex, /2026 Fall/);
  assert.match(noteIndex, /Revised course fixture/);
  assert.match(await readFile(path.join(destination('notes', notes), 'files/Lectures/波动.md'), 'utf8'), /Plasma waves/);
  checks.push('Notes folder keeps nested chapter paths and changing metadata requires a fresh preview');

  await admin();
  await setWidth(1440);
  await fill('#admin-folder-form [name="kind"]', 'projects');
  const drop = await evaluate(`(() => {
    const zone = document.querySelector('#admin-dropzone');
    zone.scrollIntoView({ block: 'center', behavior: 'instant' });
    const rect = zone.getBoundingClientRect();
    const x = Math.round(rect.x + rect.width / 2);
    const y = Math.round(rect.y + rect.height / 2);
    if (!zone.contains(document.elementFromPoint(x, y))) throw new Error('The folder drop target is outside the browser viewport.');
    return { x, y };
  })()`);
  const drag = { ...drop, data: { items: [], files: [projectFolder], dragOperationsMask: 1 } };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await call('Input.dispatchDragEvent', { ...drag, type });
  await plan(project);
  await apply('projects', project);
  assert.equal(await readFile(path.join(site, 'public/uploads/projects', project, 'src/align.py'), 'utf8'), 'print("synthetic project")\n');
  assert.equal(await readFile(profileFile, 'utf8'), originalProfile);
  checks.push('A native Chromium directory drop imports a Project and preserves the independent text editor file');

  async function prepareTextTemplate() {
    await admin();
    await fill('#admin-entry-form [name="kind"]', 'notes');
    await fill('#admin-entry-form [name="title"]', 'Manual note fixture');
    await fill('#admin-entry-form [name="semester"]', '2026 Fall');
    await evaluate("document.querySelector('#admin-entry-form').requestSubmit()");
    await waitForPage("document.querySelector('#admin-path').value === 'src/content/notes/manual-note-fixture/index.md'", 'Prepare the text-only template');
  }
  const manualNote = path.join(destination('notes', 'manual-note-fixture'), 'index.md');
  await prepareTextTemplate();
  assert.equal(existsSync(manualNote), false);
  await click('#admin-save');
  await until(() => saves.length === 2, 'Save the text-only template');
  assert.equal(saves[1], 200);
  await waitForPage(canLeave, 'Release the text editor guard after saving');
  const savedTemplate = await readFile(manualNote, 'utf8');
  assert.match(savedTemplate, /Manual note fixture/);
  await prepareTextTemplate();
  const beforeConflict = badResponses.length;
  await click('#admin-save');
  await until(() => saves.length === 3, 'Reject the second text-only create');
  assert.equal(saves[2], 409);
  assert.equal(await readFile(manualNote, 'utf8'), savedTemplate);
  assert.deepEqual(badResponses.splice(beforeConflict), [{ url: `${adminAPI}/save/`, status: 409 }]);
  await fill('#admin-content', '');
  await waitForPage(canLeave, 'Discard the rejected synthetic duplicate template');
  checks.push('Text-only templates save independently, and a second create leaves the original file intact');

  if (process.argv.includes('--static')) {
    await stop(dev.child);
    const build = astroProcess(['build', '--force'], dev.origin);
    const [exitCode] = await once(build.child, 'exit');
    assert.equal(exitCode, 0, build.output());
    preview = await startSite('preview');
    await go('/admin/', preview.origin);
    assert.equal(await evaluate("document.querySelector('[data-admin-root]').dataset.local"), 'false');
    assert.equal(await evaluate("Boolean(document.querySelector('#admin-folder-form,#admin-entry-form,#admin-save,input[type=file]'))"), false);
    assert.equal((await fetch(`${preview.origin}${base}/api/local-admin/session/`)).status, 404);
    await go(publicLogRoute, preview.origin);
    assert.match(await evaluate("document.querySelector('main').textContent"), /Reviewed a synthetic local alignment/);
    assert.equal((await fetch(`${preview.origin}${base}/research/${research}/logs/${draftLog.replace(/\.md$/, '')}/`)).status, 404);
    checks.push('Built site serves the imported public dated log, omits its private counterpart, and exposes no writable Admin form or API');
  }

  assert.deepEqual(errors, [], 'Browser errors');
  assert.deepEqual(badResponses, [], 'Failed browser requests');
  console.log(JSON.stringify({ passed: true, checks, isolated: true }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ checks, errors, badResponses, isolatedSite: site, serverLog: (preview ?? dev)?.output().slice(-4000) }, null, 2));
  throw error;
} finally {
  socket?.close();
  await Promise.all([stop(browser), stop(preview?.child), stop(dev?.child)]);
  const target = await realpath(scratch);
  assert.equal(path.dirname(target), artifacts);
  assert.match(path.basename(target), /^admin-folder-qa-/);
  await rm(target, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
}
