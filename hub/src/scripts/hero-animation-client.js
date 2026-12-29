const wind = 'solar-wind';
const mobile = window.matchMedia('(max-width: 720px)');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

for (const root of document.querySelectorAll('[data-hero-animation]')) {
  const stage = root.querySelector('[data-hero-animation-stage]');
  const base = stage.querySelector('.magnetosphere-visual');
  const dynamic = stage.querySelector('[data-hero-animation-dynamic]');
  const status = root.querySelector('[data-hero-animation-status]');
  const motion = root.querySelector('[data-hero-motion-toggle]');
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

  const chinese = () => document.documentElement.dataset.language === 'zh-CN';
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
    } else if (mobile.matches) {
      detail = zh ? '小屏幕显示静态图。' : 'Static on small screens.';
    } else if (userPaused) {
      detail = zh ? '动效已暂停。' : 'Animation paused.';
    }
    const message = zh ? `当前显示${current}。${detail}` : `Showing ${current}. ${detail}`.trimEnd();
    if (status.textContent !== message) status.textContent = message;
    root.classList.toggle('has-scene-message', Boolean(failed || pending));
  }

  function updateMotion() {
    const zh = chinese();
    const limited = reduced.matches || mobile.matches;
    const inactive = !inView || document.hidden;
    const paused = userPaused || limited || inactive;
    root.classList.toggle('is-motion-paused', paused);
    dynamic.classList.toggle('reduced-motion', limited);
    // Also pause the original CSS animations when paired with the older stylesheet.
    for (const node of stage.querySelectorAll('.wind-particles, .scene-animated, .scene-cme-cloud')) {
      node.style.animationPlayState = paused ? 'paused' : '';
    }

    let action = userPaused ? (zh ? '继续' : 'Resume') : (zh ? '暂停' : 'Pause');
    let title = zh ? `${action}动画` : `${action} animation`;
    if (limited) {
      action = zh ? '静态' : 'Static';
      title = reduced.matches
        ? (zh ? '静态图，系统已开启减弱动态效果' : 'Static illustration, reduced motion is on')
        : (zh ? '小屏幕显示静态图' : 'Static illustration on small screens');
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
    // Older mobile CSS forces every alternate to display:none !important. Only
    // bridge that rule while it is present, without overriding a visible scene.
    if (!mobile.matches || dynamic.hidden) {
      dynamic.style.removeProperty('display');
      dynamic.style.removeProperty('min-height');
    } else if (!dynamic.style.display && getComputedStyle(dynamic).display === 'none') {
      dynamic.style.setProperty('display', 'block', 'important');
      dynamic.style.setProperty('min-height', 'auto');
    }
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
    updateLegend();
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
  choose(root.dataset.defaultAnimation || wind);
}
