// Real-time Space Physics Observatory Canvas Engine for Z-hang Homepage.
// Renders continuous, physically meaningful motion across all 10 conceptual scenes:
// evolving differentially-rotating solar photosphere (using the site's original
// photosphere texture), dynamic coronal loops, plasma/solar wind particle advection,
// bow shock/magnetopause draping, flares, expanding helical CME flux ropes,
// magnetic reconnection jets, Van Allen gyro-bounce-drift, Stokes Q/U/V phasors,
// dispersive plasma wave packets, observation pipeline, and research workflow.
//
// Strictly honors pause, playback speed, prefers-reduced-motion, hidden tab,
// offscreen intersection, and an adaptive mobile budget (never statically frozen
// by viewport width alone). Conceptual schematic only — never real-time telemetry.

import surfaceUrl from '../assets/photosphere.webp?url';

const STAGE_W = 760;
const STAGE_H = 434;
const TWO_PI = Math.PI * 2;

const PROBE_REGIONS = {
  'solar-wind': [
    { test: (x, y) => Math.hypot(x - 28, y - 217) < 138, en: 'SOLAR PHOTOSPHERE', zh: '太阳光球层' },
    { test: (x, y) => Math.hypot(x - 28, y - 217) < 205, en: 'INNER CORONA & LOOPS', zh: '内日冕与磁环' },
    { test: (x, y) => x < 345, en: 'SUPERSONIC SOLAR WIND', zh: '超声速太阳风' },
    { test: (x, y) => x < 402 && Math.abs(y - 217) < 175, en: 'BOW SHOCK & MAGNETOSHEATH', zh: '弓激波与磁鞘' },
    { test: (x, y) => Math.hypot(x - 526, y - 217) < 62, en: 'EARTH & INNER MAGNETOSPHERE', zh: '地球与内磁层' },
    { test: (x, y) => x >= 565 && Math.abs(y - 217) < 55, en: 'MAGNETOTAIL PLASMA SHEET', zh: '磁尾等离子体片' },
    { test: () => true, en: 'MAGNETOPAUSE BOUNDARY', zh: '磁层顶边界' },
  ],
  'solar-corona': [
    { test: (x, y) => Math.hypot(x - 351, y - 733) < 495, en: 'SOLAR PHOTOSPHERE LIMB', zh: '太阳临边光球' },
    { test: (x) => x > 505, en: 'OPEN CORONAL PLUMES', zh: '开放日冕羽流' },
    { test: () => true, en: 'CLOSED CORONAL ARCADE', zh: '闭合日冕磁环' },
  ],
  'solar-flare': [
    { test: (x, y) => Math.hypot(x - 378, y - 125) < 72, en: 'RECONNECTION X-POINT', zh: '磁重联释能区' },
    { test: (x, y) => y > 305, en: 'CHROMOSPHERIC FLARE RIBBONS', zh: '色球耀斑双带' },
    { test: () => true, en: 'POST-FLARE LOOP ARCADE', zh: '耀斑后环系统' },
  ],
  cme: [
    { test: (x, y) => Math.hypot(x - 42, y - 217) < 152, en: 'SOLAR SOURCE REGION', zh: '太阳源区' },
    { test: (x) => x > 565, en: 'CME DRIVEN SHOCK FRONT', zh: 'CME 驱动激波前锋' },
    { test: () => true, en: 'HELICAL MAGNETIC FLUX ROPE', zh: '螺旋磁通量绳' },
  ],
  'magnetic-reconnection': [
    { test: (x, y) => Math.hypot(x - 380, y - 217) < 64, en: 'DIFFUSION REGION (X-POINT)', zh: '扩散区（X 点）' },
    { test: (x, y) => Math.abs(y - 217) < 80, en: 'ALFVÉNIC OUTFLOW JET', zh: 'Alfvén 外流喷流' },
    { test: () => true, en: 'ANTIPARALLEL INFLOW REGION', zh: '反向磁场入流区' },
  ],
  'radiation-belt': [
    { test: (x, y) => Math.hypot(x - 380, y - 217) < 66, en: 'EARTH & POLAR AURORA', zh: '地球与极光卵' },
    { test: (x, y) => Math.hypot(x - 380, y - 217) < 170, en: 'INNER PROTON BELT', zh: '内辐射带（质子）' },
    { test: () => true, en: 'OUTER ELECTRON BELT', zh: '外辐射带（电子）' },
  ],
  polarization: [
    { test: (x) => x < 266, en: 'STOKES Q · 0° / 90° LINEAR', zh: 'Stokes Q · 水平/竖直线偏振' },
    { test: (x) => x < 494, en: 'STOKES U · ±45° LINEAR', zh: 'Stokes U · ±45° 线偏振' },
    { test: () => true, en: 'STOKES V · CIRCULAR HELICITY', zh: 'Stokes V · 左右圆偏振' },
  ],
  'plasma-waves': [
    { test: (x, y) => y < 105, en: 'BACKGROUND FIELD B₀', zh: '背景磁场 B₀' },
    { test: (x, y) => Math.abs(y - 218) < 115, en: 'DISPERSIVE WAVE PACKET', zh: '色散等离子体波包' },
    { test: () => true, en: 'GROUP PROPAGATION AXIS', zh: '群速度传播方向' },
  ],
  'observation-pipeline': [
    { test: (x) => x < 95, en: 'SOLAR PHOTON FLUX', zh: '太阳光子通量' },
    { test: (x) => x < 232, en: 'OPTICAL TELESCOPE', zh: '太阳望远镜光学系统' },
    { test: (x) => x < 398, en: 'DETECTOR RAW FRAMES', zh: '探测器原始数据帧' },
    { test: (x) => x < 564, en: 'CALIBRATION & ALIGNMENT', zh: '定标与图像配准' },
    { test: () => true, en: 'SCIENCE-READY SOLAR IMAGE', zh: '科学级太阳图像' },
  ],
  'research-workflow': [
    { test: (x, y) => y < 215 && x < 250, en: '01 · OBSERVE', zh: '01 · 观测' },
    { test: (x, y) => y < 215 && x < 515, en: '02 · DATA', zh: '02 · 数据' },
    { test: (x, y) => y < 215, en: '03 · CODE', zh: '03 · 代码' },
    { test: (x) => x >= 380, en: '04 · ANALYZE', zh: '04 · 分析' },
    { test: () => true, en: '05 · KNOWLEDGE', zh: '05 · 知识沉淀' },
  ],
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function quadPoint(p0x, p0y, cpx, cpy, p1x, p1y, t) {
  const mt = 1 - t;
  return [
    mt * mt * p0x + 2 * mt * t * cpx + t * t * p1x,
    mt * mt * p0y + 2 * mt * t * cpy + t * t * p1y,
  ];
}

function cubicPoint(x0, y0, x1, y1, x2, y2, x3, y3, t) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return [
    mt2 * mt * x0 + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3,
    mt2 * mt * y0 + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3,
  ];
}

