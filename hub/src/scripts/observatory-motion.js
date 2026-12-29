// Full-site Observatory Motion & Ambient Physics Sky Controller.
// Adds restrained, GPU-composited ambient field canvases on cover bands,
// scroll-activated header elevation, non-CLS below-fold reveals, and subtle
// optical cursor sheen on interactive observatory surfaces.
// Strictly respects prefers-reduced-motion, hidden tabs, offscreen pause, and mobile budgets.

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
const narrowViewport = window.matchMedia('(max-width: 720px)');

function initHeaderElevation() {
  const header = document.querySelector('.site-header');
  if (!header) return;
  let ticking = false;
  const sync = () => {
    ticking = false;
    header.dataset.scrolled = window.scrollY > 12 ? 'true' : 'false';
  };
  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(sync);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  sync();
}

function initOpticalSheen() {
  if (!finePointer.matches || reducedMotion.matches) return;
  const selector = [
    '.content-card',
    '.file-card',
    '.studio-tool',
    '.pub-card',
    '.pub-flow-node',
    '.pub-context-card',
    '.catalog-card',
    '.notebook-entry',
    '.workspace-stat',
    '.currently-bar a',
    '.reading-neighbors a',
    '.related-card',
  ].join(',');

  let activeEl = null;
  let pendingEvent = null;
  let rafId = 0;

  const commit = () => {
    rafId = 0;
    const e = pendingEvent;
    pendingEvent = null;
    if (!e || !(e.target instanceof Element)) return;
    const card = e.target.closest(selector);
    if (activeEl && activeEl !== card) {
      activeEl.style.removeProperty('--mx');
      activeEl.style.removeProperty('--my');
    }
    activeEl = card;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = (((e.clientX - rect.left) / rect.width) * 100).toFixed(1);
    const y = (((e.clientY - rect.top) / rect.height) * 100).toFixed(1);
    card.style.setProperty('--mx', `${x}%`);
    card.style.setProperty('--my', `${y}%`);
  };

  document.addEventListener('pointermove', (event) => {
    pendingEvent = event;
    if (!rafId) rafId = requestAnimationFrame(commit);
  }, { passive: true });
}

function initDirectionalReveals() {
  if (reducedMotion.matches || typeof IntersectionObserver !== 'function') return;
  const targets = document.querySelectorAll([
    '[data-owner-homepage] > section:not(.hero)',
    '[data-owner-homepage] > .updates-section',
    '.studio-group',
    '.pub-section',
    '.workflow-steps > li',
    '.timeline-entry',
    '.education-item',
    '.catalog-card',
    '.notebook-entry',
    '.workspace-card',
    '.file-card:not([hidden])',
    '.content-card:not([hidden])',
  ].join(','));

  if (!targets.length) return;
  const thresholdY = window.innerHeight * 0.94;
  const pending = [];

  for (const el of targets) {
    const rect = el.getBoundingClientRect();
    // Never hide above-the-fold content (preserves instant LCP & zero CLS).
    if (rect.top > thresholdY && rect.height > 0) {
      el.setAttribute('data-reveal', 'pending');
      pending.push(el);
    }
  }
  if (!pending.length) return;

  const observer = new IntersectionObserver((entries) => {
    let stagger = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const node = entry.target;
      node.style.setProperty('--reveal-delay', `${Math.min(stagger * 45, 220)}ms`);
      node.setAttribute('data-reveal', 'visible');
      observer.unobserve(node);
      stagger++;
    }
  }, { rootMargin: '0px 0px -28px 0px', threshold: 0.01 });

  for (const el of pending) observer.observe(el);
}

function initCopyFeedback() {
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const btn = event.target.closest('.copy-code, [data-share], [data-file-copy], [data-file-copy-text]');
    if (!btn) return;
    btn.classList.add('is-copied');
    window.setTimeout(() => btn.classList.remove('is-copied'), 1300);
  });
}

