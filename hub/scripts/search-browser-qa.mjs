// Exercise the generated UI, index, filters and fragments. This loopback proxy
// changes only the selected HTTP response, including requests from the worker.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { withChrome } from './lib/qa-chrome.mjs';

const preview = new URL(process.env.QA_URL || 'http://127.0.0.1:4322');
assert.ok(['localhost','127.0.0.1'].includes(preview.hostname));
let fault, rejected = 0;
const counts = new Map();
const server = createServer(async (req, res) => {
  try {
    const target = new URL(req.url, preview);
    if (target.origin !== preview.origin || req.method !== 'GET') return res.writeHead(403).end();
    const path = target.pathname;
    counts.set(path, (counts.get(path) ?? 0) + 1);
    if (fault && path.endsWith(fault)) {
      rejected++;
      return res.writeHead(503, { 'Content-Type': 'text/plain' }).end('Temporary outage');
    }
    const response = await fetch(target, { redirect: 'manual' });
    res.writeHead(response.status, { 'Content-Type': response.headers.get('content-type') || 'application/octet-stream' });
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    res.writeHead(502).end(String(error.message));
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const address = 'http://127.0.0.1:' + server.address().port;

try {
  await withChrome(async ({ call, base, go, url, evaluate: e, until, viewport, key, errors }) => {
    const input = "document.querySelector('.pagefind-ui__search-input')";
    const result = "document.querySelector('.pagefind-ui__result-link')";
    const retry = "document.querySelector('[data-search-retry]')";
    const current = "new URL(location.href).searchParams";
    const course = '/notes/electrodynamics/';
    const courseHit = result + '?.href===' + JSON.stringify(url(course));
    const query = encodeURIComponent('电磁学');
    const share = '/search/?src=read&src=share&q=' + query + '#main';
    const open = () => e("document.querySelector('[data-search-open]').click()");
    const set = term => e(`${input}.value=${JSON.stringify(term)};${input}.dispatchEvent(new Event('input',{bubbles:true}))`);
    const oneWidget = async () => {
      for (const selector of ['.pagefind-ui__search-input', '#global-search', 'script[src$="pagefind-ui.js"]',
        'link[href$="pagefind-ui.css"]', '[data-library-search-command]']) {
        assert.equal(await e(`document.querySelectorAll('${selector}').length`), 1, selector);
      }
    };
    const fit = async width => {
      await e('document.fonts.ready.then(()=>true)');
      assert.deepEqual(await e('[innerWidth,document.documentElement.scrollWidth <= document.documentElement.clientWidth]'), [width, true]);
    };
    await viewport(390);
    await go(share);
    await until(courseHit);
    assert.equal(await e(input + '.value'), '电磁学');
    assert.equal(await e("document.querySelectorAll('.pagefind-ui__result-link').length"), 1);
    assert.ok(!await e("document.querySelector('dialog[open]')!==null"));
    await fit(390);
    await e(`window.firstSearchBox=${input};history.replaceState({marker: 7},'',location.href)`);
    for(const modifier of [2,4]) {
      await open();
      await key('k', 75, modifier);
      assert.ok(await e(`document.activeElement===window.firstSearchBox && window.firstSearchBox===${input}`));
    }
    await oneWidget();
    for (const name of ['pagefind/pagefind-ui.js','pagefind/pagefind-ui.css','pagefind/pagefind.js','pagefind/pagefind-entry.json','search-client/index-worker.js']) {
      assert.equal(counts.get(base + '/' + name), 1, name);
    }
    const length = await e('history.length');
    for (const term of ['M','Ma','Maxwell','handout']) await set(term);
    await until(`/results? for handout/.test(document.querySelector('.pagefind-ui__message')?.textContent)
      && [...document.querySelectorAll('.pagefind-ui__result-link')].some(a=>a.pathname.includes('/files/'))`);
    assert.ok(await e(`[...document.querySelectorAll('.pagefind-ui__result-link')].some(a=>a.pathname.includes('/files/'))`));
    assert.deepEqual(await e(`[history.length,history.state.marker,${current}.getAll('src'),location.hash]`), [length,7,['read','share'],'#main']);
    // Pagefind can match shorter prefixes; use an exact absent token for the zero state.
    await set('"qzxqvxkpuij"');
    await until("document.querySelector('.pagefind-ui__message')?.innerText.startsWith('No results')");
    await set('FITS');
    await until("[...document.querySelectorAll('.pagefind-ui__result')].some(row=>row.querySelector('a')?.href.includes('/projects/fits-inspector/')&&row.querySelector('.search-demo'))");
    const filter = "document.querySelector('.pagefind-ui__filter-checkbox[name=type][value=Projects]')";
    await e(`${filter}.closest('details').open=true;${filter}.click()`);
    await until(`${filter}?.checked && !!${result} && [...document.querySelectorAll('.pagefind-ui__result-link')].every(a=>a.pathname.includes('/projects/'))`);
    await e(`${filter}.click()`);
    await until("!!document.querySelector('.pagefind-ui__result-link[href*=\"/tags/\"]')");
    await e(`${filter}.closest('details').open=false`);
    await viewport(320);
    await fit(320);
    await e("document.querySelector('[data-language-toggle]').click()");
    await until("document.documentElement.lang==='zh-CN' && document.querySelector('.global-search-meta')?.innerText.includes('类型')");
    await fit(320);
    await e("document.querySelector('.pagefind-ui__search-clear').click()");
    assert.ok(await e(`!${current}.has('q') && !document.querySelector('[data-search-routes]').hidden`));
    await set('电磁学');
    await until(courseHit);
    await call('Page.reload');
    await until(courseHit + " && document.documentElement.lang==='zh-CN'");
    await key('k',75,2);
    await key('ArrowDown',40);
    assert.ok(await e(`document.activeElement===${result}`));
    await key('Enter',13);
    await until('location.pathname===' + JSON.stringify(base + course) + " && document.readyState==='complete'");
    await e('history.back()');
    await until(courseHit + " && " + input + ".value==='电磁学'");
    await e("history.forward()");
    await until('location.pathname===' + JSON.stringify(base + course));
    await e("history.back()");
    await until(courseHit);
    await oneWidget();
    await e("localStorage.setItem('zh-language','en')");
    console.log('Inline shares, real results, zero results, keyboard, bilingual metadata and back/forward passed.');

    for(const route of ['/notes/?q=Physics&siteQ=Maxwell&view=timeline#archive-results',
      '/files/?q=pdf&siteQ=Maxwell&group=pdf&view=list#file-resources','/about/?q=Maxwell']) {
      counts.clear();
      await go(route);
      assert.ok(![...counts.keys()].some(p=>/\/(pagefind|search-client)\//.test(p)));
      const before = await e('location.href');
      await open();
      await until(`document.activeElement===${input} && ${input}.value==='Maxwell'`);
      await until("!!document.querySelector('.pagefind-ui__result-link')");
      await fit(320);
      await key('Escape',27);
      await until("!document.querySelector('#search-dialog').open && document.activeElement===document.querySelector('[data-search-open]')");
      assert.equal(await e('location.href'), before);
      await key('k',75,2);
      await until('document.activeElement===' + input);
      await oneWidget();
      await set('FITS');
      assert.equal(await e(`${current}.get('q')`), route.startsWith('/about/') ? 'FITS' : new URL(before).searchParams.get('q'));
      await key('Escape',27);
    }
    await go('/search/');
    await until(input);
    assert.equal(await e("document.querySelector('[data-library-search-command]').href"), url('/files/?focus=search'));
    await e("document.querySelector('[data-library-search-command]').click()");
    await until("location.search==='?focus=search&view=list' && document.activeElement?.matches('[data-file-search]')");
    console.log('Lazy modal, Escape, legacy q, siteQ and file shortcut passed.');

    await viewport(390);
    fault = '.pf_index';
    await go('/notes/?siteQ=Maxwell&q=Physics');
    await open();
    await until(`!${retry}.hidden`);
    await key('Escape',27);
    await until("!document.querySelector('#search-dialog').open");
    fault = null;
    await open();
    await until(`document.activeElement===${retry}`);
    await key('Enter',13);
    await until("!!document.querySelector('.pagefind-ui__result-link[href*=\"/notes/electrodynamics/\"]')");
    await oneWidget();
    assert.equal(await e("location.search"), '?siteQ=Maxwell&q=Physics');
    await key('Escape',27);
    for (const resource of ['/pagefind-ui.js','/pagefind-ui.css','/search-client/pagefind.js','/index-worker.js',
      '/pagefind/pagefind.js','/pagefind-entry.json','.pf_meta','.pagefind','.pf_filter','.pf_index','.pf_fragment']) {
      counts.clear();
      fault = resource;
      rejected = 0;
      await go('/search/?q=' + query + '&test=' + encodeURIComponent(resource));
      await until(`${retry} && !${retry}.hidden`);
      assert.ok(rejected, 'Expected a real 503 for ' + resource);
      assert.ok(!await e("/No results|npm|build|preview/i.test(document.querySelector('main').innerText)"));
      if (resource === '/pagefind-ui.js' || resource === '/pagefind-ui.css') {
        assert.equal(await e("document.querySelectorAll('script[src$=\"pagefind-ui.js\"],link[href$=\"pagefind-ui.css\"]').length"), 0);
      }
      await fit(390);
      const failures = rejected;
      await open();
      await key('k',75,2);
      await wait(300);
      assert.equal(rejected, failures, 'Automatic retry for ' + resource);
      fault = null;
      await e(`${retry}.click();${retry}.click()`);
      await until(courseHit + " && " + input + ".value==='电磁学'");
      await oneWidget();
      assert.ok(await e(`${retry}.hidden && ${current}.get('test')===${JSON.stringify(resource)}`));
      await set('Maxwell');
      await until("document.querySelector('.pagefind-ui__message')?.innerText.includes('for Maxwell') && !!document.querySelector('.pagefind-ui__result-link[href*=\"/notes/electrodynamics/\"]')");
      console.log('503 recovered:', resource);
    }
    await call('Emulation.setScriptExecutionDisabled', { value: true });
    await go('/search/');
    assert.deepEqual(await e("[...document.querySelectorAll('[data-search-routes] a')].filter(a=>a.offsetWidth>0).map(a=>a.pathname)"),
      ['/research/','/notes/','/files/','/projects/'].map(path=>base+path));
    assert.deepEqual(errors, []);
    console.log('JavaScript-off navigation passed. No uncaught errors.');
  }, address);
} finally {
  server.closeAllConnections();
  server.close();
}