function solarWindPath(lane, s) {
  // Parametric supersonic solar wind streamlines deflecting around bow shock (x~353)
  // and draping smoothly around Earth's magnetopause (x~394, center y=217).
  const sign = lane < 0 ? -1 : 1;
  const mag = Math.abs(lane); // 0.08..1.0
  const x = 92 + s * 678;
  const sunSpread = sign * (14 + mag * 105);
  const drift = sign * mag * 26 * Math.sin(s * Math.PI * 1.15);
  // Magnetopause deflection envelope near Earth (x=355..760)
  const shockRamp = clamp((x - 275) / 145, 0, 1);
  const smooth = shockRamp * shockRamp * (3 - 2 * shockRamp);
  const magnetopauseHalfW = 104 + mag * 72 + (x > 460 ? (x - 460) * 0.055 : 0);
  const deflectedY = 217 + sign * magnetopauseHalfW;
  const upstreamY = 217 + sunSpread + drift;
  const y = lerp(upstreamY, deflectedY, smooth * (0.55 + (1 - mag) * 0.45));
  return [x, y];
}

// Deterministic pseudo-random generator for stable visual seeding.
function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

let sharedPhotosphere = null;
let photosphereReady = false;
const photosphereWaiters = new Set();

function loadPhotosphereTexture(onReady) {
  if (photosphereReady) {
    onReady?.();
    return sharedPhotosphere;
  }
  if (onReady) photosphereWaiters.add(onReady);
  if (!sharedPhotosphere && typeof Image !== 'undefined') {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      photosphereReady = true;
      for (const cb of photosphereWaiters) cb();
      photosphereWaiters.clear();
    };
    img.src = surfaceUrl;
    sharedPhotosphere = img;
  }
  return sharedPhotosphere;
}

export function describeProbeRegion(scene, x, y, zh) {
  const list = PROBE_REGIONS[scene] || PROBE_REGIONS['solar-wind'];
  for (const item of list) {
    if (item.test(x, y)) return zh ? item.zh : item.en;
  }
  return '';
}

