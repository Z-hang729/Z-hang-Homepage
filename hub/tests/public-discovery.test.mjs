import assert from 'node:assert/strict';
import test from 'node:test';
import {knowledgeNode} from '../src/lib/knowledge.mjs';
import {publicFeedItems, selectHomepageEntries, selectHomepageLogs} from '../src/lib/public-discovery.mjs';

const source = (path, data = {}) => knowledgeNode(`src/content/${path}.md`, {
  title: path,
  description: 'Public summary',
  date: '2026-10-01',
  ...data,
});
const collectionEntry = (id, data = {}) => ({id, data: {featured: true, ...data}});
const sourcesById = nodes => new Map(nodes.map(node => [node.id, node]));

test('featured work screens original visibility fields and never promotes examples above real work', () => {
  const sources = sourcesById([
    source('research/example/index', {demo: true}),
    source('research/reviewed/index'),
    source('research/unlisted/index', {visibility: 'unlisted'}),
    source('research/unpublished/index', {publicationStatus: 'draft'}),
    source('research/archived/index', {publicationStatus: 'archived'}),
    source('research/private/index', {visibility: 'private'}),
    source('research/staged/index', {draft: true}),
  ]);
  const entries = ['example', 'unlisted', 'unpublished', 'archived', 'private', 'staged', 'reviewed', 'missing']
    .map(id => collectionEntry(id));
  const featured = {featured: true};
  assert.deepEqual(selectHomepageEntries(entries, 'research', sources, featured), {
    published: [entries[6]],
    examples: [],
  });
  assert.deepEqual(selectHomepageEntries([
    entries[0], collectionEntry('reviewed', {featured: false}),
  ], 'research', sources, featured), {published: [], examples: []});
  assert.deepEqual(selectHomepageEntries(entries.slice(0, 6), 'research', sources, featured), {
    published: [],
    examples: [entries[0]],
  });
});

test('homepage log links identify the exact record even when two logs share a date', () => {
  const sources = sourcesById([
    source('research/solar/index', {title: 'Solar observations'}),
    source('logs/solar/first'),
    source('logs/solar/second'),
    source('logs/solar/staged', {draft: true}),
    source('research/example/index', {demo: true}),
    source('logs/example/first'),
    source('research/unlisted/index', {visibility: 'unlisted'}),
    source('logs/unlisted/hidden'),
  ]);
  const logs = ['example/first', 'solar/staged', 'solar/second', 'solar/first', 'unlisted/hidden']
    .map(id => collectionEntry(id, {project: id.split('/')[0], title: id, date: new Date('2026-10-01')}));
  const selection = selectHomepageLogs(logs, sources);
  assert.deepEqual(selection.published.map(log => log.path), ['/research/solar/logs/second/', '/research/solar/logs/first/']);
  assert.ok(selection.published.every(log => log.project === 'Solar observations'));
  assert.deepEqual(selection.examples, []);
  assert.deepEqual(selectHomepageLogs([logs[0], logs[1], logs[4]], sources).examples.map(log => log.path),
    ['/research/example/logs/first/']);
});

test('feed shares real public notes, chapters and logs without drafts, examples or unpublished parents', () => {
  const records = [
    source('notes/physics/index', {updated: '2026-10-05'}),
    source('notes/physics/files/maxwell', {date: '2026-10-07'}),
    source('notes/hidden/index', {visibility: 'unlisted'}),
    source('notes/hidden/files/public-chapter'),
    source('notes/example/index', {demo: true}),
    source('research/solar/index', {title: 'Solar observations'}),
    source('logs/solar/first', {title: 'First observation', date: '2026-10-06'}),
    source('logs/solar/example', {demo: true}),
    source('logs/solar/draft', {publicationStatus: 'draft'}),
    source('logs/orphan/example'),
    source('research/example/index', {demo: true}),
    source('logs/example/first'),
    source('projects/example/index'),
  ];
  const items = publicFeedItems(records);
  assert.deepEqual(items.map(item => item.path), [
    '/notes/physics/files/maxwell/', '/research/solar/logs/first/', '/notes/physics/',
  ]);
  assert.equal(items[1].title, 'Solar observations: First observation');
  assert.equal(items[2].date, '2026-10-05');
  assert.deepEqual(publicFeedItems(records, 1), items.slice(0, 1));
});
