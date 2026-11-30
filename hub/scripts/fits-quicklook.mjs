import { createHash } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { parseFITSHeader } from '../src/file-preview/parsers.mjs';
import { FITS_QUICKLOOK_MAX_SIDE } from '../src/lib/fits-quicklook.mjs';

// FITS Standard, primary HDU and physical pixel values:
// https://science.data.nasa.gov/fits/documentation/standard
const BLOCK_BYTES = 2880;
const CARD_BYTES = 80;
const MAX_HEADER_BLOCKS = 364;
const INPUT_CHUNK_BYTES = 1024 * 1024;
const BITPIX = new Map([
  [8, { bytes: 1, read: (buffer, offset) => buffer.readUInt8(offset) }],
  [16, { bytes: 2, read: (buffer, offset) => buffer.readInt16BE(offset) }],
  [32, { bytes: 4, read: (buffer, offset) => buffer.readInt32BE(offset) }],
  [64, { bytes: 8, read: (buffer, offset) => buffer.readBigInt64BE(offset) }],
  [-32, { bytes: 4, read: (buffer, offset) => buffer.readFloatBE(offset) }],
  [-64, { bytes: 8, read: (buffer, offset) => buffer.readDoubleBE(offset) }],
]);

async function readExactly(file, buffer, offset, length, position) {
  let read = 0;
  while (read < length) {
    const { bytesRead } = await file.read(buffer, offset + read, length - read, position + read);
    if (bytesRead === 0) throw new Error('The FITS file ended before the expected data.');
    read += bytesRead;
  }
}

async function readPrimaryHeader(file) {
  const header = Buffer.allocUnsafe(BLOCK_BYTES * MAX_HEADER_BLOCKS);
  for (let offset = 0; offset < header.length; offset += BLOCK_BYTES) {
    await readExactly(file, header, offset, BLOCK_BYTES, offset);
    if (offset === 0 && header.toString('ascii', 0, 9) !== 'SIMPLE  =') {
      throw new Error('A standard uncompressed FITS primary HDU must start with SIMPLE.');
    }
    for (let card = offset; card < offset + BLOCK_BYTES; card += CARD_BYTES) {
      if (header.toString('ascii', card, card + 8) !== 'END     ') continue;
      const bytes = header.subarray(0, offset + BLOCK_BYTES);
      if (bytes.subarray(card + 3).some(byte => byte !== 32)) {
        throw new Error('The FITS END card and header block must be padded with spaces.');
      }
      return { bytes, header: parseFITSHeader(bytes) };
    }
  }
  throw new Error('The FITS header is missing END or exceeds the 1 MiB preview header budget.');
}

function fitsNumber(value, fallback, field) {
  if (value === undefined) return fallback;
  const raw = String(value);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[ED][+-]?\d+)?$/i.test(raw)) {
    throw new Error(`Invalid FITS ${field} value.`);
  }
  const number = Number(raw.replace(/[dD]/, 'E'));
  if (!Number.isFinite(number)) throw new Error(`Invalid FITS ${field} value.`);
  return number;
}

