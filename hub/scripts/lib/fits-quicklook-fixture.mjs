import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {parse} from 'yaml';
import {createFitsQuicklook} from '../fits-quicklook.mjs';
import {attachFitsQuicklook, verifyQuicklookPNG} from '../attach-fits-quicklook.mjs';
import {fitsQuicklookFor} from '../../src/lib/fits-quicklook.mjs';
import {normalizeFileMetadata} from '../../src/lib/files.mjs';
import {serializeContentDocument} from '../../src/lib/owner/model.mjs';

const id = 'fixture-large-fits';
const date = '2026-11-30';
const fileName = 'synthetic frame.fts';
const width = 1200;
const height = 1050;
const sourceURL = 'https://example.invalid/raw/synthetic-frame.fts';
const hash = value => createHash('sha256').update(value).digest('hex');
const card = (key, value) => (key.padEnd(8) + (value === undefined ? '' : '= ' + String(value).padStart(20))).padEnd(80);

function makeSyntheticFITS() {
  const header = Buffer.from([
    card('SIMPLE', 'T'), card('BITPIX', -32), card('NAXIS', 2), card('NAXIS1', width),
    card('NAXIS2', height), card('INSTRUME', "'Synthetic'"), card('BUNIT', "'DN'"), card('END'),
  ].join('').padEnd(2880), 'ascii');
  const pixels = Buffer.alloc(Math.ceil(width * height * 4 / 2880) * 2880);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const radius = Math.hypot((x - width / 2) / 480, (y - height / 2) / 420);
      const spot = Math.hypot(x - 730, y - 660) < 54;
      const value = radius < 1 ? 100 + 12 * Math.cos(radius * Math.PI) - (spot ? 35 : 0) : 0;
      pixels.writeFloatBE(value, (y * width + x) * 4);
    }
  }
  return Buffer.concat([header, pixels]);
}

