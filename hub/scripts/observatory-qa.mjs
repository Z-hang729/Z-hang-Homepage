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
  await evaluate(`for(const role of ['serif','sans']){
    const p=document.createElement('p');p.id='sample-'+role;
    p.textContent=${JSON.stringify(sample)};p.style.fontFamily='var(--font-'+role+')';document.body.append(p)
  }`);
  await ready();
  const glyphs = {};
  for (const [role, prefix] of [['serif', 'SourceSerif4'], ['sans', 'SourceSans3']]) {
    const mix = await fonts('#sample-' + role);
    assert.equal(mix.find(font => font.postScriptName.startsWith(prefix))?.glyphCount, sample.length - 3);
    assert.equal(mix.find(font => font.familyName === 'Site Kai')?.glyphCount, 3);
    glyphs[role] = mix.map(({ postScriptName, glyphCount }) => [postScriptName, glyphCount]);
  }
  await evaluate("document.querySelector('[data-language-toggle]').click()");
  await until("document.documentElement.lang==='zh-CN'");
  await ready();
  assert.ok(!requests.some(item => /\/han-\d/.test(item)), 'The Chinese default view should not fetch entire rare Han shards');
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
  assert.deepEqual(errors, []);
  console.log({ bindings: fields.length, sections: sections.length, scenes: home.heroAnimation.available.length, glyphs: JSON.stringify(glyphs) });
});
