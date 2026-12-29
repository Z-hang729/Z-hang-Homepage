// Geometry is authored here. Neither SVG markup nor URLs are read from content records.
// SolarOptics.astro provides the shared optical definitions in the same document.
const series = (count, draw) => Array.from({ length: count }, (_, n) => draw(n)).join('');
const halo = (x, y, radius, color = 'warm', opacity = 1) =>
  `<circle cx="${x}" cy="${y}" r="${radius}" fill="url(#obs-${color})" opacity="${opacity}"/>`;
const path = (d, stroke, width = 1, opacity = 1, attrs = '') =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" opacity="${opacity}" ${attrs}/>`;
const field = 'url(#obs-tail)', arc = 'url(#obs-arch)', blue = '#8cf4ff', gold = '#ffb063';
const pulses = (d, color = blue, width = 2) =>
  path(d, color, width, .96, 'class="scene-animated flow" stroke-linecap="round" stroke-dasharray="8 12 2 36"');
const caption = (x, y, value) => `<text x="${x}" y="${y}" class="optical-mark" text-anchor="middle">${value}</text>`;
const arrow = (d, warm = false) => path(d, warm ? gold : blue, 1.8, 1,
  `marker-end="url(#obs-${warm ? 'ion' : 'flow'})"`);
const sun = (x, y, scale) => `<g transform="translate(${x} ${y}) scale(${scale})"><g class="scene-animated sun-rotate"><use href="#obs-sun"/></g></g>`;
const globe = (x, y, scale) => `<use href="#obs-earth" transform="translate(${x} ${y}) scale(${scale})"/>`;
const pulse = (x, y, r, color) => `<g class="scene-animated pulse">${halo(x, y, r, color)}</g>`;

function frame(id, title, description, content) {
  return `<svg class="hero-animation-scene" viewBox="0 0 760 434" role="img" aria-labelledby="${id}-title ${id}-description">
    <title id="${id}-title">${title}</title><desc id="${id}-description">${description}</desc>
    <use href="#obs-sky"/>${content}
  </svg>`;
}

function corona() {
  // A bright arcade at the limb, overlaid on a larger family of closed loops.
  const arch = i => `M${128 + i * 7} 318C${62 + i * 13} ${85 - i * 7} ${588 - i * 15} ${-153 + i * 25} ${484 - i * 6} 284`;
  const plume = i => `M${490 + 9 * i} 325Q${499 + i * 12} ${104 + i * 6} ${586 + 24 * i} -11`;
  return frame('solar-corona', 'Solar corona', 'Coronal loops and plasma rising above the surface of the Sun.',
    halo(315, 279, 344, 'warm', .42) +
    series(14, i => path(plume(i), arc, i % 2 ? 3 : 1, .4 - i * .023)) +
    pulses(plume(1), '#ffe69d') + pulses(plume(5), '#ffb86b', 1.8) +
    series(17, i => path(arch(i), arc, i % 4 ? .9 : 3.3, .38 + (i % 5) * .1)) +
    pulses(arch(6), '#fffbd6', 3) + pulses(arch(11), '#ffcf82', 2.2) +
    path('M393 275C432 59 656 82 580 331', arc, 9, .17) +
    series(9, i => path(`M${387 + 7*i} 288C423 ${63 + i*13} ${662-i*6} ${73+i*16} ${577-i*5} 322`, arc, 1.6, .82)) +
    sun(351, 733, 4.9) + pulse(438, 252, 84) + pulse(175, 278, 68) +
    series(9, i => path(`M${49+i*5} 341C64 ${200+i*9} ${270-i*10} ${157+i*7} ${260-i*6} 277`, arc, 1.9, .94)) +
    pulses('M77 327C72 216 235 173 222 271', '#fff5bf', 3) +
    caption(135, 61, 'CORONAL LOOPS'));
}

