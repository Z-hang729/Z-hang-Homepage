import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

// Only the disposable site copy is saved by this test. Never use a real owner
// browser profile or publish its fixtures to the main website / GitHub.
const root = process.cwd();
const archiveOnly = process.argv.includes('--archive-only');
const qa = path.join(root, '.local', 'qa');
const isolated = path.join(root, '.local', `owner-browser-site-${Date.now()}`);
const portReservation = createServer();
await new Promise(resolve => portReservation.listen(0, '127.0.0.1', resolve));
const serverPort = portReservation.address().port;
await new Promise(resolve => portReservation.close(resolve));
const origin = 'http://127.0.0.1:' + serverPort;
let debugOrigin;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = file => crypto.createHash('sha256').update(readFileSync(file)).digest('hex');
const mainFiles = ['src/data/profile.yaml', 'src/data/homepage.yaml'];
const baseline = new Map(mainFiles.map(file => [file, hash(path.join(root, file))]));
const initialCounts = Object.fromEntries(['research','notes','projects'].map(kind => [kind, readdirSync(path.join(root,'src/content',kind),{withFileTypes:true}).filter(entry => entry.isDirectory() && ['index.md','index.mdx'].some(name => existsSync(path.join(root,'src/content',kind,entry.name,name)))).length]));
mkdirSync(qa, { recursive: true });
mkdirSync(isolated, { recursive: true });
for (const folder of ['src', 'public', 'scripts']) cpSync(path.join(root, folder), path.join(isolated, folder), { recursive: true });
for (const file of ['astro.config.mjs', 'package.json', 'tsconfig.json']) cpSync(path.join(root, file), path.join(isolated, file));
// Reuse installed libraries without exposing the rest of the parent workspace.
// Vite needs this explicit allowance for KaTeX font files in the shared install.
const configFile = path.join(isolated, 'astro.config.mjs');
writeFileSync(configFile, readFileSync(configFile, 'utf8').replace('vite: { plugins:', `vite: { server: { fs: { allow: [${JSON.stringify(isolated)}, ${JSON.stringify(path.join(root, 'node_modules'))}] } }, plugins:`));
const astroBin = JSON.parse(readFileSync(path.join(root, 'node_modules/astro/package.json'), 'utf8')).bin.astro;
const server = spawn(process.execPath, [path.join(root, 'node_modules/astro', astroBin), 'dev', '--host', '127.0.0.1', '--port', String(serverPort), '--force'], {
  cwd: isolated, env: { ...process.env, SITE_BASE_PATH: '/', PUBLIC_OWNER_BACKEND_URL: '' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
let serverOutput = '', browser, socket, targetId;
server.on('error', error => { serverOutput += '\nSpawn failed: ' + error.message; });
server.stdout.on('data', value => { serverOutput += value; });
server.stderr.on('data', value => { serverOutput += value; });
const results = { isolated, checks: [], errors: [], badResponses: [] };
try {
  for (let attempt = 0; attempt < 480; attempt++) {
    try { if ((await fetch(origin + '/owner/')).ok) break; } catch {}
    if (server.exitCode !== null) throw new Error('Isolated Astro failed: ' + serverOutput);
    await pause(250);
    if (attempt === 479) throw new Error('Isolated Astro unavailable: ' + serverOutput);
  }
  const executable = [process.env.BROWSER_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(Boolean).find(existsSync);
  if (!executable) throw new Error('Set BROWSER_PATH to Chrome / Chromium.');
  const browserProfile = path.join(qa,'owner-test-profile-'+Date.now());
  browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${browserProfile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  for (let attempt = 0; attempt < 100; attempt++) { try { const port=Number(readFileSync(path.join(browserProfile,'DevToolsActivePort'),'utf8').split('\n')[0]); if(port){debugOrigin='http://127.0.0.1:'+port;break;} } catch {} await pause(150); }
  if (!debugOrigin) throw new Error('The isolated test browser did not start.');
  const target = await (await fetch(debugOrigin + '/json/new?about:blank', { method: 'PUT' })).json();
  targetId = target.id;
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let serial = 0;
  const pending = new Map();
  const call = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id) { const request = pending.get(message.id); if (!request) return; pending.delete(message.id); message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result); }
    else if (message.method === 'Runtime.exceptionThrown') results.errors.push(message.params.exceptionDetails);
    else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') results.errors.push(message.params.args.map(item => item.value || item.description));
    else if (message.method === 'Network.responseReceived' && message.params.response.status >= 400) results.badResponses.push({ url: message.params.response.url, status: message.params.response.status });
    else if (message.method === 'Page.javascriptDialogOpening') call('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  };
  const evaluate = async expression => { const reply = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (reply.exceptionDetails) throw new Error(JSON.stringify(reply.exceptionDetails)); return reply.result.value; };
  const until = async (expression, label = expression, attempts = 150) => { for (let attempt = 0; attempt < attempts; attempt++) { try { if (await evaluate(expression)) return; } catch (error) { if (!/context.*destroyed|Cannot find context/i.test(error.message)) throw error; } await pause(100); } throw new Error('Timed out: ' + label + '\n' + await evaluate('document.body.innerText.slice(-2000)')); };
  const go = async route => { await call('Page.navigate', { url: origin + route }); await until(`location.href === ${JSON.stringify(origin + route)} && document.readyState === 'complete' && Boolean(document.querySelector('main'))`, 'navigate ' + route); };
  const click = async (label, scope = 'document') => { assert.equal(await evaluate(`(() => {const button=[...${scope}.querySelectorAll('button,a')].find(node=>node.textContent.trim()===${JSON.stringify(label)});if(!button)return false;button.click();return true;})()`), true, 'Button missing: ' + label); };
  const activeDialog = '[...document.querySelectorAll("dialog[open]")].at(-1)';
  const fill = async (label, value) => { assert.equal(await evaluate(`(() => {const field=[...${activeDialog}.querySelectorAll('label')].find(node=>node.querySelector('span')?.textContent===${JSON.stringify(label)});const input=field?.querySelector('input,textarea,select');if(!input)return false;input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`), true, 'Field missing: ' + label); };
  const selectFiles = async (selector, files) => { const {root: documentNode}=await call('DOM.getDocument'); const {nodeId}=await call('DOM.querySelector',{nodeId:documentNode.nodeId,selector}); assert(nodeId,'File input missing: '+selector); await call('DOM.setFileInputFiles',{nodeId,files}); };
  const assertModalFits = async label => { assert.equal(await evaluate(`(() => {const dialog=${activeDialog};const rect=dialog.getBoundingClientRect();return rect.left>=-1&&rect.right<=innerWidth+1&&dialog.scrollWidth<=dialog.clientWidth+1;})()`),true,label+' mobile overflow'); };
  const screenshot = async name => { const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); writeFileSync(path.join(qa, name + '.png'), Buffer.from(data, 'base64')); };
  const width = async value => { await call('Emulation.setDeviceMetricsOverride', { width: value, height: 900, deviceScaleFactor: 1, mobile: value < 600 }); };
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable');
  await call('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
  await width(1440); await go('/');
  assert.equal(await evaluate(`Boolean(document.querySelector('.owner-toolbar,.owner-inline-trigger,.owner-card-controls'))`), false);
  await screenshot('phase2-public-desktop');
  await width(390); await go('/');
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, 'Public mobile overflow');
  assert.equal(await evaluate(`Boolean(document.querySelector('.owner-toolbar,.owner-inline-trigger,.owner-card-controls'))`), false);
  await screenshot('phase2-public-mobile'); results.checks.push('Visitor desktop/mobile has no editing controls or page overflow');
  const cards = "[...document.querySelectorAll('[data-owner-archive] [data-cards] > [data-card]')]";
  const visitorArchives = async () => {
    for (const kind of ['research', 'notes', 'projects']) {
      await go('/' + kind + '/');
      assert.equal(await evaluate(`Boolean(document.querySelector('body.owner-active,.owner-toolbar,.owner-card-controls,.owner-archive-controls'))`), false, kind + ' has no visitor editing controls');
      assert.equal(await evaluate(`document.querySelector('[data-entry-scope="published"]')?.getAttribute('aria-pressed')`), 'true');
      assert.equal(await evaluate(`${cards}.length > 0 && ${cards}.every(card =>
        card.dataset.archiveDemo === String(Boolean(card.querySelector('.demo-tag'))) &&
        card.checkVisibility() === (card.dataset.archiveDemo === 'false'))`), true, kind + ' defaults to non-demo cards');
    }
  };
  await width(1440);
  if (archiveOnly) await visitorArchives();
  await go('/owner/');
  await until(`Boolean(document.querySelector('[data-owner-local-login]'))`);
  // The development server may be optimizing dependencies during the first
  // lazy import. Wait for the real bootstrap readiness signal before input.
  await until(`document.documentElement.dataset.ownerReady==='true'`, 'Owner bootstrap ready', 550);
  await evaluate(`document.querySelector('[data-owner-local-login]').click()`);
  await until(`document.querySelector('[data-owner-workspace]')?.hidden===false && Boolean(document.querySelector('.owner-toolbar'))`, 'Local sign in');
  assert.equal(await evaluate(`document.querySelector('.owner-mode-label').textContent`), 'LOCAL EDIT');
  await screenshot('phase2-owner-workspace'); results.checks.push('Local workspace explicitly identifies local mode');
  if (archiveOnly) {
    // Activate the actual local editor in the disposable site. No save to disk.
    for (const kind of ['research', 'notes', 'projects']) {
      await go('/' + kind + '/');
      await until(`Boolean(document.querySelector('body.owner-active .owner-archive-controls')) &&
        ${cards}.every(card => card.querySelector('.owner-card-controls button')?.checkVisibility())`, kind + ' has visible edit controls for every card');
      const order = await evaluate(`${cards}.map(card => ({slug:card.dataset.ownerSlug, date:card.dataset.archiveStart}))`);
      assert(order.length > 0);
      await click('Timeline', "document.querySelector('[data-owner-archive]')");
      await until(`document.querySelector('[data-cards]').dataset.layout === 'timeline'`);
      assert.deepEqual(await evaluate(`${cards}.filter(card => card.checkVisibility()).map(card => card.dataset.ownerSlug)`),
        [...order].sort((a, b) => b.date.localeCompare(a.date)).map(card => card.slug), kind + ' timeline shows every entry in date order');
      await click('Grid', "document.querySelector('[data-owner-archive]')");
      assert.deepEqual(await evaluate(`${cards}.filter(card => card.checkVisibility()).map(card => card.dataset.ownerSlug)`),
        order.map(card => card.slug), kind + ' restores the original grid');
    }
    // Changing display order must leave the body alone, including on CRLF checkouts.
    const examples = await evaluate(`${cards}.filter(card => card.dataset.archiveDemo === 'true').map(card => card.dataset.ownerSlug)`);
    const checkOrderEdit = async extension => {
      const project = slug => path.join(isolated, 'src/content/projects', slug, 'index.' + extension);
      const example = examples.find(slug => existsSync(project(slug)));
      assert(example, 'Expected an editable .' + extension + ' example');
      const original = hash(project(example));
      const edit = `document.querySelector('[data-card][data-owner-slug="${example}"] .owner-card-controls button')`;
      const openExample = async () => {
        await evaluate(`${edit}.focus(); ${edit}.click()`);
        await until(`${activeDialog}?.getAttribute('aria-label')?.startsWith('Edit ')`, 'Demo editor opens after reordering');
      };
      const closed = `!document.querySelector('dialog[open]') && document.activeElement === ${edit}`;
      const displayOrder = `[...${activeDialog}.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === 'Display order').querySelector('input').value`;
      await openExample();
      const originalOrder = await evaluate(displayOrder);
      const draftOrder = String(Number(originalOrder) + 1);
      await fill('Display order', draftOrder);
      await click('Save to draft', activeDialog);
      await until(`${closed} && document.querySelector('[data-owner-change-count]').textContent === '1 changes'`, 'Draft staged and focus returned to Edit');
      await openExample();
      assert.equal(await evaluate(displayOrder), draftOrder);
      await click('Close', activeDialog);
      await until(closed, 'Editor closed and focus restored');
      await click('Undo', "document.querySelector('.owner-toolbar')");
      await until(`document.querySelector('[data-owner-change-count]').textContent === '0 changes'`, 'Display order edit undone');
      await openExample();
      assert.equal(await evaluate(displayOrder), originalOrder);
      await click('Close', activeDialog);
      await until(closed, 'Focus restored after verifying Undo');
      assert.equal(hash(project(example)), original, 'Draft leaves the original .' + extension + ' file unchanged');
    };
    await checkOrderEdit('md');
    await checkOrderEdit('mdx');
    await click('Exit', "document.querySelector('.owner-toolbar')");
    await until(`location.pathname === '/' && document.readyState === 'complete' && !sessionStorage.getItem('zh-owner-active')`, 'Exit local editor');
    await visitorArchives();
    results.checks.push('All archives isolate visitors before and after local editing, retain controls and sorting, and allow staging and undoing an example display order');
  } else {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=', 'base64');
  // The focused mode uses the same browser and normal save workflow.
  if (!process.argv.includes('--research-folder')) {
  const dashboardStats = await evaluate(`Object.fromEntries([...document.querySelectorAll('.owner-stat')].map(node=>[node.querySelector('span').textContent,node.querySelector('strong').textContent]))`);
  assert.equal(dashboardStats.Research, String(initialCounts.research));
  assert.equal(dashboardStats['Course notes'], String(initialCounts.notes));
  assert.equal(await evaluate(`[...document.querySelectorAll('.owner-stat')].find(node=>node.querySelector('span').textContent==='Active projects').querySelector('small').textContent`), `${initialCounts.projects} projects total`);
  assert.equal(dashboardStats['Repository size'],'Unavailable');assert.match(dashboardStats['Uploaded assets'],/^\d/);
  assert.equal(await evaluate(`document.querySelector('[data-owner-pages-status]').textContent`),'Pages: Local development');
  assert.equal(await evaluate(`[...document.querySelectorAll('.owner-dashboard-publishing a')].some(node=>node.textContent==='View Actions'&&node.href==='https://github.com/Z-hang729/Z-hang-Homepage/actions')`),true);
  const initialAssetSize=dashboardStats['Uploaded assets'];
  results.checks.push('Dashboard counts match existing content; asset size is separate from unavailable GitHub repository size and deployment');
  await go('/'); await until(`Boolean(document.querySelector('.owner-inline-trigger'))`, 'Restore local edit session');
  await evaluate(`document.querySelector('[data-owner-field="heroFirstLine"] + .owner-inline-trigger').click()`);
  const inline = await evaluate(`document.querySelector('[data-owner-field="heroFirstLine"] input')?.value`);
  assert.equal(typeof inline, 'string');
  await evaluate(`document.querySelector('[data-owner-field="heroFirstLine"] input').value='QA: one quiet draft';document.querySelector('[data-owner-field="heroFirstLine"] .owner-primary').click()`);
  await until(`document.querySelector('[data-owner-field="heroFirstLine"]')?.textContent==='QA: one quiet draft' && document.querySelector('[data-owner-change-count]')?.textContent==='1 changes'`, 'Inline draft save');
  assert.equal(hash(path.join(isolated, 'src/data/profile.yaml')), baseline.get('src/data/profile.yaml'), 'Draft wrote source before publish');
  const previousDocument = await evaluate('performance.timeOrigin');
  await call('Page.reload'); await until(`performance.timeOrigin!==${previousDocument} && document.readyState==='complete' && document.querySelector('[data-owner-field="heroFirstLine"]')?.textContent==='QA: one quiet draft' && Boolean(document.querySelector('[data-owner-field="heroFirstLine"] + .owner-inline-trigger'))`, 'Draft refresh recovery');
  await evaluate(`document.querySelector('[data-owner-field="heroFirstLine"] + .owner-inline-trigger').click()`);
  await until(`Boolean(document.querySelector('[data-owner-field="heroFirstLine"] input'))`);
  await evaluate(`document.querySelector('[data-owner-field="heroFirstLine"] input').value='QA: undo this';document.querySelector('[data-owner-field="heroFirstLine"] .owner-primary').click()`);
  await until(`document.querySelector('[data-owner-field="heroFirstLine"]')?.textContent==='QA: undo this'`);
  await click('Undo', `document.querySelector('.owner-toolbar')`);
  await until(`document.querySelector('[data-owner-field="heroFirstLine"]')?.textContent==='QA: one quiet draft'`);
  await click('Discard', `document.querySelector('.owner-toolbar')`);
  await until(`document.querySelector('[data-owner-change-count]')?.textContent==='0 changes'`);
  results.checks.push('Inline draft changes stay off disk, restore after refresh, undo and discard');
  await go('/owner/'); await until(`document.querySelector('[data-owner-workspace]')?.hidden===false`);
  for (const kind of ['research', 'notes', 'projects']) {
    await click('New ' + kind, `document.querySelector('[data-owner-workspace]')`);
    await until(`Boolean(document.querySelector('dialog[open] .owner-markdown-source'))`);
    await fill('Title', 'QA ' + kind); await fill('Short description', 'Disposable browser fixture.'); await fill('URL slug (leave blank to generate)', 'qa-' + kind);
    if (kind === 'notes') { await fill('Course name', 'QA course'); await fill('Semester', '2026 Fall'); }
    const markdown = ['## Question', '', 'A browser QA fixture.', '', '$$', '\\nabla\\cdot\\mathbf B=0', '$$', '', '| Quantity | Value |', '| --- | --- |', '| Units | SI |', '', '```python', 'print("qa")', '```'].join('\n');
    await evaluate(`(() => {const source=document.querySelector('dialog[open] .owner-markdown-source');source.value=${JSON.stringify(markdown)};source.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await until(`Boolean(document.querySelector('dialog[open] .owner-markdown-preview .katex')) && Boolean(document.querySelector('dialog[open] .owner-markdown-preview table')) && Boolean(document.querySelector('dialog[open] .owner-markdown-preview pre code'))`, 'Live Markdown/math/table/code preview');
    await click('Save to draft', `document.querySelector('dialog[open]')`);
    await until(`!document.querySelector('dialog[open]') && [...document.querySelectorAll('.owner-entry-row h3')].some(node=>node.textContent==='QA ${kind}')`, 'Create ' + kind);
    }
  await click('Homepage layout', `document.querySelector('[data-owner-workspace]')`);
  await until(`document.querySelector('dialog[open]')?.getAttribute('aria-label')==='Homepage sections'`);
  await evaluate(`(() => {const list=document.querySelector('dialog[open] .owner-section-order');const row=list.children[2];[...row.querySelectorAll('button')].find(node=>node.textContent==='Up').click();})()`);
  await click('Save layout to draft', `document.querySelector('dialog[open]')`);
  await until(`!document.querySelector('dialog[open]')`);
  await click('Review & save', `document.querySelector('.owner-toolbar')`);
  await until(`document.querySelectorAll('dialog[open] .owner-review-file').length===4`, 'Batch review');
  const reviewed = await evaluate(`[...document.querySelectorAll('dialog[open] .owner-review-file summary')].map(node=>node.textContent)`);
  assert(reviewed.some(value => value.includes('homepage.yaml'))); assert(reviewed.some(value => value.includes('qa-research')));
  await screenshot('phase2-owner-batch-review'); results.checks.push('Research, course note and project forms create drafts; section reorder joins one reviewed batch');
  await click('Confirm local save', `document.querySelector('dialog[open]')`);
  // A watched source save can reload Astro before its transient dialog remains
  // visible. Require the explicit recovered receipt and cleared draft instead.
  await until(`document.querySelector('[data-owner-change-count]')?.textContent==='0 changes' && (document.querySelector('dialog[open]')?.getAttribute('aria-label')==='Saved locally' || Boolean(document.querySelector('[data-owner-last-saved="saved-local"]')))`, 'Isolated local publish and recovered receipt', 300);
  assert(existsSync(path.join(isolated, 'src/content/research/qa-research/index.md')));
  assert(existsSync(path.join(isolated, 'src/content/notes/qa-notes/index.md')));
  assert(existsSync(path.join(isolated, 'src/content/projects/qa-projects/index.md')));
  assert.notEqual(hash(path.join(isolated, 'src/data/homepage.yaml')), baseline.get('src/data/homepage.yaml'));
  const savedReceipt = await evaluate(`(async()=>{const {readDraft}=await import('/src/owner/draft-store.js');const draft=await readDraft('local:'+location.origin);return {phase:draft?.confirmedPublication?.phase,changes:draft?.changes?.length,pending:Boolean(draft?.pendingPublication)};})()`);
  assert.deepEqual(savedReceipt, { phase: 'saved-local', changes: 0, pending: false });
  assert.equal(await evaluate(`document.querySelector('dialog[open]')?.getAttribute('aria-label')==='Saved draft needs review'`), false);
  await screenshot('phase2-owner-saved');
  results.checks.push('One local publish saves complete batch to disposable copy, with no GitHub/deployment claim');
  await evaluate(`document.querySelector('dialog[open]')?.close()`);
  await width(390); await go('/owner/'); await until(`document.querySelector('[data-owner-workspace]')?.hidden===false`);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), true, 'Owner mobile overflow');
  await screenshot('phase2-owner-mobile'); results.checks.push('Owner workspace mobile has no page overflow');
  await width(1440);
  const fixtures = path.join(qa, 'upload-fixtures'); mkdirSync(fixtures, { recursive: true });
  // The displayed dashboard size rounds to tenths of a MiB for the current archive.
  writeFileSync(path.join(fixtures, 'README.md'), '# Browser upload fixture\n\nOriginal file preserved.\n\n' + 'Fixture padding.\n'.repeat(8192));
  writeFileSync(path.join(fixtures, 'qa-cover.png'), png);
  writeFileSync(path.join(fixtures, 'wrong-mime.txt'), png);
  cpSync(path.join(root, 'public/documents/demo-handout.pdf'), path.join(fixtures, 'qa-paper.pdf'));
  await click('Upload', `document.querySelector('.owner-toolbar')`);
  await until(`${activeDialog}?.getAttribute('aria-label')==='Upload files or a folder'`);
  await selectFiles('dialog[open] input[type="file"]:not([webkitdirectory])', ['README.md','qa-cover.png','qa-paper.pdf'].map(file=>path.join(fixtures,file)));
  await until(`document.querySelectorAll('.owner-upload-file:not(.owner-upload-rejected)').length===3 && ${activeDialog}.innerText.includes('3 accepted · 0 excluded')`, 'Real three-file input accepts Markdown, PNG and PDF');
  await width(390); await assertModalFits('Upload'); await screenshot('phase2-owner-upload-mobile'); await width(1440);
  await click('Add to draft', activeDialog); await until(`!document.querySelector('dialog[open]')`);
  assert.equal(existsSync(path.join(isolated, 'public/uploads/files/qa-cover.png')), false, 'Upload draft wrote source before publish');
  assert.notEqual(await evaluate(`[...document.querySelectorAll('.owner-stat')].find(node=>node.querySelector('span').textContent==='Uploaded assets').querySelector('strong').textContent`),initialAssetSize,'Dashboard asset size includes unpublished uploads');
  await click('Files', `document.querySelector('.owner-toolbar')`);
  await until(`document.querySelector('.owner-file-manager-list')?.innerText.includes('qa-cover.png')`);
  for (const name of ['README.md','qa-cover.png','qa-paper.pdf']) assert.equal(await evaluate(`[...document.querySelectorAll('.owner-file-manager-row strong')].some(node=>node.textContent===${JSON.stringify(name)})`),true,'Missing uploaded file '+name);
  await click('Rename / Move', `[...document.querySelectorAll('.owner-file-manager-row')].find(node=>node.querySelector('strong')?.textContent==='qa-cover.png')`);
  await until(`${activeDialog}?.getAttribute('aria-label')==='Rename or move a file'`);
  await fill('New path below uploads/', 'images/qa-cover-renamed.png'); await fill('Type the original filename qa-cover.png', 'qa-cover.png');
  await click('Move in draft', activeDialog); await until(`[...document.querySelectorAll('.owner-file-manager-row strong')].some(node=>node.textContent==='qa-cover-renamed.png')`);
  assert.equal(await evaluate(`[...document.querySelectorAll('.owner-file-manager-row strong')].some(node=>node.textContent==='qa-cover.png')`),false);
  await click('Replace', `[...document.querySelectorAll('.owner-file-manager-row')].find(node=>node.querySelector('strong')?.textContent==='qa-cover-renamed.png')`);
  await until(`${activeDialog}?.getAttribute('aria-label')==='Replace qa-cover-renamed.png'`);
  await selectFiles('input[aria-label="Replacement for qa-cover-renamed.png"]', [path.join(fixtures,'wrong-mime.txt')]);
  await until(`${activeDialog}.querySelector('.owner-form-status')?.dataset.error==='true' && ${activeDialog}.innerText.includes('No valid replacement selected.')`, 'Replacement rejects incorrect MIME');
  await evaluate(`${activeDialog}.close()`); await screenshot('phase2-owner-files'); await evaluate(`${activeDialog}.close()`);
  results.checks.push('Real file input stages README/PNG/PDF; Files lists originals; rename works; replacement rejects incorrect MIME');

  const qaCourse = `[...document.querySelectorAll('.owner-entry-row')].find(node=>node.querySelector('h3')?.textContent==='QA notes')`;
  await click('Notes', qaCourse); await until(`${activeDialog}?.getAttribute('aria-label')==='Reading notes: QA notes'`);
  await click('Add chapter', activeDialog); await until(`${activeDialog}?.getAttribute('aria-label')==='Add reading note to QA notes'`);
  await fill('Title','QA child reading'); await fill('Short description','A disposable course reading page.'); await fill('Internal reading filename (for example Lectures/01.md)','Lectures/01.md');
  await evaluate(`(() => {const input=${activeDialog}.querySelector('.owner-markdown-source');input.value='## Reading question\\n\\nA browser-created course document.';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await width(390); await assertModalFits('Reading editor'); await screenshot('phase2-owner-note-editor-mobile'); await width(1440);
  await click('Save reading note to draft', activeDialog); await until(`!document.querySelector('dialog[open]')`);
  await click('Notes', qaCourse); await until(`${activeDialog}.innerText.includes('QA child reading')`);
  await click('Edit', activeDialog); await until(`${activeDialog}?.getAttribute('aria-label')==='Edit reading note: QA child reading'`);
  await fill('Title','QA child revised'); await click('Save reading note to draft',activeDialog); await until(`!document.querySelector('dialog[open]')`);
  await click('Notes', qaCourse); await until(`${activeDialog}.innerText.includes('QA child revised')`);
  await click('Delete', activeDialog); await until(`${activeDialog}?.getAttribute('aria-label')==='Delete reading note: QA child revised'`);
  await fill('Type the exact reading note title to confirm','wrong title'); await click('Delete reading note from draft',activeDialog);
  await until(`${activeDialog}.querySelector('.owner-form-status')?.dataset.error==='true'`, 'Reading deletion rejects wrong typed title');
  await fill('Type the exact reading note title to confirm','QA child revised'); await click('Delete reading note from draft',activeDialog);
  await until(`${activeDialog}?.getAttribute('aria-label')==='Reading notes: QA notes' && !${activeDialog}.innerText.includes('QA child revised')`);
  await evaluate(`${activeDialog}.close()`);
  results.checks.push('Course child note can be created and edited; deletion requires its exact typed title; mobile editor fits');
  await click('Review & save', `document.querySelector('.owner-toolbar')`); await until(`Boolean(document.querySelector('dialog[open] .owner-review-file'))`);
  await width(390); await assertModalFits('Publish review'); await screenshot('phase2-owner-review-mobile'); await width(1440);
  await click('Confirm local save',activeDialog);
  await until(`document.querySelector('[data-owner-change-count]')?.textContent==='0 changes' && (document.querySelector('dialog[open]')?.getAttribute('aria-label')==='Saved locally' || Boolean(document.querySelector('[data-owner-last-saved="saved-local"]')))`, 'Asset batch local save', 300);
  assert.equal(hash(path.join(isolated,'public/uploads/images/qa-cover-renamed.png')), hash(path.join(fixtures,'qa-cover.png')));
  assert.equal(hash(path.join(isolated,'public/uploads/files/qa-paper.pdf')), hash(path.join(fixtures,'qa-paper.pdf')));
  assert.equal(readFileSync(path.join(isolated,'public/uploads/files/README.md'),'utf8'), readFileSync(path.join(fixtures,'README.md'),'utf8'));
  assert.equal(existsSync(path.join(isolated,'public/uploads/files/qa-cover.png')),false);
  results.checks.push('Second local batch saves unchanged original asset bytes and renamed path to the disposable copy');

  await evaluate(`document.querySelector('dialog[open]')?.close()`);
  // Source-watcher reloads may follow a local save. Start the next independent
  // edit after an explicit navigation and verified restored editing session.
  await go('/owner/');await until(`document.querySelector('[data-owner-workspace]')?.hidden===false && Boolean(document.querySelector('.owner-toolbar'))`,'Ready for the next isolated editing batch');
  const courseFolder=path.join(fixtures,'QA folder course');mkdirSync(path.join(courseFolder,'Lectures'),{recursive:true});mkdirSync(path.join(courseFolder,'Figures'),{recursive:true});
  const courseOverview='# Actual course materials\n\n[Lecture](Lectures/01.md)\n\n[Handout](HW01.pdf)\n';
  const lecture='# First lecture\n\n$$\\nabla\\cdot\\mathbf B=0$$\n\n![Figure](../Figures/plot.png)\n';
  writeFileSync(path.join(courseFolder,'README.md'),courseOverview);writeFileSync(path.join(courseFolder,'Lectures','01.md'),lecture);writeFileSync(path.join(courseFolder,'Figures','plot.png'),png);cpSync(path.join(fixtures,'qa-paper.pdf'),path.join(courseFolder,'HW01.pdf'));
  await click('Upload folder',`document.querySelector('[data-owner-workspace]')`);await until(`${activeDialog}?.getAttribute('aria-label')==='Upload files or a folder'`);
  await fill('Upload to','notes');await evaluate(`[...${activeDialog}.querySelectorAll('label')].find(node=>node.querySelector('span')?.textContent==='Upload to').querySelector('select').dispatchEvent(new Event('change',{bubbles:true}))`);
  await until(`${activeDialog}.querySelector('.owner-upload-new-entry')?.hidden===false`);
  await selectFiles('dialog[open] input[type="file"][webkitdirectory]',[courseFolder]);
  await until(`document.querySelectorAll('.owner-upload-file:not(.owner-upload-rejected)').length===4 && !${activeDialog}.querySelector('.owner-primary').disabled`,'Actual directory picker reads all course files');
  assert.equal(await evaluate(`[...${activeDialog}.querySelectorAll('label')].find(node=>node.querySelector('span')?.textContent==='Title / Course name').querySelector('input').value`),'QA folder course');
  await click('Add to draft',activeDialog);await until(`${activeDialog}.querySelector('.owner-form-status')?.textContent.includes('semester')`,'New course requires confirmed semester');
  assert.equal(await evaluate(`document.querySelector('[data-owner-change-count]').textContent`),'0 changes');
  await fill('Semester','2026 Fall');await fill('Category','Space Physics');await width(390);await assertModalFits('New course folder import');await screenshot('phase2-owner-course-import-mobile');
  await click('Add to draft',activeDialog);await until(`!document.querySelector('dialog[open]') && [...document.querySelectorAll('.owner-entry-row h3')].some(node=>node.textContent==='QA folder course')`,'New course, files and readings join the draft');
  await width(1440);
  assert.equal(existsSync(path.join(isolated,'src/content/notes/qa-folder-course/index.md')),false,'Course import wrote a partial parent before publication');
  assert.equal(await evaluate(`[...document.querySelectorAll('.owner-stat')].find(node=>node.querySelector('span').textContent==='Course notes').querySelector('strong').textContent`),String(initialCounts.notes+2));
  await click('Review & save',`document.querySelector('.owner-toolbar')`);await until(`document.querySelectorAll('dialog[open] .owner-review-file').length===7`,'Parent, four originals and two reading copies are reviewed together');
  await click('Confirm local save',activeDialog);await until(`document.querySelector('[data-owner-change-count]')?.textContent==='0 changes' && Boolean(document.querySelector('[data-owner-last-saved="saved-local"]'))`,'One course import batch saves to the disposable copy',300);
  const savedCourse=readFileSync(path.join(isolated,'src/content/notes/qa-folder-course/index.md'),'utf8');assert.match(savedCourse,/semester: 2026 Fall/);assert.match(savedCourse,/category: Space Physics/);assert.match(savedCourse,/\/notes\/qa-folder-course\/files\/Lectures\/01\//);
  assert.equal(readFileSync(path.join(isolated,'public/uploads/notes/qa-folder-course/Lectures/01.md'),'utf8'),lecture);assert.equal(hash(path.join(isolated,'public/uploads/notes/qa-folder-course/HW01.pdf')),hash(path.join(courseFolder,'HW01.pdf')));
  assert.match(readFileSync(path.join(isolated,'src/content/notes/qa-folder-course/files/Lectures/01.md'),'utf8'),/\/uploads\/notes\/qa-folder-course\/Figures\/plot.png/);
  results.checks.push('A real folder picker creates a confirmed course, preserves originals, generates reading pages and saves one reviewed batch');


  await evaluate(`document.querySelector('dialog[open]')?.close()`);
  const qaProject=`[...document.querySelectorAll('.owner-entry-row')].find(node=>node.querySelector('h3')?.textContent==='QA projects')`;
  const originalProjectHash=hash(path.join(isolated,'src/content/projects/qa-projects/index.md'));
  await click('Edit',qaProject);await until(`Boolean(${activeDialog}.querySelector('input[aria-label="Choose cover image"]'))`);
  await selectFiles('dialog[open] input[aria-label="Choose cover image"]',[path.join(fixtures,'qa-cover.png')]);
  await until(`${activeDialog}.querySelector('.owner-image-preview img')?.naturalWidth>0 && ${activeDialog}.innerText.includes('Save to draft to include this image.')`,'Image picker previews valid original bytes');
  const coverURL=await evaluate(`[...${activeDialog}.querySelectorAll('label')].find(node=>node.querySelector('span')?.textContent==='Cover image URL').querySelector('input').value`);
  await width(390);await assertModalFits('Project cover picker');await screenshot('phase2-owner-cover-picker-mobile');await width(1440);
  assert.equal(await evaluate(`document.querySelector('[data-owner-change-count]').textContent`),'0 changes','Previewing an image must not stage or publish it');
  await click('Save to draft',activeDialog);await until(`document.querySelector('[data-owner-change-count]')?.textContent==='2 changes'`,'Cover image and project reference form one draft change');
  assert.equal(hash(path.join(isolated,'src/content/projects/qa-projects/index.md')),originalProjectHash);assert.equal(existsSync(path.join(isolated,'public',coverURL.replace(/^\//,''))),false);
  await click('Undo',`document.querySelector('.owner-toolbar')`);await until(`document.querySelector('[data-owner-change-count]')?.textContent==='0 changes'`,'Undo restores the project form before navigating');
  await go('/projects/');await until(`Boolean(document.querySelector('[data-owner-slug="qa-projects"] .owner-image-trigger'))`,'Card offers direct image editing');
  await evaluate(`document.querySelector('[data-owner-slug="qa-projects"] .owner-image-trigger').click()`);await until(`${activeDialog}?.getAttribute('aria-label')==='Edit Cover image'`);
  await selectFiles('dialog[open] input[aria-label="Choose cover image"]',[path.join(fixtures,'qa-cover.png')]);await until(`${activeDialog}.querySelector('.owner-image-preview img')?.naturalWidth>0`);
  await click('Save image to draft',activeDialog);await until(`document.querySelector('[data-owner-change-count]')?.textContent==='2 changes' && Boolean(document.querySelector('[data-owner-slug="qa-projects"] [data-owner-image="cover"] img'))`,'Direct card upload creates a visible draft');
  assert.equal(await evaluate(`document.querySelector('[data-owner-slug="qa-projects"] [data-owner-image="cover"] img').src.startsWith('blob:')`),true,'Draft image renders without a premature public URL request');
  await evaluate(`document.querySelector('[data-owner-slug="qa-projects"] .owner-image-trigger').click()`);await until(`${activeDialog}?.getAttribute('aria-label')==='Edit Cover image'`);
  await click('Delete',`${activeDialog}.querySelector('.owner-image-field')`);await click('Save image to draft',activeDialog);await until(`!document.querySelector('dialog[open]')`);
  await click('Undo',`document.querySelector('.owner-toolbar')`);await until(`document.querySelector('[data-owner-change-count]')?.textContent==='2 changes' && document.querySelector('[data-owner-slug="qa-projects"] [data-owner-image="cover"] img')?.hidden===false`,'Undo restores a removed draft cover');
  await click('Undo',`document.querySelector('.owner-toolbar')`);await until(`document.querySelector('[data-owner-change-count]')?.textContent==='0 changes'`,'Undo restores the original project and removes the unpublished image');
  assert.equal(hash(path.join(isolated,'src/content/projects/qa-projects/index.md')),originalProjectHash);
  results.checks.push('Cover upload previews original bytes; the form stages its asset and reference together; direct image removal and Undo keep source unchanged');

  await go('/about/');await until(`Boolean(document.querySelector('[data-owner-image="avatar"] + .owner-image-trigger'))`,'Avatar has a direct owner image control');
  const avatarImage = `document.querySelector('img[data-owner-image="avatar"], [data-owner-image="avatar"] img')`;
  await evaluate(`document.querySelector('[data-owner-image="avatar"] + .owner-image-trigger').click()`);await until(`${activeDialog}?.getAttribute('aria-label')==='Edit Avatar'`);
  await selectFiles('dialog[open] input[aria-label="Choose avatar"]',[path.join(fixtures,'qa-cover.png')]);await until(`${activeDialog}.querySelector('.owner-image-preview img')?.naturalWidth>0`);
  await click('Save image to draft',activeDialog);await until(`document.querySelector('[data-owner-change-count]')?.textContent==='2 changes' && ${avatarImage}?.src.startsWith('blob:')`,'Avatar and profile update remain a visible draft');
  assert.equal(hash(path.join(isolated,'src/data/profile.yaml')),baseline.get('src/data/profile.yaml'));
  await click('Undo',`document.querySelector('.owner-toolbar')`);await until(`document.querySelector('[data-owner-change-count]')?.textContent==='0 changes'`);
  assert.equal(hash(path.join(isolated,'src/data/profile.yaml')),baseline.get('src/data/profile.yaml'));
  results.checks.push('Direct avatar editing previews and stages a profile/image batch, then Undo restores the original profile without writing source');
  }

  await evaluate(`document.querySelector('dialog[open]')?.close()`);
  await go('/owner/'); await until(`document.querySelector('[data-owner-workspace]')?.hidden===false && Boolean(document.querySelector('.owner-toolbar'))`, 'Ready for research folder import');
  const researchFolder = path.join(qa, 'upload-fixtures', 'QA folder research');
  const researchSlug = 'qa-folder-research';
  const logName = '2026-09-10.md';
  const withheldName = '2026-09-11-local.md';
  const logTitle = 'QA folder observation log';
  const logText = ['\uFEFF---', 'kind: result', 'status: Completed', '---', '# ' + logTitle, '', '## Frames', '', '![Original plot](../Figures/plot.png)', ''].join('\r\n');
  const withheldText = '---\ndraft: true\n---\n# Withheld QA marker\n';
  const publicLogPath = `/research/${researchSlug}/logs/2026-09-10/`;
  const researchUploads = `/uploads/research/${researchSlug}`;
  mkdirSync(path.join(researchFolder, 'logs'), { recursive: true });
  mkdirSync(path.join(researchFolder, 'Figures'), { recursive: true });
  writeFileSync(path.join(researchFolder, 'README.md'), `# QA materials\n\n[Go to frames](logs/${logName}#frames)\n`);
  writeFileSync(path.join(researchFolder, 'logs', logName), logText);
  writeFileSync(path.join(researchFolder, 'logs', withheldName), withheldText);
  writeFileSync(path.join(researchFolder, 'Figures', 'plot.png'), png);
  await click('Import research folder', `document.querySelector('[data-owner-workspace]')`);
  await until(`${activeDialog}?.getAttribute('aria-label')==='Upload files or a folder'`);
  await selectFiles('dialog[open] input[type="file"][webkitdirectory]', [researchFolder]);
  await until(`${activeDialog}.innerText.includes('3 accepted · 1 excluded') && !${activeDialog}.querySelector('.owner-primary').disabled`, 'Folder picker previews accepted and withheld research logs');
  const rows = await evaluate(`Object.fromEntries([...document.querySelectorAll('.owner-upload-file')].map(row=>[row.querySelector('code').textContent,row.textContent]))`);
  assert.match(rows['logs/' + logName], /Timeline entry/);
  assert.match(rows['logs/' + withheldName], /Non-public log kept on this device/);
  await click('Add to draft', activeDialog);
  await until(`!document.querySelector('dialog[open]') && [...document.querySelectorAll('.owner-log-row strong')].some(node=>node.textContent===${JSON.stringify(logTitle)})`, 'Imported log shown in unpublished Owner draft');
  const canonicalSource = path.join(isolated, 'src/content/logs', researchSlug, logName);
  const publicOriginal = path.join(isolated, 'public/uploads/research', researchSlug, 'logs', logName);
  assert.equal(existsSync(canonicalSource), false, 'Draft must not create a source log before the save is confirmed');
  assert.equal(existsSync(publicOriginal), false, 'Draft must not copy an original before the save is confirmed');
  assert.equal(await evaluate(`[...document.querySelectorAll('.owner-log-row strong')].some(node=>node.textContent.includes('Withheld QA marker'))`), false);
  await click('Review & save', `document.querySelector('.owner-toolbar')`);
  await until(`[...document.querySelectorAll('dialog[open] .owner-review-file summary')].some(node=>node.textContent.includes(${JSON.stringify(`src/content/logs/${researchSlug}/${logName}`)}))`, 'Review includes the canonical research log');
  assert.equal(await evaluate(`${activeDialog}.innerText.includes(${JSON.stringify(withheldName)})`), false);
  await click('Confirm local save', activeDialog);
  await until(`document.querySelector('[data-owner-change-count]')?.textContent==='0 changes' && Boolean(document.querySelector('[data-owner-last-saved="saved-local"]'))`, 'Research folder batch saved to the isolated site', 300);
  assert.equal(readFileSync(path.join(researchFolder, 'logs', withheldName), 'utf8'), withheldText);
  assert.equal(existsSync(path.join(path.dirname(publicOriginal), withheldName)), false);
  assert.equal(existsSync(path.join(path.dirname(canonicalSource), withheldName)), false);
  assert.equal(hash(publicOriginal), hash(path.join(researchFolder, 'logs', logName)));
  const originalResponse = await fetch(origin + researchUploads + '/logs/' + logName);
  assert.equal(originalResponse.status, 200);
  assert.deepEqual(Buffer.from(await originalResponse.arrayBuffer()), Buffer.from(logText));
  assert.equal((await fetch(origin + researchUploads + '/logs/' + withheldName)).status, 404);
  await go(`/research/${researchSlug}/`);
  await until(`document.querySelector('[data-research-timeline] [data-log-id="${researchSlug}/2026-09-10"]')?.dataset.logTitle===${JSON.stringify(logTitle)}`, 'Imported log is discoverable on the saved public project timeline');
  assert.equal(await evaluate(`Boolean(document.querySelector('a[href="${publicLogPath}#frames"]')) && !document.querySelector('[data-research-timeline]').textContent.includes('Withheld QA marker')`), true);
  await go(publicLogPath);
  assert.equal(await evaluate(`Boolean(document.querySelector('#frames')) && Boolean(document.querySelector('img[src="${researchUploads}/Figures/plot.png"]')) && Boolean(document.querySelector('a[href="${researchUploads}/logs/${logName}"]'))`), true, 'Canonical log keeps its section anchor, figure and original link');
  results.checks.push('A real Research folder picker stages one timeline entry, preserves original bytes, and keeps withheld logs out of the isolated public site');
  }

  assert.equal(results.errors.length, 0, JSON.stringify(results.errors));
  assert.equal(results.badResponses.length, 0, JSON.stringify(results.badResponses));
  results.passed = true;
  console.log(JSON.stringify(results, null, 2));
} catch (error) {
  results.passed = false; results.failure = error.stack; results.serverTail = serverOutput.slice(-5000);
  console.error(JSON.stringify(results, null, 2)); process.exitCode = 1;
} finally {
  for (const [file, original] of baseline) assert.equal(hash(path.join(root, file)), original, 'Main site unexpectedly changed: ' + file);
  writeFileSync(path.join(qa, 'owner-results.json'), JSON.stringify(results, null, 2));
  socket?.close();
  if (targetId && debugOrigin) await fetch(debugOrigin + '/json/close/' + targetId).catch(() => {});
  server.kill(); browser?.kill();
}