export function createHeroObservatoryEngine(stage, canvas, options = {}) {
  if (!stage || !canvas || typeof canvas.getContext !== 'function') return null;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return null;

  const mobileQuery = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(max-width: 720px)')
    : { matches: false };

  let scene = options.scene || 'solar-wind';
  let speed = Number(options.speed) || 1;
  let paused = Boolean(options.paused);
  let simTime = 0.65; // Start at an energetic mid-phase frame
  let lastStamp = 0;
  let rafId = 0;
  let frameCount = 0;
  let transitionPulse = 0;
  let destroyed = false;
  let dpr = 1;
  let mobileMode = Boolean(mobileQuery.matches);

  // Smoothly interpolated pointer state in 760x434 stage space
  const pointer = {
    active: false,
    x: 380,
    y: 217,
    targetX: 380,
    targetY: 217,
    strength: 0,
  };

  // Pre-seed particles once for zero per-frame allocations
  const rng = makeRng(20260729);
  const windParticles = Array.from({ length: 136 }, (_, i) => {
    const side = i % 2 === 0 ? 1 : -1;
    const mag = 0.06 + rng() * 0.94;
    return {
      lane: side * mag,
      phase: rng(),
      speed: 0.095 + (1 - mag) * 0.055 + rng() * 0.065,
      size: 1.2 + rng() * 2.1,
      wobble: rng() * TWO_PI,
      bright: 0.48 + rng() * 0.52,
    };
  });

  const solarGranules = Array.from({ length: 54 }, () => {
    const angle = rng() * TWO_PI;
    const dist = Math.sqrt(rng()) * 0.93;
    return {
      angle,
      dist,
      omega: (0.045 + (1 - Math.abs(Math.sin(angle))) * 0.045) * (0.7 + rng() * 0.6),
      size: 0.06 + rng() * 0.13,
      phase: rng() * TWO_PI,
      pulseRate: 1.1 + rng() * 1.9,
      hot: rng() > 0.45,
    };
  });

  const beltParticles = Array.from({ length: 72 }, (_, i) => ({
    shell: i < 28 ? 0.9 + rng() * 0.65 : 1.7 + rng() * 1.35,
    inner: i < 28,
    side: i % 2 === 0 ? 1 : -1,
    phase: rng() * TWO_PI,
    bounceRate: 1.4 + rng() * 1.8,
    gyroRate: 9 + rng() * 8,
    size: 1.3 + rng() * 1.7,
  }));

  const reconParticles = Array.from({ length: 52 }, (_, i) => ({
    kind: i < 22 ? 'inflow' : 'outflow',
    side: i % 2 === 0 ? 1 : -1,
    spread: (rng() - 0.5) * 2,
    phase: rng(),
    rate: 0.22 + rng() * 0.24,
    size: 1.4 + rng() * 1.9,
  }));

  function syncCanvasResolution() {
    mobileMode = Boolean(mobileQuery.matches);
    const maxDpr = mobileMode ? 1.5 : 2;
    dpr = Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1, maxDpr);
    const rect = stage.getBoundingClientRect ? stage.getBoundingClientRect() : { width: STAGE_W, height: STAGE_H };
    const cssW = Math.max(240, Math.round(rect.width || STAGE_W));
    const cssH = Math.max(137, Math.round(rect.height || STAGE_H));
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }

  function drawLivingSun(cx, cy, radius, t, opts = {}) {
    const {
      coronaGlow = 1,
      prominenceScale = 1,
      rotationRate = 0.085,
      spicules = true,
    } = opts;

    ctx.save();
    // 1. Dynamic breathing outer coronal halo
    const breath = 1 + Math.sin(t * 1.35) * 0.045;
    const outerR = radius * 1.72 * breath;
    const haloGrad = ctx.createRadialGradient(cx, cy, radius * 0.72, cx, cy, outerR);
    haloGrad.addColorStop(0, `rgba(255, 224, 145, ${0.42 * coronaGlow})`);
    haloGrad.addColorStop(0.32, `rgba(255, 128, 42, ${0.32 * coronaGlow})`);
    haloGrad.addColorStop(0.68, `rgba(235, 58, 12, ${0.12 * coronaGlow})`);
    haloGrad.addColorStop(1, 'rgba(235, 40, 5, 0)');
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, TWO_PI);
    ctx.fill();

    // 2. Rotating coronal streamer rays emanating subtly from the limb
    const rayCount = mobileMode ? 10 : 18;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < rayCount; i++) {
      const baseAngle = (i / rayCount) * TWO_PI + t * 0.032 * (i % 2 ? 1 : -0.6);
      const len = radius * (1.18 + 0.28 * Math.sin(t * 0.9 + i * 1.7));
      const width = 0.06 + 0.03 * Math.cos(t * 1.2 + i);
      const alpha = (0.04 + 0.035 * (0.5 + 0.5 * Math.sin(t * 1.4 + i * 2.1))) * coronaGlow;
      ctx.fillStyle = `rgba(255, 170, 88, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(Math.cos(baseAngle - width) * radius * 0.96, Math.sin(baseAngle - width) * radius * 0.96);
      ctx.lineTo(Math.cos(baseAngle) * len, Math.sin(baseAngle) * len);
      ctx.lineTo(Math.cos(baseAngle + width) * radius * 0.96, Math.sin(baseAngle + width) * radius * 0.96);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 3. Clipped spherical solar disk with differentially rotating photosphere texture
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TWO_PI);
    ctx.clip();

    // Base incandescent gradient
    const diskGrad = ctx.createRadialGradient(
      cx + radius * 0.14, cy - radius * 0.12, radius * 0.05,
      cx, cy, radius
    );
    diskGrad.addColorStop(0, '#fff7c2');
    diskGrad.addColorStop(0.56, '#fb7f16');
    diskGrad.addColorStop(0.92, '#b01e09');
    diskGrad.addColorStop(1, '#ffd470');
    ctx.fillStyle = diskGrad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    // Co-centered spherical photosphere mapping from the site's original 448×448
    // circular photosphere.webp (black outside r > 1.015). Never tile or drift
    // adjacent copies across the disk, so neither black corners nor source limb
    // edges can ever enter the clipped solar sphere at any time, angle, or zoom.
    const img = loadPhotosphereTexture();
    if (img && photosphereReady && img.naturalWidth > 0) {
      // Primary photosphere disk: strictly co-centered at (cx, cy) and slightly
      // oversized (radius * 1.06 => max sampled source r = 1 / 1.06 ≈ 0.943 < 1.0)
      // so the entire clipped sphere maps continuously inside the bright disk.
      const primarySize = radius * 2.12;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * rotationRate * 0.55);
      ctx.globalAlpha = 0.93;
      ctx.drawImage(img, -primarySize * 0.5, -primarySize * 0.5, primarySize, primarySize);
      ctx.restore();

      // Secondary inner-core convective shear layer: samples only the central
      // r <= 0.82 interior (scale >= 1.35, bounded wobble <= 0.085*R, subtle
      // ±1.5% anisotropic plasma shear) to create living supergranulation boiling
      // without ever exposing the source limb rim or black corners.
      const shearScale = 1.38 + 0.03 * Math.sin(t * 0.65);
      const secondarySize = radius * 2 * shearScale;
      const sx = 1 + 0.015 * Math.sin(t * 0.55);
      const sy = 1 - 0.015 * Math.sin(t * 0.55);
      const wobbleX = Math.sin(t * 0.42) * radius * 0.06;
      const wobbleY = Math.cos(t * 0.34) * radius * 0.06;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-t * rotationRate * 0.34 + 1.35);
      ctx.scale(sx, sy);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.24 + 0.06 * Math.sin(t * 1.15);
      ctx.drawImage(
        img,
        -secondarySize * 0.5 + wobbleX,
        -secondarySize * 0.5 + wobbleY,
        secondarySize,
        secondarySize
      );
      ctx.restore();
    }

    // 4. Boiling animated plasma convection cells & active-region faculae
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const cellLimit = mobileMode ? 26 : solarGranules.length;
    for (let i = 0; i < cellLimit; i++) {
      const g = solarGranules[i];
      const a = g.angle + t * g.omega * (1 + 0.25 * prominenceScale);
      const radialDrift = g.dist + Math.sin(t * 0.6 + g.phase) * 0.04;
      const gx = cx + Math.cos(a) * radius * radialDrift;
      const gy = cy + Math.sin(a) * radius * radialDrift;
      if (gx < -radius || gx > STAGE_W + radius || gy < -radius || gy > STAGE_H + radius) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * g.pulseRate + g.phase);
      const gr = radius * g.size * (0.78 + 0.38 * pulse);
      const alpha = (g.hot ? 0.24 : 0.14) * pulse;
      const cellGrad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
      cellGrad.addColorStop(0, g.hot ? `rgba(255, 250, 200, ${alpha.toFixed(3)})` : `rgba(255, 168, 66, ${alpha.toFixed(3)})`);
      cellGrad.addColorStop(1, 'rgba(255, 92, 18, 0)');
      ctx.fillStyle = cellGrad;
      ctx.beginPath();
      ctx.arc(gx, gy, gr, 0, TWO_PI);
      ctx.fill();
    }
    ctx.restore();

    // 5. Realistic solar limb darkening + incandescent chromospheric rim
    const limbGrad = ctx.createRadialGradient(cx, cy, radius * 0.52, cx, cy, radius);
    limbGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    limbGrad.addColorStop(0.76, 'rgba(92, 16, 4, 0.24)');
    limbGrad.addColorStop(0.95, 'rgba(130, 18, 4, 0.56)');
    limbGrad.addColorStop(1, 'rgba(255, 214, 122, 0.48)');
    ctx.fillStyle = limbGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TWO_PI);
    ctx.fill();
    ctx.restore(); // end disk clip

    // 6. Flickering chromospheric spicule rim
    if (spicules) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255, 220, 134, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 0.5, 0, TWO_PI);
      ctx.stroke();

      const jetCount = mobileMode ? 18 : 34;
      for (let i = 0; i < jetCount; i++) {
        const a = (i / jetCount) * TWO_PI + Math.sin(t * 0.7 + i) * 0.04;
        const px = cx + Math.cos(a) * radius;
        const py = cy + Math.sin(a) * radius;
        if (px < -18 || px > STAGE_W + 18 || py < -18 || py > STAGE_H + 18) continue;
        const h = (2.5 + 5.5 * (0.5 + 0.5 * Math.sin(t * 3.1 + i * 2.3))) * prominenceScale;
        ctx.strokeStyle = `rgba(255, 194, 102, ${(0.28 + 0.32 * Math.sin(t * 2.4 + i) ** 2).toFixed(3)})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(a) * h, py + Math.sin(a) * h);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawGlowDot(x, y, r, innerColor, outerColor) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, innerColor);
    g.addColorStop(1, outerColor);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    ctx.fill();
  }

  function drawSolarWind(t, px, py) {
    // Parallax micro-shift from pointer/touch
    const ox = px * 5;
    const oy = py * 4;

    // 1. Living Sun locked to SVG center (28, 217) with radius 132 so hover parallax
    // never separates the Canvas solar disk from the underlying SVG limb.
    drawLivingSun(28, 217, 132, t, {
      coronaGlow: 1.05,
      prominenceScale: 1.0,
      rotationRate: 0.11,
    });

    // 2. Luminous coronal magnetic arches & streaming plasma parcels emerging from the living limb
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const loops = [
      [105, 118, 161, 8, 293, 147, 155, 159],
      [113, 119, 152, 32, 267, 148, 153, 156],
      [132, 282, 200, 246, 227, 342, 111, 319],
      [148, 263, 231, 251, 244, 317, 114, 323],
    ];
    for (let li = 0; li < loops.length; li++) {
      const L = loops[li];
      const breathe = 0.52 + 0.25 * Math.sin(t * 2.1 + li * 1.3);
      ctx.strokeStyle = `rgba(255, 206, 122, ${breathe.toFixed(3)})`;
      ctx.lineWidth = li % 2 === 0 ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.moveTo(L[0] + ox * 0.4, L[1] + oy * 0.4);
      ctx.bezierCurveTo(
        L[2] + ox * 0.4, L[3] + oy * 0.4,
        L[4] + ox * 0.4, L[5] + oy * 0.4,
        L[6] + ox * 0.4, L[7] + oy * 0.4
      );
      ctx.stroke();

      const count = mobileMode ? 3 : 5;
      for (let k = 0; k < count; k++) {
        const u = (t * (0.28 + li * 0.05) + k / count) % 1;
        const [x, y] = cubicPoint(L[0], L[1], L[2], L[3], L[4], L[5], L[6], L[7], u);
        drawGlowDot(x + ox * 0.4, y + oy * 0.4, 7.2, 'rgba(255, 248, 200, 0.85)', 'rgba(255, 130, 38, 0)');
      }
    }

    // 3. Supersonic solar wind plasma stream + Alfvénic wavelets deflecting at bow shock
    const count = mobileMode ? 54 : windParticles.length;
    for (let i = 0; i < count; i++) {
      const p = windParticles[i];
      const s = (p.phase + t * p.speed) % 1;
      const [x0, y0] = solarWindPath(p.lane, s);
      const [x1, y1] = solarWindPath(p.lane, Math.max(0, s - 0.028));
      const wave = Math.sin(t * 3.8 + p.wobble + s * 11) * (2.2 + s * 3.2);
      const x = x0 + ox * (0.3 + s * 0.7);
      const y = y0 + wave + oy * (0.3 + s * 0.7);
      const tx = x1 + ox * (0.3 + s * 0.7);
      const ty = y1 + wave * 0.8 + oy * (0.3 + s * 0.7);

      // Color shifts physically from warm solar plasma -> shocked magnetosheath cyan
      const cool = clamp((x - 270) / 180, 0, 1);
      const rCol = Math.round(lerp(255, 118, cool));
      const gCol = Math.round(lerp(186, 242, cool));
      const bCol = Math.round(lerp(96, 255, cool));
      const fade = Math.sin(s * Math.PI) * p.bright;

      ctx.strokeStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${(0.72 * fade).toFixed(3)})`;
      ctx.lineWidth = p.size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(x, y);
      ctx.stroke();

      if (p.size > 2.2) {
        drawGlowDot(x, y, p.size * 2.7, `rgba(${rCol}, ${gCol}, ${bCol}, ${(0.45 * fade).toFixed(3)})`, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);
      }
    }

    // 4. Shimmering bow shock compression wave & magnetopause boundary shimmer
    const shockPulse = 0.24 + 0.14 * Math.sin(t * 2.6);
    ctx.strokeStyle = `rgba(255, 224, 162, ${shockPulse.toFixed(3)})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(735 + ox, 53 + oy);
    ctx.quadraticCurveTo(358 + ox, 47 + oy, 353 + ox, 217 + oy);
    ctx.quadraticCurveTo(358 + ox, 387 + oy, 735 + ox, 381 + oy);
    ctx.stroke();

    // 5. Magnetotail plasma sheet drift & Earth auroral shimmer
    const tailCount = mobileMode ? 6 : 12;
    for (let i = 0; i < tailCount; i++) {
      const u = (t * 0.22 + i / tailCount) % 1;
      const x = lerp(575, 756, u) + ox;
      const y = 217 + Math.sin(u * 9 - t * 3 + i) * 14 + oy;
      drawGlowDot(x, y, 6.5, 'rgba(130, 245, 255, 0.52)', 'rgba(55, 168, 255, 0)');
    }
    // Earth polar auroral oval pulse at (526, 217)
    const aura = 0.42 + 0.28 * Math.sin(t * 2.9);
    drawGlowDot(522 + ox, 193 + oy, 11, `rgba(116, 252, 232, ${aura.toFixed(3)})`, 'rgba(72, 224, 255, 0)');
    drawGlowDot(530 + ox, 241 + oy, 11, `rgba(116, 252, 232, ${aura.toFixed(3)})`, 'rgba(72, 224, 255, 0)');

    // 6. Animated sampling spacecraft gliding smoothly along upstream sampling path
    const scU = 0.15 + 0.72 * (0.5 + 0.5 * Math.sin(t * 0.42 - 0.6));
    const [sx, sy] = quadPoint(201, 365, 342, 277, 293, 81, scU);
    const ringR = 5 + ((t * 14) % 18);
    const ringAlpha = (1 - (ringR - 5) / 18) * 0.65;
    ctx.strokeStyle = `rgba(255, 225, 166, ${ringAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(sx + ox * 0.8, sy + oy * 0.8, ringR, 0, TWO_PI);
    ctx.stroke();
    drawGlowDot(sx + ox * 0.8, sy + oy * 0.8, 5, 'rgba(255, 245, 200, 0.95)', 'rgba(255, 196, 98, 0)');

    ctx.restore();
  }

  function drawSolarCorona(t, px, py) {
    const ox = px * 5;
    const oy = py * 4;
    // Living curved solar limb locked to SVG center (351, 733) radius 490
    drawLivingSun(351, 733, 490, t, {
      coronaGlow: 0.95,
      prominenceScale: 1.2,
      rotationRate: 0.065,
    });

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Bidirectional plasma condensations racing along closed coronal arcades
    const arcCount = mobileMode ? 8 : 16;
    for (let i = 0; i < arcCount; i++) {
      const idx = Math.floor((i / arcCount) * 16);
      const u = (t * (0.24 + (i % 4) * 0.055) + i * 0.19) % 1;
      const dir = i % 2 === 0 ? u : 1 - u;
      const [x, y] = cubicPoint(
        128 + idx * 7, 318,
        62 + idx * 13, 85 - idx * 7,
        588 - idx * 15, -153 + idx * 25,
        484 - idx * 6, 284,
        dir
      );
      const glow = 0.45 + 0.55 * Math.sin(dir * Math.PI);
      drawGlowDot(x + ox, y + oy, 6 + (i % 3) * 2.5, `rgba(255, 245, 196, ${(0.85 * glow).toFixed(3)})`, 'rgba(255, 128, 38, 0)');
    }
    // Lower bright foreground arcade crossing over the boiling solar limb
    for (let j = 0; j < 7; j++) {
      const a = 0.34 + 0.16 * Math.sin(t * 1.9 + j * 0.8);
      ctx.strokeStyle = `rgba(255, 212, 130, ${a.toFixed(3)})`;
      ctx.lineWidth = j % 2 === 0 ? 1.7 : 1.1;
      ctx.beginPath();
      ctx.moveTo(49 + j * 6 + ox * 0.6, 341 + oy * 0.6);
      ctx.bezierCurveTo(
        64 + j * 1 + ox * 0.6, 200 + j * 10 + oy * 0.6,
        270 - j * 11 + ox * 0.6, 157 + j * 8 + oy * 0.6,
        260 - j * 7 + ox * 0.6, 277 + oy * 0.6
      );
      ctx.stroke();
    }
    for (let i = 0; i < (mobileMode ? 5 : 10); i++) {
      const u = (t * 0.34 + i * 0.11) % 1;
      const [x, y] = cubicPoint(62, 336, 76, 212, 248, 168, 240, 275, u);
      drawGlowDot(x + ox * 0.7, y + oy * 0.7, 7, 'rgba(255, 250, 212, 0.88)', 'rgba(255, 120, 32, 0)');
    }
    // Open coronal plume plasma rising upward on the right
    for (let i = 0; i < (mobileMode ? 9 : 18); i++) {
      const k = i % 10;
      const u = (t * (0.28 + (i % 3) * 0.07) + i * 0.17) % 1;
      const [x, y] = quadPoint(490 + 9 * k, 325, 499 + 12 * k, 104 + 6 * k, 586 + 24 * k, -11, u);
      const sway = Math.sin(t * 2.4 + u * 5 + i) * 5;
      drawGlowDot(x + sway + ox, y + oy, 5.5, `rgba(255, 232, 164, ${(0.72 * (1 - u)).toFixed(3)})`, 'rgba(255, 146, 54, 0)');
    }
    // Active region footpoint flares
    const f1 = 0.65 + 0.35 * Math.sin(t * 2.4);
    const f2 = 0.65 + 0.35 * Math.cos(t * 1.9);
    drawGlowDot(438 + ox * 0.4, 252 + oy * 0.4, 42 * f1, 'rgba(255, 242, 185, 0.55)', 'rgba(255, 110, 24, 0)');
    drawGlowDot(175 + ox * 0.4, 278 + oy * 0.4, 34 * f2, 'rgba(255, 242, 185, 0.52)', 'rgba(255, 110, 24, 0)');
    ctx.restore();
  }

  function drawSolarFlare(t, px, py) {
    const ox = px * 5;
    const oy = py * 4;
    // Living solar limb locked to SVG center (380, 906), R=625
    drawLivingSun(380, 906, 625, t, {
      coronaGlow: 0.9,
      prominenceScale: 1.15,
      rotationRate: 0.055,
    });

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const burst = 0.55 + 0.45 * Math.sin(t * 3.1) ** 2;

    // X-point energy release flare core at (378, 125)
    drawGlowDot(378 + ox, 125 + oy, 64 + 34 * burst, `rgba(255, 253, 224, ${(0.75 * burst).toFixed(3)})`, 'rgba(255, 118, 28, 0)');
    // Expanding shock/diffraction cross spikes
    ctx.strokeStyle = `rgba(255, 250, 215, ${(0.45 + 0.4 * burst).toFixed(3)})`;
    ctx.lineWidth = 2;
    const span = 88 + 52 * burst;
    ctx.beginPath();
    ctx.moveTo(378 - span + ox, 125 + oy);
    ctx.lineTo(378 + span + ox, 125 + oy);
    ctx.moveTo(378 + ox, 125 - span * 0.42 + oy);
    ctx.lineTo(378 + ox, 125 + span * 0.48 + oy);
    ctx.stroke();

    // Non-thermal electron beams precipitating down loop legs into flare ribbons
    const beams = mobileMode ? 10 : 20;
    for (let i = 0; i < beams; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const u = (t * (0.72 + (i % 3) * 0.14) + i * 0.13) % 1;
      const spread = (i % 5) * 14;
      const endX = side < 0 ? 205 + spread : 592 - spread;
      const cpX = side < 0 ? 228 + spread * 0.5 : 535 - spread * 0.5;
      const [x, y] = quadPoint(378, 125, cpX, 195, endX, 332, u);
      drawGlowDot(x + ox, y + oy, 5.2, 'rgba(255, 255, 238, 0.92)', 'rgba(255, 152, 54, 0)');
    }

    // Upward escaping reconnection plasmoids
    for (let i = 0; i < (mobileMode ? 3 : 5); i++) {
      const u = (t * 0.42 + i / 5) % 1;
      const y = lerp(122, -12, u);
      const r = 6 + u * 11;
      drawGlowDot(378 + Math.sin(t * 2 + i) * 6 + ox, y + oy, r, `rgba(175, 248, 255, ${(0.68 * (1 - u)).toFixed(3)})`, 'rgba(72, 198, 255, 0)');
    }

    // Incandescent chromospheric flare ribbons over the solar limb
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(255, 114, 28, ${(0.55 + 0.3 * burst).toFixed(3)})`;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(96 + ox * 0.4, 386 + oy * 0.4);
    ctx.quadraticCurveTo(148 + ox * 0.4, 334 + oy * 0.4, 342 + ox * 0.4, 330 + oy * 0.4);
    ctx.moveTo(451 + ox * 0.4, 304 + oy * 0.4);
    ctx.bezierCurveTo(515 + ox * 0.4, 336 + oy * 0.4, 607 + ox * 0.4, 306 + oy * 0.4, 678 + ox * 0.4, 378 + oy * 0.4);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 252, 204, ${(0.78 + 0.2 * burst).toFixed(3)})`;
    ctx.lineWidth = 3.8;
    ctx.stroke();
    ctx.restore();

    // Footpoint chromospheric ribbon brightenings
    drawGlowDot(254 + ox * 0.5, 322 + oy * 0.5, 42 + 18 * burst, 'rgba(255, 248, 198, 0.62)', 'rgba(255, 90, 20, 0)');
    drawGlowDot(520 + ox * 0.5, 321 + oy * 0.5, 46 + 18 * burst, 'rgba(255, 248, 198, 0.62)', 'rgba(255, 90, 20, 0)');
    ctx.restore();
  }

  function drawCME(t, px, py) {
    const ox = px * 5;
    const oy = py * 4;

    // 1. Expanding CME-driven shock front & restrained helical flux-rope accents
    // drawn cleanly outside the solar limb (x > 189) before the Sun disk so
    // the solar silhouette stays crisp and lines never overwhelm the flux rope.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let wave = 0; wave < 2; wave++) {
      const cycle = (t * 0.19 + wave * 0.5) % 1;
      const frontX = lerp(290, 720, cycle);
      const radiusY = lerp(82, 192, cycle);
      const alpha = Math.sin(cycle * Math.PI);

      // Leading CME-driven shock front
      ctx.strokeStyle = `rgba(128, 242, 255, ${(0.52 * alpha).toFixed(3)})`;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.ellipse(frontX - radiusY * 0.42 + ox, 217 + oy, radiusY * 0.56, radiusY, 0, -Math.PI * 0.46, Math.PI * 0.46);
      ctx.stroke();

      // Subtle helical flux-rope windings complementing (not cluttering) the SVG rope
      const coilCount = mobileMode ? 5 : 8;
      for (let i = 0; i < coilCount; i++) {
        const frac = i / (coilCount - 1);
        const angle = (frac - 0.5) * 2.3;
        const cx = frontX - radiusY * 0.56 + Math.cos(angle) * radiusY * 0.44 + ox;
        if (cx < 228) continue;
        const cy = 217 + Math.sin(angle) * radiusY * 0.64 + oy;
        const spin = t * 1.2 + i * 0.45;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle + Math.sin(spin) * 0.1);
        ctx.strokeStyle = `rgba(255, 214, 128, ${(0.22 * alpha).toFixed(3)})`;
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.ellipse(0, 0, 14 + cycle * 22, 6 + cycle * 9, 0, 0, TWO_PI);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();

    // 2. Coherent Living Sun locked to SVG center (42, 217), R=147 (syncs with PROBE_REGIONS.cme)
    drawLivingSun(42, 217, 147, t, {
      coronaGlow: 1.05,
      prominenceScale: 1.15,
      rotationRate: 0.12,
    });

    // 3. Ejecta plasma filaments emerging off the coronal limb (x >= 196) into the CME cavity
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const pCount = mobileMode ? 22 : 40;
    for (let i = 0; i < pCount; i++) {
      const u = (t * (0.31 + (i % 5) * 0.04) + i * 0.137) % 1;
      const spread = ((i % 11) - 5) / 5;
      const x = lerp(196, 738, u) + ox;
      const y = 217 + spread * (44 + u * 142) + Math.sin(t * 2.8 + i) * 5.5 + oy;
      const fade = Math.sin(u * Math.PI);
      drawGlowDot(x, y, 4.4, `rgba(255, 224, 146, ${(0.72 * fade).toFixed(3)})`, 'rgba(255, 118, 36, 0)');
    }
    ctx.restore();
  }

  function drawReconnection(t, px, py) {
    const ox = px * 5;
    const oy = py * 4;
    const cx = 380 + ox;
    const cy = 217 + oy;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Animated pinching inflow field lines migrating inward to the X-point
    const bands = mobileMode ? 3 : 5;
    for (let b = 0; b < bands; b++) {
      const progress = (t * 0.28 + b / bands) % 1;
      const yOff = lerp(180, 12, progress);
      const alpha = Math.sin(progress * Math.PI) * 0.62;
      ctx.strokeStyle = `rgba(122, 242, 255, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.7;
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-6, cy + sgn * (yOff + 48));
        ctx.bezierCurveTo(cx - 170, cy + sgn * (yOff + 40), cx - 68, cy + sgn * yOff, cx, cy + sgn * yOff);
        ctx.bezierCurveTo(cx + 68, cy + sgn * yOff, cx + 170, cy + sgn * (yOff + 40), STAGE_W + 6, cy + sgn * (yOff + 48));
        ctx.stroke();
      }
    }

    // Snapping reconnected flux loops accelerating outward left & right
    const jetLoops = mobileMode ? 3 : 5;
    for (let j = 0; j < jetLoops; j++) {
      const progress = (t * 0.42 + j / jetLoops) % 1;
      const tipX = lerp(24, 375, progress);
      const spreadY = lerp(22, 108, progress);
      const alpha = Math.sin(progress * Math.PI) * 0.78;
      ctx.strokeStyle = `rgba(255, 188, 102, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.9;
      for (const sgn of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + sgn * (tipX + 260), cy - spreadY);
        ctx.quadraticCurveTo(cx + sgn * tipX, cy, cx + sgn * (tipX + 260), cy + spreadY);
        ctx.stroke();
      }
    }

    // Inflow & Alfvénic outflow plasma parcels + plasmoids
    const count = mobileMode ? 28 : reconParticles.length;
    for (let i = 0; i < count; i++) {
      const p = reconParticles[i];
      const u = (p.phase + t * p.rate) % 1;
      if (p.kind === 'inflow') {
        const y = cy + p.side * lerp(188, 14, u);
        const x = cx + p.spread * lerp(135, 18, u);
        drawGlowDot(x, y, p.size * 2.5, 'rgba(148, 248, 255, 0.78)', 'rgba(56, 178, 255, 0)');
      } else {
        const accel = u * u;
        const x = cx + p.side * lerp(14, 378, accel);
        const y = cy + p.spread * lerp(8, 72, u);
        drawGlowDot(x, y, p.size * 3.1, 'rgba(255, 224, 152, 0.88)', 'rgba(255, 118, 36, 0)');
      }
    }

    // Pulsating diffusion region X-point core
    const xPulse = 1 + 0.22 * Math.sin(t * 4.2);
    drawGlowDot(cx, cy, 46 * xPulse, 'rgba(220, 255, 255, 0.88)', 'rgba(72, 232, 255, 0)');
    drawGlowDot(cx, cy, 92 * xPulse, 'rgba(255, 178, 92, 0.34)', 'rgba(255, 92, 28, 0)');
    ctx.restore();
  }

  function drawRadiationBelt(t, px, py) {
    const ox = px * 5;
    const oy = py * 4;
    ctx.save();
    ctx.translate(380 + ox, 217 + oy);
    ctx.rotate((-13 * Math.PI) / 180);
    ctx.globalCompositeOperation = 'lighter';

    // Trapped Van Allen particles executing bounce + gyration along dipole shells (r = L cos²λ)
    const count = mobileMode ? 36 : beltParticles.length;
    for (let i = 0; i < count; i++) {
      const p = beltParticles[i];
      const lambda = Math.sin(t * p.bounceRate + p.phase) * (p.inner ? 0.88 : 1.04);
      const cosL = Math.cos(lambda);
      const rEquatorial = p.inner ? 105 + p.shell * 36 : 155 + p.shell * 52;
      const r = rEquatorial * cosL * cosL;
      const gyro = Math.sin(t * p.gyroRate + p.phase) * (p.inner ? 4.5 : 7.5);
      const x = p.side * (r * cosL) + gyro * 0.45;
      const y = r * Math.sin(lambda) + gyro * 0.25;
      const mirrorGlow = 0.55 + 0.45 * Math.abs(Math.sin(t * p.bounceRate + p.phase));
      const color = p.inner
        ? `rgba(148, 248, 255, ${(0.88 * mirrorGlow).toFixed(3)})`
        : `rgba(255, 212, 126, ${(0.88 * mirrorGlow).toFixed(3)})`;
      drawGlowDot(x, y, p.size * 3.1, color, 'rgba(0, 0, 0, 0)');
    }

    // Polar auroral ovals above/below Earth dipole axis
    const aura = 0.55 + 0.3 * Math.sin(t * 2.8);
    ctx.strokeStyle = `rgba(116, 255, 224, ${aura.toFixed(3)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, -54, 22, 6, 0, 0, TWO_PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 54, 22, 6, 0, 0, TWO_PI);
    ctx.stroke();
    ctx.restore();
  }

  function drawPolarization(t, px, py) {
    const ox = px * 4;
    const oy = py * 4;
    const phaseShift = pointer.active ? px * 1.4 : 0;
    const omega = t * 2.4 + phaseShift;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const centers = [152, 380, 608];

    // Q dial: horizontal & vertical oscillating linear electric field vectors
    {
      const cx = centers[0] + ox;
      const cy = 218 + oy;
      const amp = Math.sin(omega) * 62;
      const ampOrth = Math.cos(omega) * 62;
      ctx.strokeStyle = 'rgba(128, 246, 255, 0.88)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx - amp, cy);
      ctx.lineTo(cx + amp, cy);
      ctx.stroke();
      drawGlowDot(cx + amp, cy, 8, 'rgba(190, 255, 255, 0.95)', 'rgba(72, 224, 255, 0)');
      drawGlowDot(cx - amp, cy, 8, 'rgba(190, 255, 255, 0.95)', 'rgba(72, 224, 255, 0)');

      ctx.strokeStyle = 'rgba(255, 192, 108, 0.82)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - ampOrth);
      ctx.lineTo(cx, cy + ampOrth);
      ctx.stroke();
      drawGlowDot(cx, cy + ampOrth, 7, 'rgba(255, 232, 168, 0.9)', 'rgba(255, 138, 42, 0)');
    }

    // U dial: ±45° diagonal linear polarization phasors
    {
      const cx = centers[1] + ox;
      const cy = 218 + oy;
      const a1 = Math.sin(omega + 0.6) * 44;
      const a2 = Math.cos(omega + 0.6) * 44;
      ctx.strokeStyle = 'rgba(128, 246, 255, 0.88)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx - a1, cy - a1);
      ctx.lineTo(cx + a1, cy + a1);
      ctx.stroke();
      drawGlowDot(cx + a1, cy + a1, 8, 'rgba(190, 255, 255, 0.95)', 'rgba(72, 224, 255, 0)');

      ctx.strokeStyle = 'rgba(255, 192, 108, 0.82)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - a2, cy + a2);
      ctx.lineTo(cx + a2, cy - a2);
      ctx.stroke();
      drawGlowDot(cx + a2, cy - a2, 7, 'rgba(255, 232, 168, 0.9)', 'rgba(255, 138, 42, 0)');
    }

    // V dial: counter-rotating circular polarization vectors with luminous helical trails
    {
      const cx = centers[2] + ox;
      const cy = 218 + oy;
      for (const mode of [
        { r: 61, dir: 1, col: [130, 246, 255] },
        { r: 37, dir: -1, col: [255, 198, 112] },
      ]) {
        const theta = omega * mode.dir;
        const steps = mobileMode ? 12 : 20;
        for (let s = 0; s < steps; s++) {
          const a = theta - mode.dir * s * 0.14;
          const fade = (1 - s / steps) * 0.72;
          const x = cx + Math.cos(a) * mode.r;
          const y = cy + Math.sin(a) * mode.r;
          ctx.fillStyle = `rgba(${mode.col[0]}, ${mode.col[1]}, ${mode.col[2]}, ${fade.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, 2.2 * (1 - s / steps) + 0.8, 0, TWO_PI);
          ctx.fill();
        }
        const hx = cx + Math.cos(theta) * mode.r;
        const hy = cy + Math.sin(theta) * mode.r;
        ctx.strokeStyle = `rgba(${mode.col[0]}, ${mode.col[1]}, ${mode.col[2]}, 0.55)`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(hx, hy);
        ctx.stroke();
        drawGlowDot(hx, hy, 9.5, `rgba(${mode.col[0]}, ${mode.col[1]}, ${mode.col[2]}, 0.95)`, 'rgba(0, 0, 0, 0)');
      }
    }
    ctx.restore();
  }

  function drawPlasmaWaves(t, px, py) {
    const ox = px * 4;
    const oy = py * 4;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Traveling Gaussian wave packet: group velocity vg vs faster phase velocity vp
    const packetCenter = ((t * 105) % 680) + 40;
    const samples = mobileMode ? 90 : 160;
    const drawWave = (width, alpha, phaseOffset) => {
      ctx.strokeStyle = `rgba(136, 246, 255, ${alpha})`;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const x = 54 + (i / samples) * 652;
        // Wrap distance for seamless periodic packet motion
        let dx = x - packetCenter;
        if (dx > 340) dx -= 680;
        if (dx < -340) dx += 680;
        const env = Math.exp(-(dx * dx) / 14500);
        const y = 218 + 94 * env * Math.sin(x * 0.088 - t * 6.8 + phaseOffset);
        if (i === 0) ctx.moveTo(x + ox, y + oy);
        else ctx.lineTo(x + ox, y + oy);
      }
      ctx.stroke();
    };

    drawWave(9, 0.16, 0);
    drawWave(2.4, 0.92, 0);

    // Moving dashed envelope highlight
    ctx.strokeStyle = 'rgba(255, 198, 114, 0.55)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 6]);
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      for (let i = 0; i <= 70; i++) {
        const x = 54 + (i / 70) * 652;
        let dx = x - packetCenter;
        if (dx > 340) dx -= 680;
        if (dx < -340) dx += 680;
        const env = Math.exp(-(dx * dx) / 14500);
        const y = 218 + sgn * 96 * env;
        if (i === 0) ctx.moveTo(x + ox, y + oy);
        else ctx.lineTo(x + ox, y + oy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Gyration/perturbation rings & surfing resonant electrons
    for (let i = 0; i < 7; i++) {
      const rx = 94 + i * 95;
      let dx = rx - packetCenter;
      if (dx > 340) dx -= 680;
      if (dx < -340) dx += 680;
      const env = Math.exp(-(dx * dx) / 14500);
      if (env < 0.08) continue;
      const yOsc = 218 + 94 * env * Math.sin(rx * 0.088 - t * 6.8);
      drawGlowDot(rx + ox, yOsc + oy, 7 + 8 * env, `rgba(255, 240, 188, ${(0.88 * env).toFixed(3)})`, 'rgba(92, 232, 255, 0)');
    }
    ctx.restore();
  }

  function drawObservationPipeline(t, px, py) {
    const ox = px * 3;
    const oy = py * 3;
    // Living mini Sun at (-8, 191) R=64 and processed output solar image at (647, 192) R=38,
    // locked to SVG centers so the output disk stays centered inside its reticle brackets.
    drawLivingSun(-8, 191, 64, t, {
      coronaGlow: 0.9,
      prominenceScale: 0.75,
      rotationRate: 0.14,
      spicules: false,
    });
    drawLivingSun(647, 192, 38, t, {
      coronaGlow: 0.72,
      prominenceScale: 0.55,
      rotationRate: 0.14,
      spicules: false,
    });

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Incoming solar photons into telescope aperture
    for (let i = 0; i < 9; i++) {
      const u = (t * 0.7 + i / 9) % 1;
      const x = lerp(48, 134, u) + ox;
      const spread = ((i % 3) - 1) * lerp(22, 3, u);
      drawGlowDot(x, 192 + spread + oy, 4.8, 'rgba(255, 232, 152, 0.92)', 'rgba(255, 138, 42, 0)');
    }

    // Active pipeline stage pulse scanning across 4 stations
    const stations = [149, 315, 481, 647];
    const activePhase = (t * 0.55) % 4;
    for (let i = 0; i < stations.length; i++) {
      const dist = Math.min(Math.abs(activePhase - i), 4 - Math.abs(activePhase - i));
      const energy = clamp(1 - dist * 1.15, 0, 1);
      if (energy > 0.02) {
        ctx.strokeStyle = i % 2 ? `rgba(128, 246, 255, ${(0.85 * energy).toFixed(3)})` : `rgba(255, 192, 108, ${(0.85 * energy).toFixed(3)})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(stations[i] + ox, 192 + oy, 67 + energy * 4, t + i, t + i + Math.PI * 1.35);
        ctx.stroke();
      }
    }

    // CCD scan line sweeping across RAW DATA station (315, 192)
    const scanY = 162 + ((t * 48) % 60);
    ctx.strokeStyle = 'rgba(130, 248, 255, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(286 + ox, scanY + oy);
    ctx.lineTo(344 + ox, scanY + oy);
    ctx.stroke();

    // Processing calibration beads oscillating smoothly at (481, 192)
    for (let n = 0; n < 3; n++) {
      const bx = 481 + Math.sin(t * (1.8 + n * 0.6) + n * 2.1) * 24 + ox;
      const by = 192 + (n - 1) * 21 + oy;
      drawGlowDot(bx, by, 7, 'rgba(255, 224, 150, 0.92)', 'rgba(255, 146, 52, 0)');
    }

    // Streaming data packets between stages & along bottom bus
    for (let n = 0; n < 3; n++) {
      const u = (t * 0.95 + n * 0.33) % 1;
      const x = lerp(218 + 166 * n, 248 + 166 * n, u) + ox;
      drawGlowDot(x, 192 + oy, 5.5, 'rgba(155, 250, 255, 0.92)', 'rgba(72, 198, 255, 0)');
    }
    for (let k = 0; k < 4; k++) {
      const u = (t * 0.32 + k * 0.25) % 1;
      drawGlowDot(lerp(64, 705, u) + ox, 352 + oy, 6.2, 'rgba(255, 214, 132, 0.88)', 'rgba(255, 130, 38, 0)');
    }
    ctx.restore();
  }

  function drawResearchWorkflow(t, px, py) {
    const ox = px * 3;
    const oy = py * 3;
    const pts = [
      [113, 130],
      [380, 130],
      [647, 130],
      [513, 298],
      [246, 298],
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Orbiting signal pulses traveling around the 5-stage knowledge cycle
    const total = pts.length;
    const headPos = (t * 0.62) % total;
    for (let p = 0; p < 3; p++) {
      const pos = (headPos + p * (total / 3)) % total;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = pts[idx];
      const b = pts[(idx + 1) % total];
      const x = lerp(a[0], b[0], frac) + ox;
      const y = lerp(a[1], b[1], frac) + oy;
      drawGlowDot(x, y, 10, p === 0 ? 'rgba(255, 232, 165, 0.95)' : 'rgba(136, 246, 255, 0.88)', 'rgba(0, 0, 0, 0)');
    }

    // Active rotating orbital halo around the current workflow stage
    for (let i = 0; i < total; i++) {
      const dist = Math.min(Math.abs(headPos - i), total - Math.abs(headPos - i));
      const energy = clamp(1 - dist * 0.9, 0, 1);
      const [x, y] = pts[i];
      ctx.strokeStyle = i % 2
        ? `rgba(130, 246, 255, ${(0.22 + 0.68 * energy).toFixed(3)})`
        : `rgba(255, 190, 108, ${(0.22 + 0.68 * energy).toFixed(3)})`;
      ctx.lineWidth = 1.6 + energy * 1.4;
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, 68 + energy * 5, t * 0.9 + i, t * 0.9 + i + Math.PI * 1.25);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPointerProbe(t) {
    if (pointer.strength <= 0.02) return;
    const x = pointer.x;
    const y = pointer.y;
    const a = pointer.strength;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Precision optical crosshair reticle
    const r = 16 + Math.sin(t * 3.5) * 1.5;
    ctx.strokeStyle = `rgba(132, 246, 255, ${(0.58 * a).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 198, 120, ${(0.65 * a).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(x - r - 6, y); ctx.lineTo(x - r + 4, y);
    ctx.moveTo(x + r - 4, y); ctx.lineTo(x + r + 6, y);
    ctx.moveTo(x, y - r - 6); ctx.lineTo(x, y - r + 4);
    ctx.moveTo(x, y + r - 4); ctx.lineTo(x, y + r + 6);
    ctx.stroke();

    drawGlowDot(x, y, 6, `rgba(210, 252, 255, ${(0.85 * a).toFixed(3)})`, 'rgba(84, 224, 255, 0)');
    ctx.restore();
  }

  const renderers = {
    'solar-wind': drawSolarWind,
    'solar-corona': drawSolarCorona,
    'solar-flare': drawSolarFlare,
    cme: drawCME,
    'magnetic-reconnection': drawReconnection,
    'radiation-belt': drawRadiationBelt,
    polarization: drawPolarization,
    'plasma-waves': drawPlasmaWaves,
    'observation-pipeline': drawObservationPipeline,
    'research-workflow': drawResearchWorkflow,
  };

  function renderFrame() {
    syncCanvasResolution();
    const scaleX = canvas.width / STAGE_W;
    const scaleY = canvas.height / STAGE_H;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

    // Smooth pointer inertia
    pointer.x += (pointer.targetX - pointer.x) * 0.16;
    pointer.y += (pointer.targetY - pointer.y) * 0.16;
    pointer.strength += ((pointer.active ? 1 : 0) - pointer.strength) * 0.14;

    const px = pointer.strength * ((pointer.x / STAGE_W) * 2 - 1);
    const py = pointer.strength * ((pointer.y / STAGE_H) * 2 - 1);

    const draw = renderers[scene] || drawSolarWind;
    draw(simTime, px, py);
    drawPointerProbe(simTime);

    // Brief optical iris flash on scene switch (never hides content)
    if (transitionPulse > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(120, 232, 255, ${(transitionPulse * 0.11).toFixed(3)})`;
      ctx.fillRect(0, 0, STAGE_W, STAGE_H);
      ctx.restore();
      transitionPulse *= 0.84;
    }

    frameCount++;
    stage.dataset.engineFrames = String(frameCount);
  }

  function tick(stamp) {
    rafId = 0;
    if (destroyed || paused) return;
    if (!lastStamp) lastStamp = stamp;
    const rawDt = (stamp - lastStamp) / 1000;

    // Adaptive cadence on narrow/mobile screens (~36fps budget, still buttery and lively)
    if (mobileMode && rawDt < 0.025) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    lastStamp = stamp;
    const dt = Math.min(rawDt, 0.05);
    simTime += dt * speed;
    renderFrame();
    if (!paused && !destroyed) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function startLoop() {
    if (destroyed || paused || rafId) return;
    lastStamp = 0;
    stage.dataset.engineState = 'running';
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastStamp = 0;
    stage.dataset.engineState = 'paused';
  }

  loadPhotosphereTexture(() => {
    if (!destroyed) renderFrame();
  });

  // Initial representative frame immediately so even paused/reduced-motion looks rich
  stage.dataset.engineScene = scene;
  stage.dataset.engineSpeed = String(speed);
  renderFrame();
  if (!paused) startLoop();

  return {
    setScene(nextScene) {
      if (scene === nextScene) return;
      scene = nextScene;
      transitionPulse = 1;
      stage.dataset.engineScene = scene;
      renderFrame();
    },
    setPaused(nextPaused) {
      paused = Boolean(nextPaused);
      if (paused) {
        stopLoop();
        renderFrame();
      } else {
        startLoop();
      }
    },
    setSpeed(nextSpeed) {
      speed = clamp(Number(nextSpeed) || 1, 0.25, 3);
      stage.dataset.engineSpeed = String(speed);
    },
    setPointer(clientX, clientY, active) {
      pointer.active = Boolean(active);
      if (active) {
        const rect = stage.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          pointer.targetX = clamp(((clientX - rect.left) / rect.width) * STAGE_W, 0, STAGE_W);
          pointer.targetY = clamp(((clientY - rect.top) / rect.height) * STAGE_H, 0, STAGE_H);
        }
        if (paused) renderFrame();
      } else if (paused) {
        pointer.strength = 0;
        renderFrame();
      }
      return { x: pointer.targetX, y: pointer.targetY };
    },
    resize() {
      if (!destroyed) renderFrame();
    },
    destroy() {
      destroyed = true;
      stopLoop();
    },
  };
}