function flare() {
  const loop = i => `M${213+i*9} ${345-i*2} Q${245+i*11} ${220+i*6} 376 ${133+i*13} Q${546-i*4} ${187+i*7} ${598-i*8} ${351-i*3}`;
  return frame('solar-flare', 'Solar flare', 'A compact flare releases magnetic energy above the solar surface.',
    halo(381, 186, 222, 'warm', .55) +
    series(8, i => path(`M${39 + i*13} -20Q360 29 377 ${117+i*6} Q422 39 ${657+i*19} -4`, field, 1.3, .78)) +
    path('M378 82V161', '#fff5bc', 3) + sun(380, 906, 6.25) +
    path('M91 390Q138 334 305 312T344 332M451 303C515 336 607 306 680 381', '#ff6a1a', 18, .82) +
    path('M91 390Q138 334 305 312T344 332M451 303C515 336 607 306 680 381', '#fff8b1', 4.3) +
    series(12, i => path(loop(i), arc, 1.8, .8)) + pulses(loop(1), '#fffbd1') + pulses(loop(5), '#ffcf80', 2) +
    series(14, i => path(`M378 124L${195 + 21*i} ${310+i%3*9}`, gold, 1, .33)) +
    pulses('M378 126Q222 198 209 337M378 126Q545 187 588 334', '#fff') +
    pulse(378, 125, 87) + halo(378, 125, 38) +
    path('M255 125H497M378 86V175', '#fffad4', 1.3) +
    pulse(520, 321, 77) + pulse(253, 320, 69) + caption(588, 145, 'ENERGY RELEASE'));
}

function cme() {
  const shell = i => `M187 101C${400+i*12} -66 ${642+i*8} 79 ${620+i*9} 209S423 ${460+i*4} 173 317`;
  const twist = i => `M144 ${189-i*4}C${302+i*15} ${46+i*9} 563 ${141-i*6} ${532+i*4} 230S${414-i*12} ${384-i*4} 138 ${245+i*4}`;
  return frame('cme', 'Coronal mass ejection', 'A coronal mass ejection leaves the Sun and expands into space.',
    halo(408, 218, 275, 'warm', .33) +
    `<g class="scene-animated scene-cme-cloud">` +
    series(9, i => path(shell(i), field, i === 2 ? 4 : 1, i === 2 ? 1 : .28)) +
    path(shell(10), blue, 1.1, .84, 'stroke-dasharray="6 9"') +
    series(12, i => path(twist(i), arc, i % 3 ? 1 : 2.3, .78)) +
    series(20, i => `<ellipse cx="${375 + 109*Math.cos(i*.17-1.6)}" cy="${218+83*Math.sin(i*.17-1.6)}" rx="53" ry="23" transform="rotate(${i*9-74} ${375+109*Math.cos(i*.17-1.6)} ${218+83*Math.sin(i*.17-1.6)})" fill="none" stroke="#ffe5a1" opacity=".5"/>`) +
    pulses(twist(3), '#ffdd93', 3) + pulses(shell(2), '#96f6ff', 2.2) +
    `</g>` +
    pulse(397, 205, 102) + sun(42, 217, 1.47) +
    arrow('M591 219H725', true) + caption(624, 196, 'OUTFLOW') + caption(358, 405, 'FLUX ROPE'));
}

function reconnect() {
  const flux = i => `M-5 ${33+i*12}C218 ${38+i*12} 312 ${108+i*11} 380 ${108+i*11}S530 ${38+i*12} 765 ${33+i*12}`;
  const half = series(9, i => path(flux(i), field, i % 3 ? 1 : 2.2, .62)) + pulses(flux(2)) + pulses(flux(6), '#9bf8ff', 1.6);
  const jet = `<path d="M381 217Q317 149 106 104L43 217L139 329Q322 282 381 217" fill="url(#obs-stream)" opacity=".22"/>` +
    series(7, i => path(`M0 ${149+i*7}C${165-i*21} ${149+i*7} ${304-i*38} 190 ${337-i*36} 217C${304-i*38} 244 ${165-i*21} ${285-i*7} 0 ${285-i*7}`, arc, 1.3, .8)) +
    arrow('M355 217H111', true) + pulses('M365 207L66 161M365 227L66 274', '#ffc379');
  return frame('magnetic-reconnection', 'Magnetic reconnection', 'Opposing magnetic field lines reconnect and release stored energy.',
    half + `<g transform="rotate(180 380 217)">${half}</g>` + jet + `<g transform="translate(760 0) scale(-1 1)">${jet}</g>` +
    arrow('M174 105L227 119') + arrow('M586 329L533 315') +
    arrow('M380 69V169') + arrow('M380 365V265') +
    path('M319 179L445 256M445 179L319 256M330 217H430', '#fff7d4', 1.8) +
    halo(380,217,85) + pulse(380,217,40,'cool') +
    caption(380, 50, 'INFLOW') + caption(168, 246, 'OUTFLOW') + caption(592, 246, 'OUTFLOW'));
}

