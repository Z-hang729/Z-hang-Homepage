import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveScope, archiveSearchText, archiveTotals, inArchiveScope, normalizeArchiveText, timelineOrder } from '../src/lib/archive.ts';
import { knowledgeNode, knowledgePublicationIndex } from '../src/lib/knowledge.mjs';
import { EXTRA_UI_TRANSLATIONS } from '../src/lib/i18n-extra.ts';
import { READING_TRANSLATIONS } from '../src/lib/i18n-reading.ts';

const translations = { ...EXTRA_UI_TRANSLATIONS, ...READING_TRANSLATIONS };

test('archive totals and scopes partition only discoverable entries in their original order', () => {
  for (const kind of ['research', 'notes', 'projects']) {
    const nodes = [
      ['first', {}], ['sample', {demo: true}], ['last', {demo: false}],
      ['staged', {draft: true}], ['draft-example', {demo: true, publicationStatus: 'draft'}],
      ['hidden', {visibility: 'private'}], ['by-link', {visibility: 'unlisted'}],
      ['sample-by-link', {demo: true, visibility: 'unlisted'}], ['old', {publicationStatus: 'archived'}],
    ].map(([title, fields]) => knowledgeNode(`src/content/${kind}/${title}/index.md`, { title, ...fields }));
    const states = knowledgePublicationIndex(nodes);
    const entries = nodes.filter(node => states.get(node.id) === 'public')
      .map(node => ({ title: node.title, data: { demo: node.metadata.demo === true } }));
    const titles = scope => entries.filter(entry => inArchiveScope(scope, entry.data.demo)).map(entry => entry.title);
    assert.deepEqual(archiveTotals(entries), {published: 2, examples: 1});
    assert.deepEqual(archiveTotals(entries.slice(1, 2)), {published: 0, examples: 1});
    assert.deepEqual(archiveTotals([]), {published: 0, examples: 0});
    assert.deepEqual(titles('published'), ['first', 'last']);
    assert.deepEqual(titles('examples'), ['sample']);
    assert.deepEqual(titles('all'), ['first', 'sample', 'last']);
  }
});

test('shared queries include examples while explicit choices survive searches and resets', () => {
  for (const catalog of [null, '', 'unknown']) {
    assert.equal(archiveScope(catalog, '   ', false), 'published');
    assert.equal(archiveScope(catalog, 'FITS', false), 'all');
    assert.equal(archiveScope(catalog, '', true), 'all');
  }
  for (const catalog of ['published', 'examples', 'all']) {
    assert.equal(archiveScope(catalog, '电磁学', false), catalog);
    assert.equal(archiveScope(catalog, '', false), catalog);
  }
});

test('archive text is limited to public card fields, including course, subject and tags beyond the first three', () => {
  const text = archiveSearchText({
    title: 'Lectures', description: '何琼毅老师电磁学', course: 'Electromagnetism',
    category: 'Space Physics', tags: ['Python', 'IDL', 'Course Notes', 'FITS'],
    searchAliases: ['alias-only'], instructor: 'instructor-only', body: 'body-only',
    attachments: [{ title: 'attachment-only' }], owner: { memo: 'owner-only' },
  }, translations);
  for (const query of ['lectURES', '电磁学', 'electromag', '  space   PHYSICS ', '空间物理', '课程笔记', 'ＦｉＴＳ']) {
    assert.ok(text.includes(normalizeArchiveText(query)), query);
  }
  for (const query of ['alias-only', 'instructor-only', 'body-only', 'attachment-only', 'owner-only', 'lectures electromagnetism']) {
    assert.ok(!text.includes(query), query);
  }
});

test('archive descriptions are searchable in the source and current reading translation', () => {
  const description = 'A demonstration notebook connecting a simple electron-fluid model to plasma oscillations and explicit assumptions.';
  const text = archiveSearchText({ title: 'Space Plasma Notebook', description, tags: [] }, translations);
  assert.ok(text.includes('electron-fluid'));
  assert.ok(text.includes(normalizeArchiveText(READING_TRANSLATIONS[description])));
});

test('timeline uses descending start dates, keeps editorial ties and leaves Grid untouched', () => {
  const grid = ['2025-12-31', '2026-01-01', '2024-04-12', '2026-01-01'].map((archiveStart, index) =>
    ({ index, dataset: { archiveStart, updated: '2026-01-0' + (index + 1) } }));
  assert.deepEqual(timelineOrder(grid).map(item => item.index), [1, 3, 0, 2]);
  assert.deepEqual(grid.map(item => item.index), [0, 1, 2, 3]);
});