export async function stageFitsQuicklookFixture({root, sourceDir, researchSlug}) {
  await mkdir(sourceDir, {recursive: true});
  const sourcePath = path.join(sourceDir, fileName);
  const output = path.join(sourceDir, 'synthetic frame.png');
  const metadata = path.join(sourceDir, 'synthetic frame.json');
  const source = makeSyntheticFITS();
  const original = normalizeFileMetadata({
    id, originalName: fileName, relativePath: 'Synthetic/' + fileName, size: source.length,
    sha256: hash(source), mimeType: 'application/fits', storageProvider: 'external-url',
    downloadUrl: sourceURL, category: 'research', relatedResearch: [researchSlug],
    visibility: 'public', uploadedAt: date, dimensions: [width, height],
  });
  const filesDir = path.join(root, 'src', 'data', 'files');
  const recordPath = path.join(filesDir, id + '.json');
  await mkdir(filesDir, {recursive: true});
  await writeFile(recordPath, JSON.stringify(original) + '\n', {flag: 'wx'});
  await writeFile(sourcePath, source, {flag: 'wx'});
  const sidecar = await createFitsQuicklook({input: sourcePath, output, metadata, maxSide: 480});
  assert.equal(sidecar.source.sha256, original.sha256, 'the sidecar identifies the exact FITS bytes');
  assert.deepEqual([sidecar.source.width, sidecar.source.height], [width, height]);

  const before = await readFile(recordPath, 'utf8');
  const plan = await attachFitsQuicklook({root, id, png: output, metadata, dryRun: true});
  await assert.rejects(readFile(path.join(root, 'public', ...plan.url.slice(1).split('/'))), {code: 'ENOENT'});
  assert.equal(await readFile(recordPath, 'utf8'), before);

  // The same PNG may not be associated with a different source checksum.
  const wrong = path.join(sourceDir, 'mismatched source.json');
  await writeFile(wrong, JSON.stringify({...sidecar, source: {...sidecar.source, sha256: 'c'.repeat(64)}}), {flag: 'wx'});
  await assert.rejects(attachFitsQuicklook({root, id, png: output, metadata: wrong}), /does not match/);
  assert.equal(await readFile(recordPath, 'utf8'), before);

  const attached = await attachFitsQuicklook({root, id, png: output, metadata});
  assert.equal(attached.url, plan.url);
  assert.equal(hash(await readFile(sourcePath)), original.sha256);
  const saved = normalizeFileMetadata(JSON.parse(await readFile(recordPath, 'utf8')));
  assert.equal(saved.downloadUrl, sourceURL);
  assert.equal(saved.originalName, fileName);
  assert.equal(fitsQuicklookFor(saved)?.url, attached.url);
  assert.equal(fitsQuicklookFor({...saved, sha256: 'a'.repeat(64)}), undefined, 'a replaced original cannot show a stale thumbnail');

  const project = path.join(root, 'src', 'content', 'research', researchSlug, 'index.md');
  const document = await readFile(project, 'utf8');
  const parts = document.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  assert.ok(parts, 'CLI created a research metadata block');
  const data = parse(parts[1]);
  data.updated = '2026-11-29';
  data.collaborators = ['Fixture collaborator'];
  data.github = 'https://example.invalid/synthetic/repository';
  data.relatedNotes = ['note:synthetic-plasma-course'];
  data.researchQuestion = 'Can a derived preview retain its link to the original frame?';
  data.datasets = [{id: 'synthetic-fixture-fits', name: 'Synthetic FITS observation', instrument: 'Synthetic',
    observationTime: date, files: [id]}];
  const codeId = 'fixture-quicklook-code';
  const figureId = 'figure:fixture-fits-quicklook';
  data.code = [{id: codeId, title: 'FITS quicklook generator', language: 'JavaScript'}];
  data.experiments = [{
    id: 'fixture-fits-preview', title: 'Synthetic FITS quicklook exercise', date, status: 'Completed',
    inputFiles: [id], code: [codeId], figures: [figureId],
    runs: [{id: 'fixture-fits-preview-run', title: 'Generated synthetic FITS quicklook', date, status: 'Completed',
      inputFiles: [id], code: [codeId], figures: [figureId],
      parameters: {maxSide: 480}, metrics: {previewBytes: sidecar.preview.bytes},
      notes: 'Created by the isolated acceptance test from generated pixels.'}],
  }];
  data.relatedFigures = [figureId];
  await writeFile(project, serializeContentDocument({metadata: data, body: parts[2], preserveBody: true}));
  const logs = path.join(root, 'src', 'content', 'logs', researchSlug);
  await mkdir(logs, {recursive: true});
  for (const [slug, title, kind, status, summary] of [
    ['image-alignment', 'Synthetic image alignment', 'experiment', 'Completed', 'Calibration of the synthetic frame.'],
    ['observation-notes', 'Synthetic observation notes', 'note', 'Planning', 'Native dimensions and observation context.'],
  ]) {
    const day = '2026-11-30';
    await writeFile(path.join(logs, slug + '.md'), serializeContentDocument({
      metadata: {title, project: researchSlug, date: day, updated: day, kind, status, summary, tags: ['Synthetic optics']},
      body: 'A generated research log used only by this acceptance fixture.',
    }), {flag: 'wx'});
  }
  const figures = path.join(root, 'src', 'data', 'figures');
  await mkdir(figures, {recursive: true});
  await writeFile(path.join(figures, 'fixture-fits-quicklook.json'), JSON.stringify({
    id: figureId, title: 'Synthetic FITS quicklook artifact', date, fileId: id,
    caption: 'Simulated pixels used to exercise the preview and provenance workflow.',
    altText: 'Synthetic disk with a dark spot', source: 'Isolated test fixture', license: 'CC0-1.0',
    visibility: 'public', publicationStatus: 'published', relatedResearch: ['research:' + researchSlug],
  }), {flag: 'wx'});
}

export async function assertBuiltFitsQuicklook({root, basePath}) {
  const recordPath = path.join(root, 'src', 'data', 'files', id + '.json');
  const saved = normalizeFileMetadata(JSON.parse(await readFile(recordPath, 'utf8')));
  const preview = fitsQuicklookFor(saved);
  assert.ok(preview, 'verified quicklook is attached to the original version');
  const dist = path.join(root, 'dist');
  const asset = await readFile(path.join(dist, ...preview.url.slice(1).split('/')));
  verifyQuicklookPNG(asset, preview);
  const href = basePath.replace(/\/$/, '') + preview.url;
  for (const relative of [`files/${id}/index.html`, 'datasets/index.html', 'figures/fixture-fits-quicklook/index.html']) {
    const page = await readFile(path.join(dist, relative), 'utf8');
    assert.ok(page.includes('data-fits-quicklook'), `${relative} renders the figure`);
    assert.ok(page.includes(`src="${href}"`), `${relative} uses the base-prefixed PNG`);
    assert.ok(!page.includes(`src="${sourceURL}"`), `${relative} does not auto-download the raw frame`);
  }
  assert.match(await readFile(path.join(dist, 'experiments', 'index.html'), 'utf8'), /Generated synthetic FITS quicklook/);
  const provenance = await readFile(path.join(dist, 'provenance', 'index.html'), 'utf8');
  assert.match(provenance, /FITS quicklook generator/);
  assert.match(provenance, /Synthetic FITS quicklook artifact/);
  assert.ok(provenance.includes(`${basePath.replace(/\/$/, '')}/files/${id}/`));
  const files = await readdir(dist, {recursive: true});
  assert.ok(!files.some(file => /\.fts$/i.test(file)), 'no original FITS bytes were added to Pages');
}