function belts() {
  const dipole = i => `M379 177C${165 - 32*i} ${65-i*26} ${165-32*i} ${369+i*26} 379 257`;
  const side = series(7, i => path(dipole(i), field, 1.5, .65)) +
    series(2, n => series(10, i => path(dipole(n * 3 + .25 + i * .17), n ? gold : blue, 6, .09 + Math.sin(i * .31) * .13))) +
    series(11, i => `<circle r="${i % 3 + 1}" fill="#fff8c6" cx="${174 + (i-5)**2 * 2.8}" cy="${136+i*16}"/>`);
  return frame('radiation-belt', 'Earth radiation belt', 'Charged particles follow the Van Allen belts around Earth.',
    `<g transform="rotate(-13 380 217)">` + path('M380 22V412',blue,1,.42,'stroke-dasharray="3 7"') +
    side + `<g transform="translate(760 0) scale(-1 1)">${side}</g>` +
    path('M52 217H709', blue, 1, .3, 'stroke-dasharray="4 7"') + globe(380,217,2.36) +
    path('M278 133C129 80 90 336 278 301', '#fff3c2', 1.8) + pulses('M278 133C129 80 90 336 278 301', '#ffffff', 3) +
    pulses('M482 133C631 80 670 336 482 301', '#8df6ff', 2.4) +
    arrow('M111 194L113 245',true) + arrow('M141 235L140 190',true) +
    `</g>` + caption(182,52,'VAN ALLEN BELTS'));
}

function polarimetry() {
  const channel = (i, label, axes) => `<g transform="translate(${152 + i*228} 218)">
    ${halo(0,0,116,'cool',.28)}
    <circle r="95" fill="#0e233a" fill-opacity=".45" stroke="#58869c"/>
    <circle r="84" fill="none" stroke="#9de9ff" stroke-width="5" stroke-dasharray="1 10" opacity=".58" class="scene-animated corona-ring"/>
    ${axes}
    ${caption(0,-120,label)}
  </g>`;
  const linear = arrow('M-63 0H63') + arrow('M63 0H-63') +
    arrow('M0 -63V63',true) + arrow('M0 63V-63',true) + pulse(0,0,21,'cool');
  return frame('polarization', 'Polarization and Stokes', 'Q and U describe linear polarization. V describes circular polarization.',
    channel(0,'Q',linear) + channel(1,'U',`<g transform="rotate(45)">${linear}</g>`) +
    channel(2,'V',arrow('M-34 -51A61 61 0 1 1 -56 -22') +
      arrow('M-23 -29A37 37 0 1 0 14 -34',true) + pulse(0,0,27)) +
    path('M57 333H475M512 333H703', blue, 1, .52) +
    caption(266,365,'LINEAR') + caption(607,365,'CIRCULAR'));
}

function waves() {
  const profile = (f) => Array.from({ length: 181 }, (_, i) => {
    const x = (i - 90) / 90;
    return (i ? 'L' : 'M') + (65 + i*3.5) + ' ' + (218 + 100 * Math.exp(-5*x*x)*f(x)).toFixed(1);
  }).join('');
  const carrier = profile(x => Math.sin(x * 35));
  return frame('plasma-waves', 'Plasma waves', 'A propagating wave packet in a magnetized space plasma.',
    halo(382,213,227,'cool',.2) +
    series(9, i => path(`M42 ${101+29*i}H710`, field, 1, .32)) +
    series(7, i => `<ellipse cx="${94+i*95}" cy="218" rx="26" ry="121" fill="none" stroke="#78ccec" stroke-opacity=".24"/>`) +
    path(profile(() => 1), gold, 1.6, .65, 'stroke-dasharray="6 6"') +
    path(profile(() => -1), gold, 1.6, .65, 'stroke-dasharray="6 6"') +
    path(carrier, blue, 9, .08) + path(carrier, blue, 1.6, .45) + pulse(394,137,32,'cool') +
    arrow('M117 68H635') + caption(81,72,'B₀') +
    arrow('M302 373H465',true) + pulses('M302 373H460', '#ffe0af') + caption(384,403,'PROPAGATION'));
}

