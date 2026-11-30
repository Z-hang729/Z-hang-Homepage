import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { crc32, inflateSync } from 'node:zlib';
import { createFitsQuicklook } from '../scripts/fits-quicklook.mjs';

const aligned = length => Math.ceil(length / 2880) * 2880;
const card = (keyword, value) => (keyword.padEnd(8) + '= ' + String(value)).padEnd(80);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function fits({bitpix, width, height, values = [], extra = [], headerCards = 0, extensions = false}) {
  const writers = {
    8: 'writeUInt8', 16: 'writeInt16BE', 32: 'writeInt32BE', 64: 'writeBigInt64BE',
    '-32': 'writeFloatBE', '-64': 'writeDoubleBE',
  };
  const header = [
    card('SIMPLE', 'T / required'),
    card('BITPIX', bitpix),
    card('NAXIS', 2),
    card('NAXIS1', width),
    card('NAXIS2', height),
    ...extra.map(fields => card(...fields)),
    ...Array.from({length: headerCards}, () => 'COMMENT '.padEnd(80)),
    'END'.padEnd(80),
  ].join('');
  const stride = Math.abs(bitpix) / 8;
  const data = Buffer.alloc(aligned(width * height * stride));
  const writer = writers[bitpix];
  values.forEach((value, index) => data[writer](value, index * stride));
  const extension = extensions
    ? Buffer.from([
      card('XTENSION', "'IMAGE   '"), card('BITPIX', 8), card('NAXIS', 0),
      card('PCOUNT', 0), card('GCOUNT', 1), 'END'.padEnd(80),
    ].join('').padEnd(2880), 'ascii')
    : Buffer.alloc(0);
  return Buffer.concat([Buffer.from(header.padEnd(aligned(header.length)), 'ascii'), data, extension]);
}

async function fixture(t, bytes, inputName = 'observation.fts') {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'academic-fits-quicklook-'));
  t.after(() => rm(temp, {recursive: true, force: true}));
  const input = path.join(temp, inputName);
  await writeFile(input, bytes);
  return {temp, input, output: path.join(temp, 'preview.png'), metadata: path.join(temp, 'preview.json')};
}

function decodePNG(png) {
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const data = [];
  let width, height;
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset), afterData = offset + 8 + length;
    const type = png.toString('ascii', offset + 4, offset + 8);
    const bytes = png.subarray(offset + 8, afterData);
    assert.equal(png.readUInt32BE(afterData), crc32(png.subarray(offset + 4, afterData)));
    if (type === 'IHDR') {
      width = bytes.readUInt32BE(0);
      height = bytes.readUInt32BE(4);
      assert.deepEqual([...bytes.subarray(8)], [8, 4, 0, 0, 0]);
    } else if (type === 'IDAT') data.push(bytes);
    offset = afterData + 4;
  }
  const decoded = inflateSync(Buffer.concat(data));
  const stride = width * 2 + 1;
  assert.equal(decoded.length, stride * height);
  const rows = Array.from({length: height}, (_, y) => {
    assert.equal(decoded[y * stride], 0);
    return [...decoded.subarray(y * stride + 1, (y + 1) * stride)];
  });
  return {width, height, rows};
}

test('local PNG matches FITS axis order, scaling, BLANK and verified original bytes', async t => {
  const original = fits({
    bitpix: 16, width: 2, height: 2, values: [0, 1, -999, 3], headerCards: 36, extensions: true,
    extra: [['BSCALE', '2.0D+00'], ['BZERO', 10], ['BLANK', -999], ['BUNIT', "'adu'"],
      ['DATE-OBS', "'2026-10-01T12:30:00'"], ['INSTRUME', "'Synthetic Camera'"], ['TELESCOP', "'Synthetic Telescope'"]],
  });
  const paths = await fixture(t, original, '合成图像.fts');
  const report = await createFitsQuicklook({...paths, lowerPercentile: 0, upperPercentile: 100});
  const png = await readFile(paths.output);
  assert.deepEqual(decodePNG(png), {width: 2, height: 2, rows: [[0, 0, 255, 255], [0, 255, 85, 255]]});
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.preview.sha256, sha256(png));
  assert.equal(report.preview.bytes, png.length);
  assert.equal(report.source.sha256, sha256(original));
  assert.equal(report.source.bytes, original.length);
  assert.equal(report.source.name, '合成图像.fts');
  assert.equal(report.source.unit, 'adu');
  assert.equal(report.source.instrument, 'Synthetic Camera');
  assert.equal(report.source.observationDate, '2026-10-01T12:30:00');
  assert.equal(report.source.blank, '-999');
  assert.equal(report.statistics.sourceMissingPixels, 1);
  assert.deepEqual(JSON.parse(await readFile(paths.metadata, 'utf8')), report);
  assert.deepEqual(await readFile(paths.input), original);
});

