import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const client = fs.readFileSync(path.join(root, 'src/scripts/i18n-client.ts'), 'utf8');
const runtime = fs.readFileSync(path.join(root, 'src/scripts/i18n-runtime.ts'), 'utf8');
const reading = fs.readFileSync(path.join(root, 'src/lib/i18n-reading.ts'), 'utf8').replace('export const', 'const');
const extra = fs.readFileSync(path.join(root, 'src/lib/i18n-extra.ts'), 'utf8').replace('export const', 'const');
const adminFolder = fs.readFileSync(path.join(root, 'src/lib/i18n-admin-folder.ts'), 'utf8').replace('export const', 'const');
const admin = fs.readFileSync(path.join(root, 'src/lib/i18n-admin.ts'), 'utf8').replace(/^import .*i18n-admin-folder.*;\s*$/m, '').replace('export const', 'const');
const source = [reading, extra, adminFolder, admin, runtime.replace(/^import .*i18n-(reading|extra|admin).*;\s*$/gm, '').replace('export function applyLanguage', 'function applyLanguage')].join('\n');
const compile = input => ts.transpileModule(input, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
}).outputText;
const compiled = compile(source);
const bootstrap = compile(client
  .replace("import('./i18n-runtime').catch", "mockRuntimeLoad().catch")
  .replace("if (initial === 'zh-CN') void select(initial, false);", "initial === 'zh-CN' ? select(initial, false) : undefined;"));

// Exercise the client without a browser dependency. The fixture implements only
// the DOM operations used by this module and leaves translation decisions to it.
async function fixture({ stored = null, defaultLanguage = 'en', unavailableStorage = false } = {}) {
  const events = [];
  const attributes = new Map([['aria-label', 'Search the website'], ['title', 'Search'], ['placeholder', 'Filter by title…'], ['alt', 'Solar wind']]);
  const searchable = {
    getAttribute: (name) => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
  };
  const text = (value, skip = false) => ({
    nodeType: 3,
    nodeValue: value,
    parentElement: { closest: () => skip ? {} : null },
  });
  const nav = text('  Home  ');
  const properName = text('Peking University');
  const noteName = text('Alfvén Waves: A Reading Note');
  const protectedTitle = text('Research workflow', true);
  const code = text('Home', true);
  const whitespace = text('  \n  ');
  const toggleLabel = text('中');
  const nodes = [nav, properName, noteName, protectedTitle, code, whitespace, toggleLabel];
  const listeners = new Map();
  const toggleAttrs = new Map();
  const toggle = {
    querySelector: () => ({ set textContent(value) { toggleLabel.nodeValue = value; } }),
    setAttribute: (name, value) => toggleAttrs.set(name, value),
    removeAttribute: (name) => toggleAttrs.delete(name),
    addEventListener: (name, listener) => listeners.set(name, listener),
  };
  const html = { dataset: { defaultLanguage }, lang: 'en' };
  const body = { nodeType: 1, querySelectorAll: () => [searchable] };
  const title = { dataset: { i18nTitle: 'Research', i18nSiteName: 'Z-hang' }, textContent: 'Research · Z-hang' };
  let observerCallback;
  let saved = stored;
  let loads = 0;
  let walks = 0;
  const context = {
    document: {
      documentElement: html,
      body,
      createTreeWalker: () => {
        walks++;
        let index = 0;
        return { nextNode: () => nodes[index++] || null };
      },
      querySelector: (selector) => selector.startsWith('title') ? title : toggle,
      dispatchEvent: (event) => events.push(event),
    },
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    NodeFilter: { SHOW_TEXT: 4 },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    MutationObserver: class { constructor(callback) { observerCallback = callback; } observe() {} },
    localStorage: {
      getItem: () => { if (unavailableStorage) throw Error('Unavailable'); return saved; },
      setItem: (_key, value) => { if (unavailableStorage) throw Error('Unavailable'); saved = value; },
    },
  };
  const browser = vm.createContext(context);
  context.mockRuntimeLoad = async () => {
    loads++;
    vm.runInContext(compiled, browser, { filename: 'i18n-runtime.js' });
    return { applyLanguage: context.applyLanguage };
  };
  await vm.runInContext(bootstrap, browser, { filename: 'i18n-client.js' });
  return {
    nav, properName, noteName, protectedTitle, code, whitespace, toggleLabel, attributes, toggleAttrs, html, events, title,
    click: () => listeners.get('click')(),
    loads: () => loads,
    walks: () => walks,
    saved: () => saved,
    addText: (value) => {
      const node = text(value);
      nodes.push(node);
      observerCallback([{ type: 'childList', addedNodes: [node] }]);
      return node;
    },
    mutateText: (node, value) => {
      node.nodeValue = value;
      observerCallback([{ type: 'characterData', target: node }]);
    },
    mutateAttribute: (name, value) => {
      attributes.set(name, value);
      observerCallback([{ type: 'attributes', attributeName: name, target: searchable }]);
    },
    addOption: (value) => {
      const attrs = new Map();
      const node = text(value);
      const option = { textContent: value, hasAttribute: (name) => attrs.has(name), setAttribute: (name, input) => attrs.set(name, input) };
      node.parentElement.closest = (selector) => selector === 'option' ? option : null;
      nodes.push(node);
      observerCallback([{ type: 'childList', addedNodes: [node] }]);
      return { node, attrs };
    },
  };
}