function step(index, x, y, label, diagram) {
  return `<g transform="translate(${x} ${y})">
    <circle r="67" fill="#08172b" stroke="#35647e"/>
    <g class="scene-animated signal" style="--delay:${index*1.6-8}s">
      ${halo(0,0,80,index%2 ? 'cool' : 'warm', .45)}
      <circle r="67" fill="none" stroke="${index%2 ? blue : gold}" stroke-width="2.5" stroke-dasharray="70 25"/>
    </g>
    ${diagram}${caption(0,99,label)}
  </g>`;
}

function observations() {
  const sensor = series(7, n => path(`M${n*10-30} -30V30M-30 ${n*10-30}H30`, blue,.9,.76));
  return frame('observation-pipeline', 'Solar observation pipeline', 'A solar telescope produces raw data that is processed into a scientific image.',
    sun(-8,191,.64) + path('M45 167L136 192L45 218M45 192H124', arc,1.8) +
    step(0,149,192,'TELESCOPE',path('M-31 -34H28L42 -16V16L28 34H-31Z',blue,1.5) +
      path('M-45 -25L27 0L-45 25M27 0H42',arc,1.6) +
      '<ellipse rx="9" ry="34" cx="-31" stroke="#aefaff" fill="#56edff44"/>') +
    step(1,315,192,'RAW DATA',sensor + '<path d="M-30 -20H-10V0H-20V10H-30ZM10 0H30V20H10Z" fill="#83f6ff88"/>') +
    step(2,481,192,'PROCESSING',series(3,n=>path(`M-35 ${n*21-21}H35`,blue,2)+
      `<circle cx="${[10,-16,25][n]}" cy="${n*21-21}" r="6" fill="#151c2c" stroke="#ffca7d" stroke-width="2"/>`)) +
    step(3,647,192,'IMAGE',sun(0,0,.38) + path('M-42 -22V-42H-22M22 42H42V22',blue,2)) +
    series(3,n=>arrow(`M${220+166*n} 192h24`)) +
    pulses('M61 352H696',gold) + arrow('M65 352H710',true));
}

function workflow() {
  const stages = [
    ['OBSERVE', path('M-42 0Q0 -54 42 0Q0 54 -42 0Z',blue,2) + globe(0,0,.72)],
    ['DATA', series(3,n=>path(`M-37 ${n*16-15}l37 -19 37 19 -37 19Z`,n===1?gold:blue,2))],
    ['CODE', path('M-17 -20L-37 0L-17 20M17 -20L37 0L17 20M9 -31L-9 31',blue,3)],
    ['ANALYZE', path('M-33 -4L-10 19L31 -23',gold,4) + '<circle r="41" stroke="#90eeff" fill="none"/>'],
    ['KNOWLEDGE', path('M-39 -26L-9 -22L0 -17L9 -22L39 -26V25L12 27L0 31L-12 27L-39 25ZM0 -17V31',blue,2)],
  ];
  const points = [[113,130],[380,130],[647,130],[513,298],[246,298]];
  return frame('research-workflow', 'Research workflow', 'Observation becomes data, code, analysis, and shared scientific knowledge.',
    path('M113 130H647L513 298H246Z',field,1) +
    pulses('M113 130H647L513 298H246Z', '#8ef4ff', 2.2) +
    arrow('M189 130H301') + arrow('M456 130H571') + arrow('M595 196L562 236') +
    arrow('M435 298H324') + arrow('M199 239L163 193',true) +
    stages.map(([name, icon], i) => step(i, ...points[i], name, icon)).join(''));
}

const scenes = new Map([
  ['solar-corona', corona], ['solar-flare', flare], ['cme', cme],
  ['magnetic-reconnection', reconnect], ['radiation-belt', belts], ['polarization', polarimetry],
  ['plasma-waves', waves], ['observation-pipeline', observations], ['research-workflow', workflow],
]);

export function renderHeroAnimation(id, target, { reducedMotion = false } = {}) {
  const render = scenes.get(id);
  if (!render || !target) return false;
  target.innerHTML = render();
  target.classList.toggle('reduced-motion', reducedMotion);
  return true;
}
