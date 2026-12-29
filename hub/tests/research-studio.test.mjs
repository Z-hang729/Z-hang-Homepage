import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFileMetadata} from '../src/lib/files.mjs';
import {knowledgeNode} from '../src/lib/knowledge.mjs';
import {publicStudioSnapshot, researchHealthNotice} from '../src/lib/research-discovery.mjs';
import {publicEntry, researchHealth} from '../src/lib/research-platform.mjs';

// Synthetic inputs only. Keep raw flags separate from the normalized file view.
const entry = (id, data = {}) => ({id, data: {title: id, date: '2026-01-03', ...data}});
const note = (id, data = {}) => entry(id, {course: id, ...data});
const file = (id, data = {}) => ({
  id, name: `${id}.pdf`, visibility: 'public', storageProvider: 'github-repository',
  downloadUrl: `/documents/${id}.pdf`, relatedNote: ['course'], ...data,
});
function snapshot({research = [], notes = [], projects = [], logs = [], files = [], extraFiles = []} = {}) {
  const sources = Object.entries({research, notes, projects}).flatMap(([kind, entries]) =>
    entries.map(item => knowledgeNode(`src/content/${kind}/${item.id}/index.md`, item.data)));
  sources.push(...files.map(item => knowledgeNode(`src/data/files/${item.id}.json`, item)));
  // Private metadata is rejected by the library. Even an apparently public
  // copy cannot override its original source or produce a Studio shortcut.
  const normalized = [...files, ...extraFiles].map(item =>
    normalizeFileMetadata({...item, visibility: 'public'}, '2026-01-03T00:00:00Z'));
  return publicStudioSnapshot({research, notes, projects, logs, files: normalized, sources});
}

test('Studio pairs the selected original with its exact public course and returns only reader fields', () => {
  const result = snapshot({
    notes: [note('duplicate', {title: 'Same title'}), note('course', {title: 'Same title'}), note('secret', {visibility: 'unlisted'})],
    files: [
      file('handout', {relatedNote: ['secret', 'course'], displayName: 'Lecture notes', description: 'never serialize raw metadata'}),
      file('cover', {name: 'cover.png'}), file('archive', {name: 'source.zip', relatedNote: []}),
    ],
  });
  assert.deepEqual(result, {
    course: {title: 'Same title', path: '/notes/course/'},
    handout: {title: 'Lecture notes', path: '/files/handout/'},
    courses: 2, originals: 3, research: 0, tasks: 0, events: 2, examples: 0,
  });
});

test('Studio excludes non-public files, demos, bundles, derived records and missing sources even after normalization', () => {
  const blocked = [
    {demo: true}, {visibility: 'private'}, {visibility: 'unlisted'}, {draft: true},
    {publicationStatus: 'draft'}, {publicationStatus: 'archived'}, {publicationStatus: 'unknown'},
    {isFolderBundle: true}, {isDerivative: true}, {derivativeOf: 'original'}, {parentFileId: 'original'},
  ];
  const result = snapshot({
    notes: [note('course')],
    files: blocked.map((flags, i) => file(`hidden-${i}`, flags)),
    extraFiles: [file('hidden-orphan')],
  });
  assert.equal(result.originals, 0);
  assert.equal(result.handout, undefined);
  assert.equal(result.course.path, '/notes/course/');
  assert.doesNotMatch(JSON.stringify(result), /hidden|orphan|documents/);
});

test('Public originals do not expose a demo or undiscoverable course through a relation', () => {
  const result = snapshot({
    notes: [note('example', {demo: true}), note('secret', {visibility: 'private'}), note('draft', {draft: true})],
    files: [file('original', {relatedNote: ['example', 'secret', 'draft']})],
  });
  assert.equal(result.originals, 1);
  assert.equal(result.examples, 1);
  assert.equal(result.courses, 0);
  assert.equal(result.events, 0);
  assert.equal(result.course, undefined);
  assert.equal(result.handout, undefined);
});

test('Studio counts only real public research, tasks and events, including the parent check for logs', () => {
  const tasks = [{title: 'Due', dueDate: '2026-01-09'}, {title: 'Undated'}];
  const research = [
    entry('study', {tasks}), entry('demo', {demo: true, tasks}), entry('secret', {visibility: 'unlisted', tasks}),
    entry('private', {visibility: 'private', tasks}), entry('draft', {publicationStatus: 'draft', tasks}),
  ];
  const result = snapshot({
    research,
    projects: [entry('project'), entry('sample', {demo: true}), entry('invisible', {demo: true, draft: true})],
    notes: [note('lesson', {demo: true})],
    logs: [...research.map(item => entry(`${item.id}/log`, {project: item.id})), entry('study/hidden', {project: 'study', draft: true})],
  });
  assert.equal(result.research, 1);
  assert.equal(result.tasks, 2);
  assert.equal(result.events, 4); // Study, due date, project and the study's log.
  assert.equal(result.examples, 3);
  assert.doesNotMatch(JSON.stringify(result), /secret|private|draft|hidden|invisible/);
});

test('No records, assessed records without findings and actionable findings have distinct notices', () => {
  const empty = snapshot();
  assert.equal(empty.research, 0);
  assert.equal(empty.course, undefined);
  assert.equal(empty.handout, undefined);
  const review = entries => entries.filter(publicEntry).map(item => researchHealth(item, {today: '2026-01-04'}));
  const excluded = review([entry('demo', {demo: true}), entry('secret', {visibility: 'unlisted'}), entry('draft', {draft: true})]);
  assert.equal(researchHealthNotice(excluded).title, 'No public research records to assess');
  const clean = review([entry('study', {relatedFiles: ['recorded']})]);
  assert.equal(researchHealthNotice(clean).title, 'Nothing requires attention.');
  const flagged = review([entry('gap')]);
  assert.equal(researchHealthNotice([...clean, ...flagged]), null);
  assert.ok(flagged[0].findings.length > 0);
});
