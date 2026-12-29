import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createKnowledgeReader, readKnowledgeNodes, readKnowledgeGraph } from '../scripts/knowledge-source.mjs';
import createMarkdownKnowledge from '../scripts/remark-knowledge.mjs';

function fixture(t) {
  const local = path.resolve(import.meta.dirname, '../.local');
  mkdirSync(local, { recursive: true });
  const root = mkdtempSync(path.join(local, 'source-test-'));
  t.after(() => {
    assert.equal(path.dirname(root), local);
    assert.ok(path.basename(root).startsWith('source-test-'));
    rmSync(root, { recursive: true, force: true });
  });
  function note(id, title, visibility = 'public') {
    const directory = path.join(root, 'src/content/notes', id);
    mkdirSync(directory, { recursive: true });
    writeFileSync(path.join(directory, 'index.md'), `---
title: ${title}
description: Public summary
visibility: ${visibility}
tags: [course]
---
Body marker for ${title}
`);
  }
  return { root, note };
}

test('the static reader shares immutable data only within one build and one source root', t => {
  const a = fixture(t), b = fixture(t);
  a.note('a', 'First');
  a.note('hidden', 'RestrictedMarker', 'unlisted');
  b.note('b', 'Second');
  const build = createKnowledgeReader({snapshot: true});
  const publicView = build.graph(a.root, true);
  const fullView = build.graph(a.root, false);
  assert.equal(publicView, build.graph(path.join(a.root, '.'), true));
  assert.equal(fullView.nodes, build.nodes(a.root));
  assert.equal(fullView.nodes.length, 2);
  assert.equal(publicView.nodes.length, 1);
  assert.doesNotMatch(JSON.stringify(publicView), /RestrictedMarker|metadata|sourcePath|Body marker/);
  assert.equal(build.graph(b.root, true).nodes[0].title, 'Second');
  assert.throws(() => { fullView.nodes[0].metadata.tags.push('mutated'); }, TypeError);
  assert.throws(() => { publicView.nodes[0].title = 'mutated'; }, TypeError);
  a.note('a', 'AfterEdit');
  assert.equal(build.graph(a.root, true).nodes[0].title, 'First');
  assert.equal(createKnowledgeReader({snapshot:true}).graph(a.root, true).nodes[0].title, 'AfterEdit');
});

test('uncached Node and development reads see edits and changes in visibility immediately', t => {
  const { root, note } = fixture(t);
  note('a', 'Before');
  const dev = createKnowledgeReader();
  assert.equal(readKnowledgeNodes(root)[0].title, 'Before');
  assert.equal(dev.graph(root, true).nodes[0].title, 'Before');
  note('a', 'After');
  assert.equal(readKnowledgeNodes(root)[0].title, 'After');
  assert.equal(dev.graph(root, true).nodes[0].title, 'After');
  note('a', 'NowPrivate', 'private');
  assert.equal(readKnowledgeGraph(root, {publicOnly:true}).nodes.length, 0);
  assert.equal(dev.graph(root, true).nodes.length, 0);
});

test('a duplicate ID remains a build error for either graph projection', t => {
  const { root, note } = fixture(t);
  note('same', 'First');
  writeFileSync(path.join(root, 'src/content/notes/same/index.mdx'), '---\ntitle: Another\n---\n');
  const reader = createKnowledgeReader({snapshot: true});
  for (const publicOnly of [true,false]) {
    assert.throws(() => reader.graph(root, publicOnly), /Duplicate content ID or path/);
  }
});

test('Markdown resolves links from one build and rechecks publication after a new build or DEV edit', t => {
  const {root, note} = fixture(t);
  note('a', 'Visible');
  const {integration, plugin} = createMarkdownKnowledge(root);
  const start = command => integration.hooks['astro:config:setup']({command});
  const resolve = () => {
    const tree = {type:'root', children:[{type:'paragraph', children:[{type:'text', value:'[[note:a]]'}]}]};
    plugin()(tree, {path:'src/content/notes/b/index.md'});
    return tree.children[0].children.some(child => child.type === 'link');
  };
  start('build');
  assert.equal(resolve(), true);
  note('a', 'Unlisted', 'unlisted');
  assert.equal(resolve(), true);
  integration.hooks['astro:build:done']();
  start('build');
  assert.equal(resolve(), false);
  start('dev');
  note('a', 'Now visible');
  assert.equal(resolve(), true);
  note('a', 'Unlisted again', 'unlisted');
  assert.equal(resolve(), false);
});
