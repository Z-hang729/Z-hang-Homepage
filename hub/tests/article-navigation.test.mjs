import assert from 'node:assert/strict';
import test from 'node:test';
import {articleNavigation} from '../src/lib/article-navigation.mjs';
import {createContentPublicationIndex} from '../src/lib/content-publication.mjs';
import {getChapterNeighbors} from '../src/lib/notes.mjs';

const entry = (id, data = {}, collection = 'notes') => ({
  id, collection, data: {tags: ['Physics'], documents: [], ...data},
});
const hidden = [
  {draft: true}, {publicationStatus: 'draft'}, {visibility: 'private'},
  {visibility: 'unlisted'}, {publicationStatus: 'archived'},
];

test('automatic reading keeps editorial order and applies the related limit after public and Demo filters', () => {
  const current = entry('current');
  const before = entry('before', {tags: []});
  const after = entry('after', {demo: false});
  const sameSlug = entry('current', {}, 'projects');
  const research = entry('paper', {}, 'research');
  const entries = [
    before, entry('example', {demo: true}), current, ...hidden.map((data, i) => entry('hidden-' + i, data)),
    sameSlug, after, research, entry('extra'),
  ];
  const reading = articleNavigation(current, entries, []);
  assert.equal(reading.demo, false);
  assert.equal(reading.previous, before);
  assert.equal(reading.next, after);
  assert.deepEqual(reading.related, [sameSlug, after, research]);
  assert.equal(articleNavigation(current, entries, [], {tags: ['Other']}).related.length, 0);
});

test('a sole non-example has no automatic links, and examples recommend only other public examples', () => {
  const current = entry('only');
  const demo = entry('first', {demo: true});
  const other = entry('second', {demo: true});
  const entries = [demo, current, ...hidden.map((data, i) => entry('hidden-' + i, {...data, demo: true})), other];
  const reading = articleNavigation(current, entries, []);
  assert.equal(reading.previous, undefined);
  assert.equal(reading.next, undefined);
  assert.deepEqual(reading.related, []);
  const example = articleNavigation(demo, entries, []);
  assert.equal(example.demo, true);
  assert.equal(example.previous, undefined);
  assert.equal(example.next, other);
  assert.deepEqual(example.related, [other]);
  assert.equal(articleNavigation(other, entries, []).next, undefined);
});

function courseDocuments(course) {
  const parent = 'note:' + course.id;
  const chapters = [{title: 'Start'}, {title: 'Demo', demo: true}, ...hidden, {title: 'End', demo: false}]
    .map((metadata, index) => ({id: parent + '/files/' + index, type: 'note', parent, metadata}));
  const states = createContentPublicationIndex([{id: parent, type: 'note', metadata: course.data}, ...chapters]);
  return chapters.map(({id, metadata}, index) => ({
    parentId: course.id, path: '/src/content/notes/' + course.id + '/files/' + index + '.md',
    state: states.get(id), module: {frontmatter: metadata},
  }));
}

test('chapter neighbors skip hidden and Demo chapters, and a child cannot clear a parent Demo flag', () => {
  const course = entry('course');
  const docs = courseDocuments(course);
  const {chapters} = articleNavigation(course, [course], docs);
  assert.deepEqual(chapters.map(item => item.title), ['Start', 'End']);
  assert.equal(getChapterNeighbors(chapters, docs[0].path).next.title, 'End');
  assert.equal(getChapterNeighbors(chapters, docs.at(-1).path).next, undefined);
  const example = articleNavigation(course, [course], docs, docs[1].module.frontmatter);
  assert.equal(example.demo, true);
  assert.deepEqual(example.chapters.map(item => item.title), ['Demo']);
  const demoCourse = entry('sample', {demo: true});
  const inherited = articleNavigation(demoCourse, [course, demoCourse], courseDocuments(demoCourse), {demo: false});
  assert.equal(inherited.demo, true);
  assert.deepEqual(inherited.chapters.map(item => item.title), ['Start', 'Demo', 'End']);
  assert.deepEqual(inherited.related, []);
  const unlisted = entry('direct-only', {visibility: 'unlisted'});
  assert.deepEqual(articleNavigation(unlisted, [course], courseDocuments(unlisted)).chapters, []);
});
