import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveSearchText, normalizeArchiveText, timelineOrder } from '../src/lib/archive.ts';
import { EXTRA_UI_TRANSLATIONS } from '../src/lib/i18n-extra.ts';
import { READING_TRANSLATIONS } from '../src/lib/i18n-reading.ts';

const translations = { ...EXTRA_UI_TRANSLATIONS, ...READING_TRANSLATIONS };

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