function layoutFor(header, fileBytes) {
  const { values, cards, dataOffset } = header;
  const bitpix = fitsNumber(values.BITPIX, NaN, 'BITPIX');
  const width = fitsNumber(values.NAXIS1, NaN, 'NAXIS1');
  const height = fitsNumber(values.NAXIS2, NaN, 'NAXIS2');
  const format = BITPIX.get(bitpix);
  const mandatory = ['SIMPLE', 'BITPIX', 'NAXIS', 'NAXIS1', 'NAXIS2'];
  if (values.SIMPLE !== 'T' || fitsNumber(values.NAXIS, NaN, 'NAXIS') !== 2 || !format ||
    !mandatory.every((key, index) => cards[index]?.slice(0, 8).trim() === key) ||
    values.XTENSION !== undefined || values.ZIMAGE === 'T' || values.GROUPS === 'T' ||
    fitsNumber(values.PCOUNT, 0, 'PCOUNT') !== 0 || fitsNumber(values.GCOUNT, 1, 'GCOUNT') !== 1) {
    throw new Error('Quicklooks require an uncompressed 2D FITS primary image (no tables, cubes, or random groups).');
  }
  const imageBytes = width * height * format.bytes;
  const dataEnd = dataOffset + imageBytes;
  const paddedEnd = dataEnd + (BLOCK_BYTES - imageBytes % BLOCK_BYTES) % BLOCK_BYTES;
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1 ||
    !Number.isSafeInteger(dataEnd) || !Number.isSafeInteger(paddedEnd)) {
    throw new Error('Invalid FITS image dimensions.');
  }
  if (paddedEnd > fileBytes) throw new Error('FITS image data or required block padding is incomplete.');

  let blank = null;
  if (bitpix > 0 && values.BLANK !== undefined) {
    if (!/^[+-]?\d+$/.test(values.BLANK)) throw new Error('Invalid FITS BLANK integer value.');
    const limit = 1n << BigInt(bitpix === 8 ? 8 : bitpix - 1);
    const exact = BigInt(values.BLANK);
    if (exact < (bitpix === 8 ? 0n : -limit) || exact >= limit) {
      throw new Error('FITS BLANK is out of range for BITPIX.');
    }
    blank = bitpix === 64 ? exact : Number(exact);
  }
  return {
    width, height, bitpix, format, dataOffset, dataEnd, blank,
    bscale: fitsNumber(values.BSCALE, 1, 'BSCALE'),
    bzero: fitsNumber(values.BZERO, 0, 'BZERO'),
  };
}

function weightedValue(left, right, weight) {
  const delta = right - left;
  return Number.isFinite(delta) ? left + delta * weight : left * (1 - weight) + right * weight;
}

async function binImage(file, layout, binSize, imageWidth, imageHeight, buffer, hash) {
  const pixels = new Float64Array(imageWidth * imageHeight).fill(NaN);
  const means = new Float64Array(imageWidth);
  const counts = new Float64Array(imageWidth);
  const { width, height, format, blank, bscale, bzero, dataOffset, dataEnd } = layout;
  let x = 0, y = 0, sourceFinitePixels = 0, sourceMinimum = Infinity, sourceMaximum = -Infinity;

  for (let position = dataOffset; position < dataEnd; position += buffer.length) {
    const size = Math.min(buffer.length, dataEnd - position);
    await readExactly(file, buffer, 0, size, position);
    hash.update(buffer.subarray(0, size));
    for (let offset = 0; offset < size; offset += format.bytes) {
      const raw = format.read(buffer, offset);
      const value = raw === blank ? NaN : Number(raw) * bscale + bzero;
      if (Number.isFinite(value)) {
        sourceFinitePixels++;
        sourceMinimum = Math.min(sourceMinimum, value);
        sourceMaximum = Math.max(sourceMaximum, value);
        const column = Math.floor(x / binSize);
        const count = ++counts[column];
        means[column] = count === 1 ? value : weightedValue(means[column], value, 1 / count);
      }
      if (++x !== width) continue;
      x = 0;
      y++;
      if (y % binSize !== 0 && y !== height) continue;

      const previewRow = imageHeight - 1 - Math.floor((y - 1) / binSize);
      for (let column = 0; column < imageWidth; column++) {
        if (counts[column]) pixels[previewRow * imageWidth + column] = means[column];
      }
      counts.fill(0);
    }
  }
  return {
    pixels,
    statistics: {
      sourceFinitePixels, sourceMissingPixels: width * height - sourceFinitePixels,
      sourceMinimum: sourceFinitePixels ? sourceMinimum : null,
      sourceMaximum: sourceFinitePixels ? sourceMaximum : null,
    },
  };
}

