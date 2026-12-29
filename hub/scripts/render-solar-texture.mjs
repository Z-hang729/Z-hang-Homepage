/**
 * Regenerate the decorative photosphere in the Observatory diagrams with
 * node scripts/render-solar-texture.mjs. All coordinates are in drawing space.
 * No observation or simulation inputs, no work in the visitor's browser.
 */
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

let seed = 913;
const values = Float32Array.from({ length: 65536 }, () => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 2 ** 32;
});
const at = (x, y) => values[((y & 255) << 8) | (x & 255)];
const clamp = x => Math.min(1, Math.max(0, x));
const smooth = x => x * x * (3 - 2 * x);
const lerp = (a, b, x) => a + (b - a) * x;
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  const u = smooth(x - i), v = smooth(y - j);
  return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
}
function turbulence(x, y) {
  let n = 0, w = .5;
  for (let k = 0; k < 6; k++) {
    n += noise(x, y) * w;
    [x, y] = [1.8 * x + .97 * y, -.97 * x + 1.8 * y];
    w *= .52;
  }
  return n;
}

const heat = [[36, 5, 15], [100, 12, 6], [178, 30, 5], [229, 60, 6],
  [255, 101, 16], [255, 151, 39], [255, 196, 75], [255, 230, 136], [255, 254, 223]];
const size = 640, pixels = Buffer.alloc(size * size * 3);
for (let row = 0; row < size; row++) {
  for (let col = 0; col < size; col++) {
    const x = (col + .5) * 2 / size - 1, y = (row + .5) * 2 / size - 1;
    const r = Math.hypot(x, y);
    if (r > 1.015) continue;
    const mu = Math.sqrt(clamp(1 - r * r));
    const lon = Math.atan2(x, mu + .005), lat = Math.asin(y);
    const u = lon * 6 + 1.2 * turbulence(lon * 5, lat * 4);
    const v = lat * 8 + .67 * turbulence(lon * 4, lat * 5 + 32);
    const eddies = turbulence(u * 2, v * 2);
    const strands = turbulence(u * 5, v * 11 + 5 * eddies);
    const cells = noise(u * 24, v * 18);
    const faculae = Math.max(0, eddies - .52) ** 1.2 * 1.5;
    const granulation = (cells - .5) * .32 + (at(col, row) - .5) * .2;
    const ribbons = Math.cos(36 * v + 6 * u + 16 * eddies) * .1;
    const active = 1 - clamp(Math.abs(lat + .25 + .2 * Math.sin(lon * 4)) * 3.5);
    const light = .14 + .38 * mu + .19 * x - .11 * y + faculae + granulation
      + (strands - .52) * 1.07 + active * (ribbons + .15 * noise(u, v)) + .28 * r ** 55;
    const t = clamp(light) * (heat.length - 1), i = Math.min(Math.floor(t), heat.length - 2);
    for (let c = 0; c < 3; c++) pixels[(row * size + col) * 3 + c] = Math.round(lerp(heat[i][c], heat[i + 1][c], t - i));
  }
}

const output = fileURLToPath(new URL('../src/assets/photosphere.webp', import.meta.url));
await sharp(pixels, { raw: { width: size, height: size, channels: 3 } })
  .resize(448).webp({ quality: 56, effort: 6 }).toFile(output);