test('Language toggle translates and restores UI while preserving proper names, note titles, and code', async () => {
  const page = await fixture();
  assert.equal(page.nav.nodeValue, '  Home  ');
  assert.equal(page.loads(), 0);
  await page.click();
  assert.equal(page.loads(), 1);
  assert.equal(page.html.lang, 'zh-CN');
  assert.equal(page.html.dataset.language, 'zh-CN');
  assert.equal(page.nav.nodeValue, '  主页  ');
  assert.equal(page.attributes.get('aria-label'), '搜索网站');
  assert.equal(page.attributes.get('title'), '搜索');
  assert.equal(page.attributes.get('placeholder'), '按标题筛选…');
  assert.equal(page.attributes.get('alt'), '太阳风');
  assert.equal(page.title.textContent, '研究 · Z-hang');
  assert.equal(page.properName.nodeValue, 'Peking University');
  assert.equal(page.noteName.nodeValue, 'Alfvén Waves: A Reading Note');
  assert.equal(page.code.nodeValue, 'Home');
  assert.equal(page.protectedTitle.nodeValue, 'Research workflow');
  assert.equal(page.whitespace.nodeValue, '  \n  ');
  assert.equal(page.toggleLabel.nodeValue, '中');
  assert.equal(page.toggleAttrs.get('aria-pressed'), 'true');
  assert.equal(page.saved(), 'zh-CN');
  assert.equal(page.events.at(-1).type, 'zh-language-change');
  assert.equal(page.events.at(-1).detail.language, 'zh-CN');

  await page.click();
  assert.equal(page.html.lang, 'en');
  assert.equal(page.nav.nodeValue, '  Home  ');
  assert.equal(page.attributes.get('aria-label'), 'Search the website');
  assert.equal(page.attributes.get('placeholder'), 'Filter by title…');
  assert.equal(page.attributes.get('alt'), 'Solar wind');
  assert.equal(page.title.textContent, 'Research · Z-hang');
  assert.equal(page.toggleLabel.nodeValue, '中');
  assert.equal(page.toggleAttrs.get('aria-pressed'), 'false');

  page.title.dataset.i18nTitle = 'Research plan';
  page.title.dataset.i18nTitlePrefix = 'Research · ';
  await page.click();
  assert.equal(page.title.textContent, 'Research · 研究计划 · Z-hang');
});