function displayRange(pixels, lowerPercentile, upperPercentile) {
  const finite = pixels.filter(Number.isFinite);
  finite.sort();
  const count = finite.length;
  if (count === 0) return {count, range: {minimum: null, maximum: null, mode: 'all-missing'}};
  const percentile = percent => {
    const index = percent / 100 * (count - 1);
    const left = Math.floor(index);
    return weightedValue(finite[left], finite[Math.ceil(index)], index - left);
  };
  const minimum = percentile(lowerPercentile), maximum = percentile(upperPercentile);
  if (maximum > minimum) return {count, range: {minimum, maximum, mode: 'percentile'}};
  const last = finite[count - 1];
  if (last > finite[0]) return {count, range: {minimum: finite[0], maximum: last, mode: 'extrema-fallback'}};
  return {count, range: {minimum, maximum, mode: 'constant'}};
}

function pngChunk(type, payload) {
  const result = Buffer.allocUnsafe(payload.length + 12);
  result.writeUInt32BE(payload.length, 0);
  result.write(type, 4, 4, 'ascii');
  payload.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
  return result;
}

function grayscalePNG(pixels, width, height, {minimum, maximum}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per sample
  header[9] = 4; // grayscale plus alpha
  const stride = width * 2 + 1;
  const rows = Buffer.alloc(height * stride);
  const span = maximum - minimum;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = pixels[y * width + x];
      if (!Number.isFinite(value)) continue;
      const offset = y * stride + x * 2 + 1;
      let gray;
      if (minimum === maximum) gray = 128;
      else if (value <= minimum) gray = 0;
      else if (value >= maximum) gray = 255;
      else {
        const fraction = Number.isFinite(span)
          ? (value - minimum) / span
          : (value / 2 - minimum / 2) / (maximum / 2 - minimum / 2);
        gray = Math.round(fraction * 255);
      }
      rows[offset] = gray;
      rows[offset + 1] = 255;
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(rows, {level: 9})),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function writeOutputs(outputs) {
  const created = [];
  try {
    // Reserve both explicitly selected paths before writing either output.
    for (const [pathname, bytes] of outputs) {
      const handle = await open(pathname, 'wx');
      created.push({pathname, handle, bytes});
    }
    for (const {handle, bytes} of created) await handle.writeFile(bytes);
    for (const {handle} of created) await handle.close();
  } catch (error) {
    for (const {pathname, handle} of created.reverse()) {
      await handle.close().catch(() => {});
      await unlink(pathname).catch(() => {});
    }
    if (error.code === 'EEXIST') throw new Error(`Output already exists: ${error.path}`, {cause: error});
    throw error;
  }
}

