import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { HERO_ANIMATIONS } from '../src/lib/hero-animation-library.mjs';
import { renderHeroAnimation } from '../src/scripts/hero-animation-variants.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('Hero Animation Library exposes ten manually selected scientific scenes', () => {
  assert.deepEqual(HERO_ANIMATIONS.map(({ id }) => id), [
    'solar-wind', 'solar-corona', 'solar-flare', 'cme',
    'magnetic-reconnection', 'radiation-belt', 'polarization',
    'plasma-waves', 'observation-pipeline', 'research-workflow',
  ]);
  const client = read('src/scripts/hero-animation-client.js');
  assert.doesNotMatch(client, /setInterval|setTimeout|requestAnimationFrame/);
  assert.match(client, /new URL\('\.\/hero-animation-variants\.js', import\.meta\.url\)/);
  const engine = read('src/scripts/hero-observatory-engine.js');
  assert.match(engine, /export function createHeroObservatoryEngine/);
  assert.match(engine, /export function describeProbeRegion/);
  for (const { id } of HERO_ANIMATIONS) {
    assert.ok(engine.includes(id), `Observatory engine handles scene ${id}`);
  }
});

test('Hero animation keeps a semantic static fallback and accessibility state', () => {
  const component = read('src/components/HeroAnimationLibrary.astro');
  const styles = read('src/styles/hero-animations.css');
  assert.match(component, /role="group"/);
  assert.match(component, /aria-pressed/);
  assert.match(component, /aria-live="polite"/);
  assert.match(component, /data-hero-canvas/);
  assert.match(component, /data-hero-speed/);
  assert.match(styles, /max-width:\s*720px/);
  assert.match(styles, /prefers-reduced-motion/);
  assert.match(component, /<button\b[^>]*data-hero-motion-toggle[^>]*inert[^>]*aria-pressed="false"/);
  assert.match(component, /aria-atomic="true"/);
  assert.match(component, /data-hero-animation-dynamic hidden aria-hidden="true"/);
  assert.match(component, /aria-pressed=\{animation.id === DEFAULT_HERO_ANIMATION/);
});

test('Every scientific scene has complete English and Chinese control labels and descriptions', () => {
  assert.equal(HERO_ANIMATIONS.length, 10);
  assert.equal(new Set(HERO_ANIMATIONS.map((scene) => scene.id)).size, 10);
  for (const scene of HERO_ANIMATIONS) {
    for (const key of ['label', 'shortLabel', 'description', 'labelZh', 'shortLabelZh', 'descriptionZh']) {
      assert.equal(typeof scene[key], 'string', `${scene.id} is missing ${key}`);
      assert.ok(scene[key].trim(), `${scene.id} has an empty ${key}`);
    }
    assert.match(scene.labelZh, /[\u3400-\u9fff]/, `${scene.id} has no Chinese label`);
    assert.match(scene.descriptionZh, /[\u3400-\u9fff]/, `${scene.id} has no Chinese description`);
  }
});

// Execute the shipped controller and SVG renderer. Only import timing, browser
// events and the DOM surface used by the component are simulated.
function element(extra = {}) {
  const attributes = new Map();
  const classes = new Set();
  const listeners = new Map();
  return {
    hidden: false, textContent: '', style: {
      removeProperty(key) { delete this[key]; },
      setProperty(key, value) { this[key] = value; },
    },
    classList: {
      add: (key) => classes.add(key),
      remove: (key) => classes.delete(key),
      toggle: (key, on) => on ? classes.add(key) : classes.delete(key),
      contains: (key) => classes.has(key),
    },
    setAttribute: (key, value) => attributes.set(key, String(value)),
    getAttribute: (key) => attributes.get(key),
    addEventListener: (key, fn) => listeners.set(key, fn),
    fire: (key, event) => listeners.get(key)?.(event),
    ...extra,
  };
}

function heroFixture({ deferred = false, width = 1280, language = 'en', defaultId = 'solar-wind',
  available = HERO_ANIMATIONS, render = renderHeroAnimation, legacyCSS = false, withEngine = false } = {}) {
  const options = available.map(({ id, shortLabel, shortLabelZh, description, descriptionZh }) => {
    const label = element();
    const option = element({
      dataset: { animationId: id, labelEn: shortLabel, labelZh: shortLabelZh, descriptionEn: description, descriptionZh },
      querySelector: () => label,
    });
    option.setAttribute('aria-pressed', String(id === 'solar-wind'));
    return option;
  });
  const scene = (html) => element({
    html,
    querySelector: (tag) => ({ id: html.match(new RegExp('<' + tag + ' id="([^"]+)"'))[1] }),
  });
  const wind = scene('<title id="mag-title"></title><desc id="mag-desc"></desc>');
  const base = element({ querySelector: () => wind });
  const dynamic = element({ hidden: true, replaceChildren(svg) { this.svg = svg; } });
  const canvas = element();
  const probe = element({ hidden: true });
  const particles = element();
  const stage = element({
    querySelector: (key) => ({
      '.magnetosphere-visual': base,
      '[data-hero-animation-dynamic]': dynamic,
      '[data-hero-canvas]': canvas,
      '[data-hero-probe]': probe,
    })[key],
    querySelectorAll: () => [particles, ...(dynamic.svg ? [dynamic.svg] : [])],
  });
  const motion = element({ inert: true });
  const speedButton = element({ inert: true, textContent: '1×' });
  const status = {
    announcements: [],
    get textContent() { return this.announcements.at(-1); },
    set textContent(message) { this.announcements.push(message); },
  };
  const library = element({
    dataset: { defaultAnimation: defaultId },
    querySelector: (key) => ({
      '[data-hero-animation-stage]': stage,
      '[data-hero-animation-status]': status,
      '[data-hero-motion-toggle]': motion,
      '[data-hero-speed]': speedButton,
    })[key],
    querySelectorAll: () => options,
  });
  const mobile = element({ matches: width <= 720 });
  const reduced = element({ matches: false });
  const display = () => dynamic.style.display || (legacyCSS && mobile.matches ? 'none' : 'block');
  const document = element({
    documentElement: { dataset: { language } },
    querySelectorAll: () => [library],
    createElement: () => element({
      querySelector(selector) {
        if (selector === 'svg' && this.innerHTML?.includes('<svg ')) return scene(this.innerHTML);
      },
    }),
  });
  let observe;
  class IntersectionObserver {
    constructor(callback) { observe = callback; }
    observe(target) { assert.equal(target, stage); }
  }
  const renders = [];
  const imports = [];
  const warnings = [];
  const engineState = { scene: defaultId, speed: 1, paused: false, resizes: 0, pointer: null };
  const engineMock = {
    create(_stage, _canvas, opts) {
      Object.assign(engineState, opts);
      return {
        setScene(s) { engineState.scene = s; },
        setPaused(p) { engineState.paused = p; },
        setSpeed(sp) { engineState.speed = sp; },
        setPointer(x, y, active) { engineState.pointer = active ? { x, y } : null; return { x, y }; },
        resize() { engineState.resizes++; },
      };
    },
    describe(s, _x, _y, zh) { return zh ? `物理区:${s}` : `REGION:${s}`; },
  };
  const module = { renderHeroAnimation(id, target, settings) {
    renders.push(id);
    return render(id, target, settings);
  } };
  const source = read('src/scripts/hero-animation-client.js')
    .replace('import.meta.url', '"https://example.test/Z-hang-Homepage/_astro/client.js"')
    .replace('import(', '__load(');
  vm.runInNewContext(source, {
    document, IntersectionObserver, URL,
    __zhHeroObservatory: withEngine ? engineMock : undefined,
    window: { IntersectionObserver, matchMedia: (query) => ({
      '(max-width: 720px)': mobile, '(prefers-reduced-motion: reduce)': reduced,
    })[query] },
    getComputedStyle: () => ({ display: display() }),
    __load: (href) => {
      const request = Promise.withResolvers();
      imports.push({ ...request, href });
      if (!deferred) request.resolve(module);
      return request.promise;
    },
    console: { warn: (...args) => warnings.push(args) },
  }, { filename: 'hero-animation-client.js' });

  const option = (id) => options.find((item) => item.dataset.animationId === id);
  function expectScene(id) {
    const alternate = id !== 'solar-wind';
    assert.equal(base.hidden, alternate, id);
    assert.equal(dynamic.hidden, !alternate, id);
    assert.equal(base.getAttribute('aria-hidden') ?? 'false', String(alternate));
    assert.equal(dynamic.getAttribute('aria-hidden') ?? 'true', String(!alternate));
    assert.equal(library.classList.contains('is-dynamic'), alternate);
    assert.equal(stage.classList.contains('is-dynamic'), alternate);
    const svg = alternate ? dynamic.svg : wind;
    assert.equal(svg.getAttribute('aria-labelledby'), alternate ? id + '-title' : 'mag-title');
    assert.equal(svg.getAttribute('aria-describedby'), alternate ? id + '-description' : 'mag-desc');
    if (alternate) {
      assert.notEqual(display(), 'none', 'The active scene must not be suppressed by the mobile rule');
      assert.match(dynamic.svg.html, new RegExp('aria-labelledby="' + id + '-title ' + id + '-description"'));
      assert.match(dynamic.svg.html, /<desc id="[^"]+">[^<]+<\/desc>/);
    }
    if (!alternate || !mobile.matches || !legacyCSS) assert.equal(dynamic.style.display, undefined);
    const selected = options.filter(item => item.getAttribute('aria-pressed') === 'true');
    assert.deepEqual(selected.map(item => item.dataset.animationId), option(id) ? [id] : []);
    const zh = document.documentElement.dataset.language === 'zh-CN';
    const name = alternate ? option(id).dataset[zh ? 'labelZh' : 'labelEn'] : (zh ? '太阳风' : 'Solar Wind');
    assert.ok(status.textContent.startsWith(zh ? '当前显示' + name + '。' : 'Showing ' + name + '.'), status.textContent);
    assert.doesNotMatch(status.textContent, /\.[A-Z]/);
  }
  function expectPaused(paused) {
    assert.equal(library.classList.contains('is-motion-paused'), paused);
    assert.equal(motion.getAttribute('aria-pressed'), String(paused));
    assert.equal(particles.style.animationPlayState, paused ? 'paused' : '');
    if (!dynamic.hidden) assert.equal(dynamic.svg.style.animationPlayState, paused ? 'paused' : '');
    if (withEngine) assert.equal(engineState.paused, paused);
  }
  return {
    options, option, dynamic, stage, probe, status, motion, speedButton, engineState, renders, imports, warnings, expectScene, expectPaused,
    click: (id) => option(id).fire('click'),
    resolve: () => imports.at(-1).resolve(module),
    reject: () => imports.at(-1).reject(Error('503')),
    resize: (pixels) => { mobile.matches = pixels <= 720; mobile.fire('change'); },
    reduce: (value) => { reduced.matches = value; reduced.fire('change'); },
    hide: (value) => { document.hidden = value; document.fire('visibilitychange'); },
    intersect: (value) => observe([{ isIntersecting: value }]),
    language: (value) => { document.documentElement.dataset.language = value; document.fire('zh-language-change'); },
  };
}

test('Wind starts without importing alternates and stays visible during a slow or superseded choice', async () => {
  const page = heroFixture({ deferred: true });
  await page.click('solar-wind');
  assert.equal(page.imports.length, 0);
  const first = page.click('solar-corona');
  page.expectScene('solar-wind');
  assert.match(page.status.textContent, /Loading Corona/);
  const latest = page.click('solar-flare');
  page.click('solar-flare');
  page.language('zh-CN');
  page.resize(390);
  page.expectScene('solar-wind');
  assert.match(page.status.textContent, /正在加载耀斑/);
  assert.doesNotMatch(page.status.textContent, /日冕/);
  assert.equal(page.imports.length, 1);
  page.resolve();
  await Promise.all([first, latest]);
  page.expectScene('solar-flare');
  // Mobile under prefers-reduced-motion: no-preference stays actively animated.
  page.expectPaused(false);
  assert.deepEqual(page.renders, ['solar-flare']);
  assert.doesNotMatch(page.status.textContent, /加载/);
});

test('Returning to Wind cancels late successes and failures without a stale announcement', async () => {
  for (const finish of ['resolve', 'reject']) {
    const page = heroFixture({ deferred: true });
    const pending = page.click('solar-corona');
    page.click('solar-wind');
    page.expectScene('solar-wind');
    const message = page.status.textContent;
    page[finish]();
    await pending;
    page.expectScene('solar-wind');
    assert.equal(page.status.textContent, message);
    assert.deepEqual(page.renders, []);
    assert.deepEqual(page.warnings, []);
  }
});

test('Only the latest failure is reported and the next explicit choice retries the import', async () => {
  const page = heroFixture({ deferred: true });
  const first = page.click('solar-corona');
  const last = page.click('cme');
  page.reject();
  await Promise.all([first, last]);
  page.expectScene('solar-wind');
  assert.equal(page.warnings.length, 1);
  assert.match(page.status.textContent, /CME failed to load.*retry/);
  assert.doesNotMatch(page.status.textContent, /Corona/);
  page.language('zh-CN');
  page.resize(320);
  assert.match(page.status.textContent, /CME加载失败.*重试/);
  assert.equal(page.imports.length, 1);
  const retry = page.click('cme');
  assert.equal(page.imports.length, 2);
  const [original, fresh] = page.imports.map(request => new URL(request.href));
  assert.equal(original.pathname, '/Z-hang-Homepage/_astro/hero-animation-variants.js');
  assert.equal(original.search, '');
  assert.equal(fresh.pathname, original.pathname);
  assert.notEqual(fresh.href, original.href, 'Browsers can cache a rejected import by URL');
  page.reject();
  await retry;
  page.expectScene('solar-wind');
  const next = page.click('solar-flare');
  assert.equal(new Set(page.imports.map(request => request.href)).size, 3);
  page.resolve();
  await next;
  page.expectScene('solar-flare');
  assert.doesNotMatch(page.status.textContent, /失败/);
});

test('Owner defaults and subsets never mark an unloaded default or add a Wind option', async () => {
  const page = heroFixture({ defaultId: 'cme', available: HERO_ANIMATIONS.slice(2, 4), deferred: true });
  page.expectScene('solar-wind');
  assert.match(page.status.textContent, /Loading CME/);
  page.reject();
  await new Promise(resolve => setImmediate(resolve));
  page.expectScene('solar-wind');
  assert.match(page.status.textContent, /Solar Wind.*CME failed/);
  assert.equal(page.options.length, 2);
  const next = page.click('solar-flare');
  page.resolve();
  await next;
  page.expectScene('solar-flare');
  const initial = heroFixture({ defaultId: 'solar-corona' });
  initial.expectScene('solar-wind');
  await new Promise(resolve => setImmediate(resolve));
  initial.expectScene('solar-corona');
});

test('A throwing, empty or unsuccessful renderer cannot destroy the previous SVG', async () => {
  const page = heroFixture({ render(id, target) {
    if (id === 'radiation-belt') return true;
    renderHeroAnimation(id, target);
    if (id === 'solar-flare') throw Error('Partial render');
    return id !== 'cme';
  } });
  await page.click('solar-corona');
  const original = page.dynamic.svg;
  for (const id of ['solar-flare', 'cme', 'radiation-belt']) {
    await page.click(id);
    page.expectScene('solar-corona');
    assert.equal(page.dynamic.svg, original);
    assert.match(page.status.textContent, /could not be displayed.*retry/);
  }
  await page.click('solar-corona');
  assert.doesNotMatch(page.status.textContent, /retry/);
  await page.click('solar-wind');
  page.expectScene('solar-wind');
  await page.click('solar-corona');
  assert.equal(page.dynamic.svg, original);
  assert.equal(page.renders.filter(id => id === 'solar-corona').length, 1);
  await page.click('research-workflow');
  page.expectScene('research-workflow');
});

test('Small screens run animated by default across all ten scenes and retain state across breakpoints', async () => {
  for (const width of [320, 390]) {
    const page = heroFixture({ width, legacyCSS: width === 320, withEngine: true });
    page.expectScene('solar-wind');
    page.expectPaused(false);
    assert.equal(page.motion.getAttribute('aria-disabled'), 'false');
    assert.equal(page.imports.length, 0);
    for (const { id, shortLabelZh, descriptionZh } of HERO_ANIMATIONS.slice(1)) {
      await page.click(id);
      page.expectScene(id);
      page.expectPaused(false);
      assert.equal(page.engineState.scene, id);
      const original = page.dynamic.svg;
      assert.doesNotMatch(page.status.textContent, /Static on small screens/);
      page.language('zh-CN');
      const option = page.option(id);
      assert.equal(option.querySelector('[data-animation-label]').textContent, shortLabelZh);
      assert.equal(option.getAttribute('aria-label'), shortLabelZh);
      assert.equal(option.getAttribute('aria-description'), descriptionZh);
      assert.doesNotMatch(page.status.textContent, /小屏幕显示静态图/);
      page.resize(721);
      page.expectScene(id);
      page.expectPaused(false);
      page.language('en');
      page.resize(width);
      page.expectScene(id);
      assert.equal(page.dynamic.svg, original);
    }
    assert.equal(page.imports.length, 1);
    assert.deepEqual(page.renders, HERO_ANIMATIONS.slice(1).map(({ id }) => id));
    await page.click('solar-wind');
    page.expectScene('solar-wind');
    page.expectPaused(false);
  }
});

test('Motion controls combine manual pause, speed, reduced-motion, visibility, intersection, and probing', async () => {
  const page = heroFixture({ withEngine: true });
  const toggle = page.motion;
  assert.equal(toggle.hidden, false);
  assert.equal(toggle.inert, false);
  assert.equal(page.speedButton.inert, false);
  assert.equal(toggle.getAttribute('aria-label'), 'Pause animation');
  page.expectPaused(false);

  // Speed cycling forwards to engine and updates bilingual aria-label.
  page.speedButton.fire('click');
  assert.equal(page.speedButton.textContent, '2×');
  assert.equal(page.engineState.speed, 2);
  assert.match(page.speedButton.getAttribute('aria-label'), /Playback speed: 2×/);
  page.language('zh-CN');
  assert.match(page.speedButton.getAttribute('aria-label'), /播放速度：2×/);
  page.speedButton.fire('click');
  assert.equal(page.speedButton.textContent, '0.5×');
  assert.equal(page.engineState.speed, 0.5);
  page.speedButton.fire('click');
  assert.equal(page.speedButton.textContent, '1×');
  page.language('en');

  // Pointer probing reveals conceptual region readout and clears on pointerleave.
  page.stage.fire('pointermove', { clientX: 120, clientY: 200 });
  assert.equal(page.probe.hidden, false);
  assert.match(page.probe.textContent, /Conceptual/);
  page.stage.fire('pointerleave');
  assert.equal(page.probe.hidden, true);

  // Manual pause persists across scene switches and mobile breakpoints.
  toggle.fire('click');
  page.expectPaused(true);
  assert.equal(toggle.getAttribute('aria-label'), 'Resume animation');
  await page.click('cme');
  page.expectPaused(true);
  page.language('zh-CN');
  assert.equal(toggle.getAttribute('aria-label'), '继续动画');
  assert.match(page.status.textContent, /已暂停/);
  page.resize(720);
  assert.equal(toggle.getAttribute('aria-disabled'), 'false');

  // System prefers-reduced-motion forces static mode and disables motion controls.
  page.reduce(true);
  page.resize(1440);
  page.expectPaused(true);
  assert.equal(toggle.getAttribute('aria-disabled'), 'true');
  assert.match(page.status.textContent, /减弱动态效果/);
  page.reduce(false);
  page.expectPaused(true);
  assert.equal(toggle.getAttribute('aria-disabled'), 'false');
  toggle.fire('click');
  page.expectPaused(false);

  // Offscreen intersection and hidden tabs pause motion cleanly without repeating status.
  const announcements = page.status.announcements.length;
  page.intersect(false);
  page.expectPaused(true);
  page.hide(true);
  page.intersect(true);
  page.expectPaused(true);
  page.hide(false);
  page.expectPaused(false);
  assert.equal(page.status.announcements.length, announcements, 'Visibility changes must not repeat a selection');

  page.reduce(true);
  page.expectPaused(true);
  page.language('en');
  assert.match(toggle.getAttribute('aria-label'), /reduced motion/);
  page.reduce(false);
  page.expectPaused(false);
  page.expectScene('cme');
  assert.deepEqual(page.renders, ['cme']);
});