test('downsampling uses finite-pixel means with partial edge bins and repeatable output', async t => {
  const paths = await fixture(t, fits({
    bitpix: -32, width: 5, height: 3,
    values: [1, 3, 7, 9, 24, 5, NaN, 11, 13, Infinity, 30, 30, 30, 30, NaN],
  }));
  const options = {...paths, maxSide: 3, lowerPercentile: 0, upperPercentile: 100};
  const report = await createFitsQuicklook(options);
  assert.deepEqual(report.preview.range, {minimum: 3, maximum: 30, mode: 'percentile'});
  assert.equal(report.preview.binSize, 2);
  assert.equal(report.statistics.sourceMissingPixels, 3);
  assert.equal(report.statistics.previewMissingPixels, 1);
  assert.deepEqual(decodePNG(await readFile(paths.output)), {
    width: 3, height: 2, rows: [[255, 255, 255, 255, 0, 0], [0, 255, 66, 255, 198, 255]],
  });
  const repeat = await createFitsQuicklook({
    ...options, output: path.join(paths.temp, 'repeat.png'), metadata: path.join(paths.temp, 'repeat.json'),
  });
  assert.deepEqual(repeat, report);
});

test('large FITS float arrays are processed beyond the browser preview byte limit', async t => {
  const width = 2043, height = 2043;
  const paths = await fixture(t, fits({bitpix: -32, width, height}));
  const report = await createFitsQuicklook({...paths, maxSide: 768});
  assert.deepEqual([report.preview.width, report.preview.height, report.preview.binSize], [681, 681, 3]);
  assert.equal(report.statistics.sourceFinitePixels, width * height);
  assert.equal(report.statistics.previewMissingPixels, 0);
  assert.deepEqual(report.preview.range, {minimum: 0, maximum: 0, mode: 'constant'});
  assert.ok(report.preview.bytes < 10240);
});

test('int64 BLANK is matched exactly before converting intensity to browser numbers', async t => {
  const blank = 9_007_199_254_740_993n, nearby = 9_007_199_254_740_992n;
  const paths = await fixture(t, fits({
    bitpix: 64, width: 2, height: 1, values: [blank, nearby], extra: [['BLANK', blank]],
  }));
  const report = await createFitsQuicklook(paths);
  assert.equal(report.source.blank, '9007199254740993');
  assert.equal(report.warnings.length, 1);
  assert.deepEqual(decodePNG(await readFile(paths.output)).rows, [[0, 0, 128, 255]]);
});

test('percentile stretch resists outliers and all-missing previews stay transparent', async t => {
  const paths = await fixture(t, fits({bitpix: -64, width: 5, height: 1, values: [0, 1, 2, 3, 1000]}));
  const report = await createFitsQuicklook({...paths, lowerPercentile: 25, upperPercentile: 75});
  assert.deepEqual(report.preview.range, {minimum: 1, maximum: 3, mode: 'percentile'});
  assert.deepEqual(decodePNG(await readFile(paths.output)).rows, [[0, 255, 0, 255, 128, 255, 255, 255, 255, 255]]);
  const missing = await fixture(t, fits({bitpix: -64, width: 2, height: 1, values: [NaN, -Infinity]}));
  const blank = await createFitsQuicklook(missing);
  assert.deepEqual(blank.preview.range, {minimum: null, maximum: null, mode: 'all-missing'});
  assert.deepEqual(decodePNG(await readFile(missing.output)).rows, [[0, 0, 0, 0]]);
});

test('incomplete or unsupported input and existing output files cannot cause writes', async t => {
  const original = fits({bitpix: 8, width: 2, height: 3});
  const truncated = await fixture(t, original.subarray(0, 2883));
  await assert.rejects(createFitsQuicklook(truncated), /block padding|incomplete/);
  assert.deepEqual(await readdir(truncated.temp), ['observation.fts']);
  const cube = Buffer.from(original);
  cube.write(card('NAXIS', 3), 160, 80, 'ascii');
  const unsupported = await fixture(t, cube);
  await assert.rejects(createFitsQuicklook(unsupported), /require an uncompressed 2D/);
  assert.deepEqual(await readdir(unsupported.temp), ['observation.fts']);
  const existing = await fixture(t, original);
  await writeFile(existing.metadata, 'keep this sidecar');
  await assert.rejects(createFitsQuicklook(existing), /already exists/);
  assert.equal(await readFile(existing.metadata, 'utf8'), 'keep this sidecar');
  await assert.rejects(readFile(existing.output), {code: 'ENOENT'});
  await writeFile(existing.output, 'keep this PNG');
  await assert.rejects(createFitsQuicklook(existing), /already exists/);
  assert.equal(await readFile(existing.output, 'utf8'), 'keep this PNG');
});