function initAmbientSky() {
  const canvas = document.querySelector('[data-ambient-sky]');
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return;

  const mode = document.body.dataset.sky || 'orbit';
  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = 0;
  let inView = true;
  let lastTime = 0;
  let simTime = 1.2;

  // Deterministic lightweight ambient particle field
  let seed = mode === 'heliosphere' ? 9137 : mode === 'corona' ? 4219 : 7753;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const nodes = Array.from({ length: 34 }, (_, i) => ({
    x: rand(),
    y: rand(),
    vx: (0.008 + rand() * 0.016) * (mode === 'corona' ? -1 : 1),
    vy: (rand() - 0.5) * 0.006,
    r: 0.9 + rand() * 1.7,
    phase: rand() * Math.PI * 2,
    warm: i % 3 === 0,
  }));

  function palette() {
    const light = document.documentElement.dataset.theme === 'light';
    if (light) {
      return {
        arcWarm: 'rgba(191, 70, 27, 0.14)',
        arcCool: 'rgba(0, 101, 120, 0.14)',
        dotWarm: 'rgba(191, 70, 27, 0.32)',
        dotCool: 'rgba(0, 101, 120, 0.30)',
        grid: 'rgba(0, 101, 120, 0.05)',
      };
    }
    return {
      arcWarm: 'rgba(255, 133, 70, 0.18)',
      arcCool: 'rgba(114, 226, 241, 0.17)',
      dotWarm: 'rgba(255, 168, 104, 0.48)',
      dotCool: 'rgba(122, 232, 250, 0.46)',
      grid: 'rgba(114, 226, 241, 0.045)',
    };
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const maxDpr = narrowViewport.matches ? 1.25 : 1.75;
    dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    width = Math.max(240, Math.round(rect.width || window.innerWidth));
    height = Math.max(160, Math.round(rect.height || 300));
    const tw = Math.round(width * dpr);
    const th = Math.round(height * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
  }

  function draw() {
    resize();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const pal = palette();
    const scrollShift = Math.min(window.scrollY || 0, 420) * 0.08;

    // 1. Subtle drifting space-physics field lines tailored to the page band
    ctx.save();
    ctx.lineWidth = 1;
    const arcCount = narrowViewport.matches ? 3 : 5;
    for (let i = 0; i < arcCount; i++) {
      const frac = i / Math.max(1, arcCount - 1);
      ctx.strokeStyle = i % 2 === 0 ? pal.arcCool : pal.arcWarm;
      ctx.beginPath();
      if (mode === 'corona') {
        const cx = width * 0.86;
        const cy = -40 - scrollShift * 0.5;
        const r = 135 + i * 54 + Math.sin(simTime * 0.7 + i) * 7;
        ctx.arc(cx, cy, r, Math.PI * 0.15, Math.PI * 0.96);
      } else if (mode === 'heliosphere') {
        const yBase = 36 + frac * (height * 0.62) - scrollShift * 0.35;
        ctx.moveTo(0, yBase);
        ctx.bezierCurveTo(
          width * 0.32, yBase + Math.sin(simTime * 0.65 + i) * 28,
          width * 0.68, yBase - Math.cos(simTime * 0.55 + i * 1.4) * 26,
          width, yBase + 14 * (frac - 0.5)
        );
      } else {
        const cx = width * 0.82;
        const cy = height * 0.92 - scrollShift * 0.4;
        ctx.ellipse(
          cx, cy,
          170 + i * 68, 62 + i * 24,
          -0.22 + Math.sin(simTime * 0.25 + i) * 0.02,
          Math.PI * 0.95, Math.PI * 1.98
        );
      }
      ctx.stroke();
    }

    // 2. Drifting charged particles / orbital micro-signals
    const count = narrowViewport.matches ? 16 : nodes.length;
    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      const x = (((n.x + simTime * n.vx) % 1) + 1) % 1 * width;
      const y = (((n.y + simTime * n.vy) % 1) + 1) % 1 * height;
      const twinkle = 0.5 + 0.5 * Math.sin(simTime * 1.7 + n.phase);
      ctx.fillStyle = n.warm ? pal.dotWarm : pal.dotCool;
      ctx.globalAlpha = 0.38 + 0.62 * twinkle;
      ctx.beginPath();
      ctx.arc(x, y, n.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function step(stamp) {
    rafId = 0;
    if (reducedMotion.matches || !inView || document.hidden) return;
    if (!lastTime) lastTime = stamp;
    const rawDt = (stamp - lastTime) / 1000;
    if (narrowViewport.matches && rawDt < 0.033) {
      rafId = requestAnimationFrame(step);
      return;
    }
    lastTime = stamp;
    simTime += Math.min(rawDt, 0.05);
    draw();
    rafId = requestAnimationFrame(step);
  }

  function syncLoop() {
    if (reducedMotion.matches || !inView || document.hidden) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTime = 0;
      draw();
    } else if (!rafId) {
      lastTime = 0;
      rafId = requestAnimationFrame(step);
    }
  }

  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((entries) => {
      inView = entries.at(-1).isIntersecting;
      syncLoop();
    }).observe(canvas);
  }

  document.addEventListener('visibilitychange', syncLoop);
  document.addEventListener('themechange', draw);
  reducedMotion.addEventListener('change', syncLoop);
  window.addEventListener('resize', draw, { passive: true });
  syncLoop();
}

initHeaderElevation();
initOpticalSheen();
initDirectionalReveals();
initCopyFeedback();
initAmbientSky();
