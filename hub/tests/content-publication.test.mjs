import test from 'node:test';
import assert from 'node:assert/strict';
import {unified} from 'unified';
import remarkParse from 'remark-parse';
import {contentPublicationState, createContentPublicationIndex} from '../src/lib/content-publication.mjs';
import {remarkKnowledgeLinks, bodyReferences} from '../src/lib/knowledge.mjs';

const source = (id, fields = {}, parent) => ({
  id, type: id.split(':')[0], path: '/notes/' + id.split(':')[1] + '/', title: id, metadata: fields, parent,
});

test('legacy published records stay visible and unsupported states do not widen access', () => {
  assert.equal(contentPublicationState({}), 'public');
  assert.equal(contentPublicationState({visibility: 'unlisted', publicationStatus: 'published'}), 'unlisted');
  for (const metadata of [{draft: true}, {draft: 'false'}, {publicationStatus: 'draft'}, {publicationStatus: 'archived'}, {visibility: 'private'}, {visibility: ''}, {publicationStatus: null}]) {
    assert.equal(contentPublicationState(metadata), 'hidden');
  }
});

test('parents restrict children in both discovery and direct routing', () => {
  const root = source('note:root');
  const unlisted = source('note:unlisted', {visibility: 'unlisted'}, root.id);
  const child = source('note:child', {}, unlisted.id);
  const draft = source('note:draft', {publicationStatus: 'draft'}, root.id);
  const nested = source('note:nested', {visibility: 'unlisted'}, draft.id);
  const orphan = source('note:orphan', {}, 'note:missing');
  const states = createContentPublicationIndex([nested, child, orphan, unlisted, draft, root]);
  assert.deepEqual(Object.fromEntries(states), {
    'note:root': 'public', 'note:draft': 'hidden', 'note:nested': 'hidden',
    'note:unlisted': 'unlisted', 'note:child': 'unlisted', 'note:orphan': 'hidden',
  });
});

test('Markdown omits knowledge links and inferred titles of unavailable records', () => {
  const root = source('note:root'), hidden = source('note:unlisted', {visibility: 'unlisted'});
  hidden.title = 'Unlisted title should not be generated';
  const states = createContentPublicationIndex([root, hidden]);
  const markdown = 'See [[note:root]] and [[note:unlisted]].\n\n[Ready later](/notes/unlisted/) and [reference][unlisted].\n\n[unlisted]: /notes/unlisted/\n';
  const processor = unified().use(remarkParse).use(remarkKnowledgeLinks, {
    nodes: [root, hidden], source: root, canLink: entry => states.get(entry.id) === 'public',
  });
  const tree = processor.runSync(processor.parse(markdown));
  // Definitions are inert when no AST reference uses them.
  const renderedNodes = tree.children.filter(node => node.type !== 'definition');
  const rendered = JSON.stringify(renderedNodes);
  assert.match(rendered, /\/notes\/root\//);
  assert.match(rendered, /Reference unavailable/);
  assert.match(rendered, /Ready later/);
  assert.doesNotMatch(rendered, /\/notes\/unlisted\/|Unlisted title should not be generated/);
  assert.equal(bodyReferences(markdown).length, 4);
});
