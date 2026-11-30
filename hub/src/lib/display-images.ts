import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const raster = /\.(?:png|jpe?g|webp)$/i;
const maxSourceBytes = 12 * 1024 * 1024;
const maxInputPixels = 16 * 1024 * 1024;
const displayWidths = { cover: [480, 960], avatar: [260] } as const;
export type DisplayImageKind = keyof typeof displayWidths;
export type DisplayImage = { digest: string; width: number; height: number; bytes: Uint8Array<ArrayBuffer> };
const generated = new Map<string, Promise<DisplayImage[]>>();

async function localRaster(source: string) {
  if (!source.startsWith('/') || source.startsWith('//') || /[?#\\]/.test(source)) return;
  try {
    const segments = source.slice(1).split('/').map(decodeURIComponent);
    if (!segments.every(segment => segment && !segment.startsWith('.') && !/[\\/:\u0000-\u001f]/.test(segment))
      || !raster.test(segments.at(-1) || '')) return;
    let file = path.resolve('public');
    if (!(await lstat(file)).isDirectory()) return;
    // Only the declared source is read, and every directory and image must
    // be a real filesystem object within public/ rather than a symlink.
    for (const [index, segment] of segments.entries()) {
      file = path.join(file, segment);
      const info = await lstat(file);
      if (index < segments.length - 1 ? !info.isDirectory() : !info.isFile() || info.size > maxSourceBytes) return;
    }
    return await readFile(file);
  } catch {
    // The existing link validator still reports missing original files.
    return undefined;
  }
}

async function generate(source: string, kind: DisplayImageKind): Promise<DisplayImage[]> {
  const original = await localRaster(source);
  if (!original) return [];
  try {
    const options = { limitInputPixels: maxInputPixels, failOn: 'warning' } as const;
    const input = sharp(original, options);
    const { pages, autoOrient, width, format } = await input.metadata();
    if (!format || !['png', 'jpeg', 'webp'].includes(format) || (pages ?? 1) !== 1 || !width) return [];
    const intrinsicWidth = autoOrient?.width || width;
    const result: DisplayImage[] = [];
    for (const target of new Set(displayWidths[kind].map(value => Math.min(value, intrinsicWidth)))) {
      const { data, info } = await input.clone().autoOrient().resize({ width: target, withoutEnlargement: true })
        .webp({ quality: kind === 'avatar' ? 82 : 84 }).toBuffer({ resolveWithObject: true });
      if (data.length >= original.length) continue;
      const digest = createHash('sha256').update(data).digest('hex');
      result.push({ digest, bytes: Uint8Array.from(data), width: info.width, height: info.height });
    }
    return result;
  } catch {
    // Keep the original when an image cannot be optimized within the budget.
    return [];
  }
}

export function displayImages(source: string, kind: DisplayImageKind) {
  if (!source || import.meta.env.DEV) return Promise.resolve<DisplayImage[]>([]);
  const key = `${kind}:${source}`;
  let pending = generated.get(key);
  if (!pending) {
    pending = generate(source, kind);
    generated.set(key, pending);
  }
  return pending;
}

export function displayImagePath(digest: string) {
  return `/display-images/${digest}.webp`;
}
