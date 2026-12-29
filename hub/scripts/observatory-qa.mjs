// From hub, point QA_URL at a local preview origin and SITE_BASE_PATH at its Pages prefix.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { withChrome } from './lib/qa-chrome.mjs';

const home = YAML.parse(readFileSync('src/data/homepage.yaml', 'utf8'));
const profile = YAML.parse(readFileSync('src/data/profile.yaml', 'utf8'));
const sections = home.sections.filter(s => s.visible).sort((a, b) => a.order - b.order).map(s => s.id);
await withChrome(async ({ call, evaluate, go, until, viewport, requests, key, errors }) => {
  await call('DOM.enable');
  await call('CSS.enable');
  const fonts = async selector => {
    const { nodeId } = await call('DOM.querySelector', { selector, nodeId: (await call('DOM.getDocument')).root.nodeId });
    return (await call('CSS.getPlatformFontsForNode', { nodeId })).fonts;
  };
  const ready = () => evaluate('document.body.getBoundingClientRect(); document.fonts.ready.then(() => true)');
  const fit = async width => {
    await ready();
    const [viewportWidth, pageWidth, available] = await evaluate('[innerWidth,document.documentElement.scrollWidth,document.documentElement.clientWidth]');
    assert.equal(viewportWidth, width);
    assert.ok(pageWidth <= available, `Horizontal overflow at ${width}px: ${pageWidth} > ${available}`);
  };
  await viewport(1440);
  await go('/');
  await fit(1440);
  const fields = await evaluate("[...document.querySelectorAll('[data-owner-field]')].map(el=>el.dataset.ownerField)");
  assert.equal(fields.length, 19);
  assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-owner-section]')].map(el=>el.dataset.ownerSection)"), sections);
  for (const field of ['heroFirstLine', 'heroSecondLine', 'bio', 'role', 'university', 'degree', 'secondDegreeShort']) {
    assert.equal(await evaluate(`document.querySelector('[data-owner-field="${field}"]').textContent`), profile[field]);
  }
  assert.ok(!requests.some(item => /pagefind|hero-animation-variants|mermaid|cytoscape|pdf\.worker/.test(item)));
  assert.equal(requests.filter(item => item.includes('/photosphere.')).length, 1);
  const activeId = "document.querySelector('[data-animation-id][aria-pressed=true]')?.dataset.animationId";
  const stage = "document.querySelector('[data-hero-animation-stage]')";
  const running = stage + ".getAnimations({subtree:true}).some(a=>a.playState==='running')";
  await until(running);
  await evaluate("document.querySelector('[data-hero-motion-toggle]').focus()");
  await key('Enter', 13);
  await until('!' + running);
  await evaluate("document.querySelector('[data-animation-id]').focus()");
  await key('ArrowRight', 39);
  await until(activeId + "==='solar-corona'");
  for (const id of home.heroAnimation.available) {
    await evaluate(`document.querySelector('[data-animation-id="${id}"]').click()`);
    await until(activeId + '===' + JSON.stringify(id));
    assert.ok(await evaluate(`${stage}.querySelectorAll(':scope > div:not([hidden]) > svg[aria-describedby]').length===1`));
    assert.ok(!await evaluate(running), id + ' should respect pause');
  }
  assert.equal(requests.filter(item => item.includes('hero-animation-variants')).length, 1);
  await evaluate("document.querySelector('[data-animation-id]').click();document.querySelector('[data-hero-motion-toggle]').click()");
  await until(running);
  await evaluate('scrollTo(0,document.body.scrollHeight)');
  await until('!' + running);
  await evaluate('scrollTo(0,0)');
  await until(running);
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await until('!' + running);
  await call('Emulation.setEmulatedMedia', { features: [] });
  const sample = 'Electromagnetism 电磁学 / Z-hang / 2^32';
  const science = 'ÅČé A\u030Ae\u0301 ΔλμΩπ ±×−≈≤≥∞∂∫√→²';
  const roles = [
    ['serif', '400 20px var(--font-serif)', 'ZHangObservatorySerif-Regular', 'SourceSerif4-Regular'],
    ['sans', '435 20px var(--font-sans)', 'ZHangObservatorySans', 'SourceSans3Upright'],
    ['semibold', '600 20px var(--font-serif)', 'ZHangObservatorySerif-Semibold', 'SourceSerif4-Semibold'],
    ['italic', 'italic 400 20px var(--font-serif)', 'ZHangObservatorySerif-Italic', 'SourceSerif4-It'],
  ];
  const samples = (id, value) => evaluate(`for(const [role,style] of ${JSON.stringify(roles)}){
    const p=document.createElement('p');p.id='${id}-'+role;
    p.textContent=${JSON.stringify(value)};p.style.font=style;document.body.append(p)
  }`);
  await samples('sample', sample);
  await samples('science', science);
  await ready();
  const glyphs = {};
  for (const [role, , ps] of roles) {
    const mix = await fonts('#sample-' + role);
    assert.equal(mix.find(font => font.isCustomFont && font.postScriptName === ps)?.glyphCount, sample.length - 3);
    assert.equal(mix.find(font => font.familyName === 'Site Kai')?.glyphCount, 3);
    const scientific = await fonts('#science-' + role);
    assert.equal(scientific.find(font => font.isCustomFont && font.postScriptName === ps)?.glyphCount,
      science.normalize('NFC').length, role);
    glyphs[role] = mix.map(({ postScriptName, glyphCount }) => [postScriptName, glyphCount]);
  }
  await evaluate("document.querySelector('[data-language-toggle]').click()");
  await until("document.documentElement.lang==='zh-CN'");
  await ready();
  assert.ok(!requests.some(item => /\/han-\d/.test(item)), 'The Chinese default view should not fetch entire rare Han shards');
  const originals = () => requests.filter(item => /\/Source(?:Serif4|Sans3VF).*\.woff2/.test(item));
  assert.deepEqual(originals(), [], 'Common text and Han must not load the full Adobe files');
  // U+0259 is outside the subsets. Its accent must stay in the same font.
  await samples('rare', '\u0259\u0301');
  await ready();
  for (const [role, , , original] of roles) {
    const face = await fonts('#rare-' + role);
    assert.equal(face.find(font => font.isCustomFont && font.postScriptName === original)?.glyphCount, 2, role);
  }
  assert.equal(new Set(originals()).size, 4);
  for (const width of [320, 390, 768, 961, 1024, 1440]) {
    await viewport(width);
    await go('/');
    await until("document.documentElement.lang==='zh-CN'");
    await fit(width);
    await evaluate("document.querySelector('.theme-toggle').click();document.querySelector('[data-language-toggle]').click()");
    await until("document.documentElement.lang==='en'");
    await fit(width);
    await evaluate("document.querySelector('[data-language-toggle]').click()");
    await until("document.documentElement.lang==='zh-CN'");
  }
  const click = selector => evaluate(`document.querySelector('${selector}').click()`);
  await viewport(1440);
  await go('/knowledge/');
  assert.ok(!requests.some(name => name.endsWith('/knowledge.json')));
  await click('[data-knowledge-load]');
  await until("document.querySelector('.knowledge-node')");
  const graph = JSON.parse(readFileSync('dist/knowledge.json', 'utf8'));
  const real = graph.nodes.filter(item => !item.demo);
  assert.equal(await evaluate("document.querySelectorAll('.knowledge-node').length"), real.length);
  assert.equal(await evaluate("document.querySelectorAll('.knowledge-node[data-demo]').length"), 0);
  await evaluate("window.firstNode=document.querySelector('.knowledge-node');firstNode.focus()");
  await key('Enter', 13);
  assert.ok(await evaluate("document.activeElement.matches('[data-knowledge-close]') && !!document.querySelector('[data-knowledge-details] a[href]')"));
  await key('Escape', 27);
  assert.ok(await evaluate("document.activeElement===firstNode"));
  await click('[data-zoom-in]');
  assert.ok(await evaluate("firstNode.isConnected && document.querySelector('[data-zoom-level]').value==='125%'"));
  await evaluate("document.querySelector('[data-knowledge-graph]').focus();window.initialMapTransform=document.querySelector('[data-knowledge-viewport]').getAttribute('transform')");
  await key('ArrowRight',39);
  await until("document.querySelector('[data-knowledge-viewport]').getAttribute('transform')!==initialMapTransform");
  await key('Home',36);
  await until("document.querySelector('[data-knowledge-viewport]').getAttribute('transform')==='translate(0 0) scale(1)'");
  await click('[data-knowledge-examples]');
  assert.equal(await evaluate("document.querySelectorAll('.knowledge-node[data-demo]').length"), graph.nodes.length - real.length);
  await click('[data-knowledge-list]');
  assert.equal(await evaluate("document.querySelectorAll('.knowledge-list-item').length"), graph.nodes.length);
  await evaluate("const filter=document.querySelector('[data-knowledge-query]');filter.value='zznohit';filter.dispatchEvent(new Event('input'))");
  await until("document.querySelector('[data-knowledge-stage]').hidden");
  await click('[data-knowledge-clear]');
  assert.equal(await evaluate("document.querySelectorAll('.knowledge-list-item').length"), real.length);
  assert.equal(requests.filter(name => name.endsWith('/knowledge.json')).length, 1);
  await viewport(320);
  await fit(320);
  await go('/references/');
  await evaluate("document.querySelector('.research-nav summary').focus()");
  await key('Enter', 13);
  await until("document.querySelector('.research-nav details').open");
  assert.ok(await evaluate("document.querySelector('.tool-directory').offsetWidth>=document.querySelector('.research-nav').offsetWidth-2"));
  await fit(320);
  await key('Escape', 27);
  assert.ok(await evaluate("!document.querySelector('.research-nav details').open && document.activeElement.matches('.research-nav summary')"));
  await go('/research-studio/');
  assert.ok(await evaluate("new Set([...document.querySelectorAll('.research-studio a')].map(a=>a.pathname)).size>=15"));
  await fit(320);
  const prefer = value => call('Emulation.setEmulatedMedia', { features: [{name:'prefers-color-scheme',value}] });
  await prefer('light');
  await click('button[data-theme-auto]');
  await until("document.documentElement.dataset.theme==='light'");
  await prefer('dark');
  await until("document.documentElement.dataset.theme==='dark'");
  await go('/notes/');
  await fit(320);
  await click('[data-view=timeline]');
  assert.equal(await evaluate("localStorage.getItem('zh-theme')"), 'auto');
  await prefer('light');
  await until("document.documentElement.dataset.theme==='light'");
  await click('.theme-toggle');
  assert.equal(await evaluate("localStorage.getItem('zh-theme')"), 'dark');
  await go('/tags/');
  assert.equal(await evaluate("document.documentElement.dataset.theme"), 'dark');
  await evaluate("const tag=document.querySelector('[data-tag-filter]');tag.value='FITS';tag.dispatchEvent(new Event('input'))");
  assert.ok(await evaluate("document.querySelector('[data-tag-topic=FITS]:not([hidden]) .tag-demo-count') !== null"));
  await fit(320);
  await call('Emulation.setScriptExecutionDisabled', { value: true });
  await go('/');
  await fit(320);
  assert.ok(await evaluate("document.querySelector('.magnetosphere-visual svg').clientHeight > 0 && document.querySelector('#main-nav a').checkVisibility()"));
  assert.ok(await evaluate("!document.querySelector('[data-hero-motion-toggle]').checkVisibility() && !document.querySelector('.menu-toggle').checkVisibility()"));
  assert.deepEqual(errors, []);
  console.log({ bindings: fields.length, sections: sections.length, scenes: home.heroAnimation.available.length, glyphs: JSON.stringify(glyphs) });
});