test('Changed dynamic text and accessible labels retain their latest English source', async () => {
  const page = await fixture({ stored: 'zh-CN' });
  const initialWalks = page.walks();
  page.mutateText(page.nav, 'All projects');
  assert.equal(page.nav.nodeValue, '全部项目');
  page.mutateAttribute('aria-label', 'Switch to light theme');
  assert.equal(page.attributes.get('aria-label'), '切换浅色主题');
  page.mutateAttribute('aria-label', 'Download original Research.pdf');
  assert.equal(page.attributes.get('aria-label'), '下载原件：Research.pdf');
  assert.equal(page.walks(), initialWalks);
  await page.click();
  assert.equal(page.nav.nodeValue, 'All projects');
  assert.equal(page.attributes.get('aria-label'), 'Download original Research.pdf');
});

test('a second click during the first translation load keeps the latest language choice', async () => {
  const page = await fixture();
  assert.equal(page.loads(), 0);
  const chinese = page.click();
  const english = page.click();
  await Promise.all([chinese, english]);
  assert.equal(page.html.lang, 'en');
  assert.equal(page.nav.nodeValue, '  Home  ');
  assert.equal(page.saved(), 'en');
  assert.equal(page.loads(), 1);
  await page.click();
  assert.equal(page.html.lang, 'zh-CN');
  assert.equal(page.loads(), 1);
});

test('Translated option labels retain the original filter value', async () => {
  const page = await fixture({ stored: 'zh-CN' });
  const option = page.addOption('Research');
  assert.equal(option.node.nodeValue, '研究');
  assert.equal(option.attrs.get('value'), 'Research');
  await page.click();
  assert.equal(option.node.nodeValue, 'Research');
  assert.equal(option.attrs.get('value'), 'Research');
});

test('Counts and dates switch display language and restore their exact source text', async () => {
  const page = await fixture({ stored: 'zh-CN' });
  const samples = [
    ['3 entries', '3 条记录'],
    ['1 entry', '1 条记录'],
    ['0 non-demo entries', '0 条非示例'],
    ['1 non-demo entry', '1 条非示例'],
    [' (including 1 example)', ' （其中 1 条示例）'],
    [' (including 2 examples)', ' （其中 2 条示例）'],
    ['No non-demo entries match these filters.', '没有符合筛选条件的非示例条目。'],
    ['3 of 8 files', '3 / 8 个文件'],
    ['Oct 06, 2026', '2026 年 10 月 6 日'],
    ['2026 Spring', '2026 年春季'],
    ['5 min read', '5 分钟阅读'],
    ['0 explicit runs', '0 次已记录的运行'],
    ['2 files · 2.56 MB', '2 个文件 · 2.56 MB'],
    ['2024 — Present', '2024 年至今'],
  ];
  const nodes = samples.map(([english, chinese]) => {
    const node = page.addText(english);
    assert.equal(node.nodeValue, chinese);
    return node;
  });
  await page.click();
  samples.forEach(([english], index) => assert.equal(nodes[index].nodeValue, english));
});

test('Language preference survives navigation, and newly inserted UI follows the chosen language', async () => {
  const page = await fixture({ stored: 'zh-CN' });
  assert.equal(page.nav.nodeValue, '  主页  ');
  const added = page.addText('All projects');
  assert.equal(added.nodeValue, '全部项目');
  await page.click();
  assert.equal(added.nodeValue, 'All projects');
});

test('Invalid or unavailable storage falls back to the configured language without blocking the toggle', async () => {
  const invalid = await fixture({ stored: 'invalid', defaultLanguage: 'zh-CN' });
  assert.equal(invalid.html.lang, 'zh-CN');
  const unavailable = await fixture({ unavailableStorage: true });
  await unavailable.click();
  assert.equal(unavailable.nav.nodeValue, '  主页  ');
});

test('The shared layout provides the language control and Chinese pages select a KaiTi font', async () => {
  const layout = fs.readFileSync(path.join(root, 'src/layouts/BaseLayout.astro'), 'utf8');
  const styles = fs.readFileSync(path.join(root, 'src/styles/global.css'), 'utf8');
  assert.match(layout, /data-language-toggle/);
  assert.match(layout, /scripts\/i18n-client/);
  assert.match(styles, /html\[data-language="zh-CN"\][\s\S]*?KaiTi/);
});