export async function createFitsQuicklook({
  input, output, metadata, maxSide = 768, lowerPercentile = 1, upperPercentile = 99,
}) {
  if (!input || !output || !/\.png$/i.test(output) || (metadata !== undefined && !/\.json$/i.test(metadata))) {
    throw new Error('Supply an input and an explicit .png output. An optional sidecar must use .json.');
  }
  if (!Number.isInteger(maxSide) || maxSide < 1 || maxSide > FITS_QUICKLOOK_MAX_SIDE) {
    throw new Error(`--max-side must be an integer from 1 to ${FITS_QUICKLOOK_MAX_SIDE}.`);
  }
  if (!Number.isFinite(lowerPercentile) || !Number.isFinite(upperPercentile) ||
    lowerPercentile < 0 || upperPercentile > 100 || lowerPercentile >= upperPercentile) {
    throw new Error('Stretch percentiles must be in ascending order from 0 to 100.');
  }
  const file = await open(input, 'r');
  let png, report;
  try {
    const original = await file.stat();
    if (!original.isFile() || !Number.isSafeInteger(original.size)) throw new Error('Select a regular FITS file.');
    const { bytes, header } = await readPrimaryHeader(file);
    const layout = layoutFor(header, original.size);
    const binSize = Math.ceil(Math.max(layout.width, layout.height) / maxSide);
    const width = Math.ceil(layout.width / binSize);
    const height = Math.ceil(layout.height / binSize);
    const hash = createHash('sha256').update(bytes);
    const buffer = Buffer.allocUnsafe(INPUT_CHUNK_BYTES);
    const { pixels, statistics } = await binImage(file, layout, binSize, width, height, buffer, hash);
    // Include padding and any extension bytes in the checksum of the original.
    for (let position = layout.dataEnd; position < original.size; position += buffer.length) {
      const size = Math.min(buffer.length, original.size - position);
      await readExactly(file, buffer, 0, size, position);
      hash.update(buffer.subarray(0, size));
    }
    const final = await file.stat();
    if (original.size !== final.size || original.mtimeMs !== final.mtimeMs || original.ctimeMs !== final.ctimeMs) {
      throw new Error('The FITS file changed while being read. Retry with a stable original.');
    }
    const { count, range } = displayRange(pixels, lowerPercentile, upperPercentile);
    png = grayscalePNG(pixels, width, height, range);
    report = {
      schemaVersion: 1,
      source: {
        name: path.basename(input), bytes: original.size, sha256: hash.digest('hex'),
        width: layout.width, height: layout.height, bitpix: layout.bitpix,
        unit: header.values.BUNIT ?? null, observationDate: header.values['DATE-OBS'] ?? null,
        instrument: header.instrument ?? null, telescope: header.telescope ?? null,
        exposure: header.exposure ?? null, bscale: layout.bscale, bzero: layout.bzero,
        blank: layout.blank === null ? null : String(layout.blank),
      },
      preview: {
        width, height, bytes: png.length, sha256: createHash('sha256').update(png).digest('hex'), binSize,
        method: 'finite-pixel-mean', orientation: 'fits-axis-2-up',
        stretch: {type: 'linear-percentile', lowerPercentile, upperPercentile}, range,
      },
      statistics: {...statistics, previewFinitePixels: count, previewMissingPixels: pixels.length - count},
      warnings: layout.bitpix === 64 ? ['64-bit stored integer values are approximated as JavaScript numbers after matching BLANK.'] : [],
    };
  } finally {
    await file.close();
  }
  const outputs = [[path.resolve(output), png]];
  if (metadata !== undefined) outputs.push([path.resolve(metadata), Buffer.from(JSON.stringify(report, null, 2) + '\n')]);
  await writeOutputs(outputs);
  return report;
}

const usage = `Usage: npm run fits:quicklook -- INPUT.fts --output OUTPUT.png [--metadata OUTPUT.json]
  --max-side N           Largest preview side, 1–${FITS_QUICKLOOK_MAX_SIDE} (default 768).
  --lower-percentile N   Black point percentile (default 1).
  --upper-percentile N   White point percentile (default 99).
Creates a local PNG with axis 2 pointing up. Source files are read only. Outputs must not already exist.`;

export async function runFitsQuicklook(args = process.argv.slice(2)) {
  if (args.includes('--help') || args.includes('-h')) { console.log(usage); return; }
  if (!args[0] || args[0].startsWith('--')) throw new Error(usage);
  const options = {input: args[0]};
  const flags = {
    '--output': 'output', '--metadata': 'metadata', '--max-side': 'maxSide',
    '--lower-percentile': 'lowerPercentile', '--upper-percentile': 'upperPercentile',
  };
  for (let index = 1; index < args.length; index += 2) {
    const key = flags[args[index]], value = args[index + 1];
    if (!key || Object.hasOwn(options, key) || !value || value.startsWith('--')) {
      throw new Error(`Invalid argument ${args[index]}. See --help.`);
    }
    options[key] = key === 'output' || key === 'metadata' ? value : Number(value);
  }
  const result = await createFitsQuicklook(options);
  console.log(`Wrote ${result.preview.width} × ${result.preview.height} PNG: ${options.output}`);
  if (options.metadata) console.log(`Wrote provenance: ${options.metadata}`);
  for (const warning of result.warnings) console.warn(warning);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runFitsQuicklook().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
