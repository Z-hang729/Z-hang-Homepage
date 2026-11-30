import test from 'node:test';
import assert from 'node:assert/strict';
import { isResearchLogSource, parseResearchLog } from '../src/lib/research-log-import.mjs';
import { readResearchLog } from '../scripts/lib/import-research-logs.mjs';

const options = { project: 'solar-tio', fallbackTags: ['Solar Physics'] };

test('a dated research log keeps its original bytes and uses the selected project', async () => {
  const path = 'Logs/Observations/2026-09-10.MDX';
  const body = '# FITS reading pipeline ##\r\n\r\n[Read the figure](../figure.png)\r\n';
  const bytes = Buffer.from('\uFEFF---\r\nproject: scratch\r\n---\r\n' + body);
  assert.equal(isResearchLogSource(path), true);
  const result = await readResearchLog({ path, content: bytes }, options);
  assert.deepEqual(result, {
    kind: 'log',
    slug: '2026-09-10',
    data: { title: 'FITS reading pipeline', project: 'solar-tio', date: '2026-09-10', tags: ['Solar Physics'] },
    body,
    bytes,
  });
});

test('frontmatter dates and canonical metadata work for named research logs', () => {
  const result = parseResearchLog('logs/First calibration.md', `---
date: 2026-09-13
updated: 2026-09-16
title: Calibration
summary: Registered two frames.
description: Synthetic calibration only.
tags: [TiO]
demo: true
status: Completed
kind: experiment
draft: false
publicationStatus: public
attachments:
  - title: Public instrument guide
    url: https://example.invalid/guide
    type: pdf
relatedNotes: ["note:instrument-notes"]
---\t
Check the original frame names.
`, options);
  assert.deepEqual(result, {
    kind: 'log',
    slug: 'first-calibration',
    body: 'Check the original frame names.\n',
    data: {
      title: 'Calibration', project: 'solar-tio', date: '2026-09-13', updated: '2026-09-16',
      summary: 'Registered two frames.', description: 'Synthetic calibration only.', tags: ['TiO'],
      demo: true, status: 'Completed', kind: 'experiment',
      attachments: [{ title: 'Public instrument guide', url: 'https://example.invalid/guide', type: 'pdf' }],
      relatedNotes: ['note:instrument-notes'],
    },
  });
});

test('research log identities use filenames and distinguish localized same-day entries', () => {
  const sample = '# New title\n';
  const first = parseResearchLog('logs/2026-09-10-黑子.md', sample, options);
  const second = parseResearchLog('logs/2026-09-10-耀斑.md', sample, options);
  assert.match(first.slug, /^2026-09-10-[a-z0-9]+$/);
  assert.notEqual(first.slug, second.slug);
  assert.equal(parseResearchLog('logs/2026-09-10-黑子.md', '# Renamed heading', options).slug, first.slug);
  const ascii = parseResearchLog('logs/2026-09-10-alignment.md', '---\n---\nDate-only log metadata.', options);
  assert.equal(ascii.slug, '2026-09-10-alignment');
  assert.equal(ascii.data.title, '2026-09-10-alignment');
});

test('undated reading files remain ordinary while non-public originals stay in the source folder', async () => {
  for (const path of ['notes/2026-09-10.md', 'logs/plots.png', 'other/logs/2026-09-10.md']) {
    assert.equal(isResearchLogSource(path), false);
    assert.equal(await readResearchLog({ path }, options), null);
  }
  assert.equal(parseResearchLog('logs/README.md', '# Background', options), null);
  for (const fields of [
    'draft: true', 'visibility: private', 'publicationStatus: archived',
    'publicationStatus: draft', 'visibility: unlisted', 'publicationStatus: unlisted',
    'draft: "false"', 'visibility: unknown',
  ]) {
    for (const path of ['logs/2026-09-10.md', 'logs/README.md']) {
      assert.deepEqual(parseResearchLog(path, `---\n${fields}\n---\nExcluded material`, options), { kind: 'omit' });
    }
  }
});

test('invalid dates and YAML fail without treating uncertain contents as ordinary files', async () => {
  const inputs = [
    ['logs/2026-02-30.md', 'Update', /valid YYYY-MM-DD/],
    ['logs/2026-09-10.md', '---\ndate: 2026-09-11\n---\nUpdate', /date must match/],
    ['logs/calibration.md', '---\ndate: null\n---\nUpdate', /valid YYYY-MM-DD/],
    ['logs/2026-09-10.md', '---\nupdated: 2026-09-09\n---\nUpdate', /updated date must not precede/],
    ['logs/README.md', '---\nvisibility: private\nUpdate', /Unclosed YAML/],
    ['logs/README.md', '---\ndraft: true\ndraft: false\n---\nUpdate', /Invalid YAML/],
    ['logs/README.md', '---\n- draft\n---\nUpdate', /must be a mapping/],
  ];
  for (const [path, text, reason] of inputs) {
    assert.throws(() => parseResearchLog(path, text, options), error => {
      assert.ok(error.message.startsWith(path + ':'));
      assert.match(error.message, reason);
      return true;
    });
  }
  await assert.rejects(readResearchLog({ path: 'logs/README.md', content: Buffer.from([0xff]) }, options), /UTF-8/);
});
