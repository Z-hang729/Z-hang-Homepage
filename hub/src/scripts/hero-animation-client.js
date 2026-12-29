const wind = 'solar-wind';
const speeds = [0.5, 1, 2];
const mobile = window.matchMedia('(max-width: 720px)');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

for (const root of document.querySelectorAll('[data-hero-animation]')) {
  const stage = root.querySelector('[data-hero-animation-stage]');
  const base = stage.querySelector('.magnetosphere-visual');
  const dynamic = stage.querySelector('[data-hero-animation-dynamic]');
  const canvas = stage.querySelector('[data-hero-canvas]');
  const probe = stage.querySelector('[data-hero-probe]');
  const status = root.querySelector('[data-hero-animation-status]');
  const motion = root.querySelector('[data-hero-motion-toggle]');
  const speedButton = root.querySelector('[data-hero-speed]');
  const shortcutHint = root.querySelector('[data-hero-shortcuts]');
  const number = root.querySelector('[data-scene-number]');
  const name = root.querySelector('[data-scene-name]');
  const caption = root.querySelector('[data-scene-description]');
  const options = new Map([...root.querySelectorAll('[data-animation-id]')].map((item) => [item.dataset.animationId, item]));

  // Only present() commits a selection. The last alternate can stay mounted behind Wind.
  let shown = wind;
  let pending;
  let failed;
  let rendered;
  let loading;
  let retries = 0;
  let renderScene;
  let selectionToken = 0;
  let userPaused = false;
  let inView = true;
  let speedIndex = 1; // default 1x
  let probeCoords = null;

  const factory = globalThis.__zhHeroObservatory;
  const engine = factory && canvas
    ? factory.create(stage, canvas, { scene: wind, speed: speeds[speedIndex], paused: reduced.matches })
    : null;

  const chinese = () => document.documentElement.dataset.language === 'zh-CN';
  const currentSpeed = () => speeds[speedIndex];
  const speedLabel = (val) => `${val}×`;
  // Preserve the original Wind caption for an Owner subset that omits Wind.
  const defaultCaption = caption?.textContent;

  function updateLegend() {
    if (!caption) return;
    const data = options.get(shown)?.dataset;
    number.textContent = data?.number || '–';
    name.textContent = chinese() ? data?.nameZh || '太阳风' : data?.nameEn || 'Solar wind';
    caption.textContent = chinese()
      ? data?.descriptionZh || '太阳风压缩地球向阳面的磁场，在背阳面拉出磁尾。'
      : data?.descriptionEn || defaultCaption;
  }

  const label = (id) => {
    const data = options.get(id)?.dataset;
    // Wind is always the server-rendered fallback, even when omitted from the picker.
    return chinese() ? data?.labelZh || '太阳风' : data?.labelEn || 'Solar Wind';
  };

  // Keep the SVG description out of the accessible name so it is read only once.
  function describeScene(svg) {
    svg.setAttribute('aria-labelledby', svg.querySelector('title').id);
    svg.setAttribute('aria-describedby', svg.querySelector('desc').id);
  }

  function syncSpeedUI() {
    if (!speedButton) return;
    const zh = chinese();
    const val = currentSpeed();
    const text = speedLabel(val);
    if (speedButton.textContent !== text) speedButton.textContent = text;
    const aria = zh ? `播放速度：${text}` : `Playback speed: ${text}`;
    speedButton.setAttribute('aria-label', aria);
    speedButton.setAttribute('title', zh ? '切换速度（0.5× / 1× / 2×）' : 'Cycle playback speed (0.5×, 1×, 2×)');
    speedButton.setAttribute('aria-disabled', String(reduced.matches));
    root.style?.setProperty?.('--hero-speed', String(val));
    if (stage.getAnimations) {
      for (const anim of stage.getAnimations({ subtree: true })) {
        try { anim.playbackRate = val; } catch {}
      }
    }
    engine?.setSpeed(val);
  }

  function updateProbeReadout() {
    if (!probe || !factory?.describe) return;
    if (!probeCoords) {
      probe.hidden = true;
      return;
    }
    const zh = chinese();
    const region = factory.describe(shown, probeCoords.x, probeCoords.y, zh);
    if (!region) {
      probe.hidden = true;
      return;
    }
    const tag = zh ? '概念示意' : 'Conceptual';
    probe.textContent = `${region} · ${tag}`;
    probe.hidden = false;
  }

  function updateStatus() {
    const zh = chinese();
    const current = shown === wind && !zh ? 'Solar Wind' : label(shown);
    let detail = '';
    if (pending) {
      detail = zh ? `正在加载${label(pending)}…` : `Loading ${label(pending)}…`;
    } else if (failed) {
      const reason = renderScene ? (zh ? '无法显示' : 'could not be displayed') : (zh ? '加载失败' : 'failed to load');
      detail = zh ? `${label(failed)}${reason}，请重新选择以重试。` : `${label(failed)} ${reason}. Select it again to retry.`;
    } else if (reduced.matches) {
      detail = zh ? '系统已开启减弱动态效果。' : 'Reduced motion is on.';
    } else if (userPaused) {
      detail = zh ? '动效已暂停。' : 'Animation paused.';
    } else if (currentSpeed() !== 1) {
      detail = zh ? `速度 ${speedLabel(currentSpeed())}。` : `Speed ${speedLabel(currentSpeed())}.`;
    }
    const message = zh ? `当前显示${current}。${detail}` : `Showing ${current}. ${detail}`.trimEnd();
    if (status.textContent !== message) status.textContent = message;
    root.classList.toggle('has-scene-message', Boolean(failed || pending));
  }

  function updateMotion() {
    const zh = chinese();
    // Only system reduced-motion forces static mode; mobile runs with an adaptive budget.
    const limited = reduced.matches;
    const inactive = !inView || document.hidden;
    const paused = userPaused || limited || inactive;
    root.classList.toggle('is-motion-paused', paused);
    dynamic.classList.toggle('reduced-motion', limited);
    // Pause or resume SVG CSS animations cleanly across all viewports.
    for (const node of stage.querySelectorAll('.wind-particles, .scene-animated, .scene-cme-cloud')) {
      node.style.animationPlayState = paused ? 'paused' : '';
    }
    engine?.setPaused(paused);
    syncSpeedUI();

    let action = userPaused ? (zh ? '继续' : 'Resume') : (zh ? '暂停' : 'Pause');
    let title = zh ? `${action}动画` : `${action} animation`;
    if (limited) {
      action = zh ? '静态' : 'Static';
      title = zh ? '静态图，系统已开启减弱动态效果' : 'Static illustration, reduced motion is on';
    } else if (inactive) {
      action = zh ? '已暂停' : 'Paused';
      title = zh ? '插图不可见，动画已暂停' : 'Paused while the illustration is out of view';
    }
    if (motion.textContent !== action) motion.textContent = action;
    motion.setAttribute('aria-label', title);
    motion.setAttribute('aria-pressed', String(paused));
    motion.setAttribute('aria-disabled', String(limited || inactive));
    updateStatus();
  }

  function syncViewport() {
    // Older mobile CSS could suppress alternates; only bridge if that rule exists.
    if (!mobile.matches || dynamic.hidden) {
      dynamic.style.removeProperty('display');
      dynamic.style.removeProperty('min-height');
    } else if (!dynamic.style.display && getComputedStyle(dynamic).display === 'none') {
      dynamic.style.setProperty('display', 'block', 'important');
      dynamic.style.setProperty('min-height', 'auto');
    }
    engine?.resize();
    updateMotion();
  }

  function present(id) {
    shown = id;
    pending = failed = undefined;
    const alternate = id !== wind;
    base.hidden = alternate;
    base.setAttribute('aria-hidden', String(alternate));
    dynamic.hidden = !alternate;
    dynamic.setAttribute('aria-hidden', String(!alternate));
    root.classList.toggle('is-dynamic', alternate);
    stage.classList.toggle('is-dynamic', alternate);
    for (const [key, option] of options) option.setAttribute('aria-pressed', String(key === shown));
    engine?.setScene(shown);
    updateLegend();
    updateProbeReadout();
    syncViewport();
  }

  async function choose(id) {
    if (!options.has(id) || id === pending) return;
    const token = ++selectionToken;
    if (id === shown) {
      pending = failed = undefined;
      updateStatus();
      return;
    }
    if (id === wind || id === rendered) {
      present(id);
      return;
    }
    pending = id;
    failed = undefined;
    try {
      if (!renderScene) {
        updateStatus();
        // Vite fingerprints this standalone module. Some browsers remember a
        // failed import by URL, so only an explicit retry gets a fresh URL.
        if (!loading) {
          const url = new URL('./hero-animation-variants.js', import.meta.url);
          if (retries) url.searchParams.set('retry', String(retries));
          loading = import(/* @vite-ignore */ url.href).catch((error) => {
            retries++;
            loading = undefined;
            throw error;
          });
        }
        const module = await loading;
        if (token !== selectionToken) return;
        renderScene = module.renderHeroAnimation;
      }
      // A renderer may return false or throw after writing. Never touch the
      // visible scene until its replacement has a complete SVG.
      const target = document.createElement('div');
      const svg = renderScene(id, target) && target.querySelector('svg');
      if (!svg) throw Error('Missing scene');
      describeScene(svg);
      dynamic.replaceChildren(svg);
    } catch (error) {
      if (token !== selectionToken) return;
      pending = undefined;
      failed = id;
      updateStatus();
      console.warn('Hero animation scene unavailable', error);
      return;
    }
    rendered = id;
    present(id);
  }

  function stepSpeed(delta) {
    if (reduced.matches) return;
    speedIndex = (speedIndex + delta + speeds.length) % speeds.length;
    syncSpeedUI();
    updateStatus();
  }

  function localize() {
    updateLegend();
    for (const [id, option] of options) {
      const description = chinese() ? option.dataset.descriptionZh : option.dataset.descriptionEn;
      const name = label(id);
      option.querySelector('[data-animation-label]').textContent = name;
      option.setAttribute('aria-label', name);
      option.setAttribute('aria-description', description);
      option.setAttribute('title', description);
    }
    if (shortcutHint) {
      shortcutHint.textContent = chinese()
        ? '悬停/轻触探测物理区 · P 暂停 · [ ] 调速'
        : 'Probe on hover/touch · P pause · [ ] speed';
    }
    updateProbeReadout();
    updateMotion();
  }

  const ids = [...options.keys()];
  for (const [id, option] of options) {
    option.addEventListener('click', () => choose(id));
    option.addEventListener('keydown', event => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const index = ids.indexOf(id);
      const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: ids.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const target = ids[(next + ids.length) % ids.length];
      options.get(target).focus();
      choose(target);
    });
  }

  motion.addEventListener('click', () => {
    if (motion.getAttribute('aria-disabled') === 'true') return;
    userPaused = !userPaused;
    updateMotion();
  });

  if (speedButton) {
    speedButton.addEventListener('click', () => stepSpeed(1));
  }

  // Observatory keyboard shortcuts when focus is within the instrument frame.
  root.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'p' || event.key === 'P') {
      if (motion.getAttribute('aria-disabled') === 'true') return;
      event.preventDefault();
      userPaused = !userPaused;
      updateMotion();
    } else if (event.key === '[') {
      event.preventDefault();
      stepSpeed(-1);
    } else if (event.key === ']') {
      event.preventDefault();
      stepSpeed(1);
    }
  });

  // Pointer & touch spatial probing + subtle parallax on the observation stage.
  if (engine && stage.addEventListener) {
    const updatePointer = (event, active) => {
      if (active) {
        probeCoords = engine.setPointer(event.clientX, event.clientY, true);
        stage.classList.add('is-probing');
      } else {
        probeCoords = null;
        engine.setPointer(0, 0, false);
        stage.classList.remove('is-probing');
      }
      updateProbeReadout();
    };
    stage.addEventListener('pointerenter', (event) => updatePointer(event, true));
    stage.addEventListener('pointermove', (event) => updatePointer(event, true));
    stage.addEventListener('pointerdown', (event) => updatePointer(event, true));
    stage.addEventListener('pointerleave', () => updatePointer(null, false));
    stage.addEventListener('pointercancel', () => updatePointer(null, false));
    if (typeof window.ResizeObserver === 'function') {
      new window.ResizeObserver(() => engine.resize()).observe(stage);
    }
  }

  mobile.addEventListener('change', syncViewport);
  reduced.addEventListener('change', updateMotion);
  document.addEventListener('visibilitychange', updateMotion);
  document.addEventListener('zh-language-change', localize);
  if (window.IntersectionObserver) {
    new IntersectionObserver((entries) => {
      inView = entries.at(-1).isIntersecting;
      updateMotion();
    }).observe(stage);
  }
  describeScene(base.querySelector('svg'));
  localize();
  motion.inert = false;
  if (speedButton) speedButton.inert = false;
  choose(root.dataset.defaultAnimation || wind);
}
