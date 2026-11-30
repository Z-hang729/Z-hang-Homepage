import test from 'node:test';
import assert from 'node:assert/strict';
import {publicResearchNotePaths, researchDatasetPath} from '../src/lib/research-discovery.mjs';

test('research note shortcuts use only public note records and encode nested file names', () => {
  const paths = publicResearchNotePaths({
    relatedNotes: ['electrodynamics', 'notes:electrodynamics', 'unlisted', '../invalid'],
    relations: [
      {target: 'note:transport/files/Lecture 1/推导#method'},
      {target: 'note:private/files/draft'},
      {target: 'research:study'},
    ],
  }, id => ['note:electrodynamics', 'note:transport/files/Lecture 1/推导', 'research:study'].includes(id));
  assert.deepEqual(paths, ['/notes/electrodynamics/', '/notes/transport/files/Lecture%201/%E6%8E%A8%E5%AF%BC/']);
});

test('dataset shortcut uses the public authored URL or existing workspace section', () => {
  const workspace = '/research/study/workspace/';
  const permitted = '/files/verified/';
  const isPublic = href => href === permitted;
  assert.equal(researchDatasetPath({data: permitted, datasets: [{}]}, workspace, isPublic), permitted);
  assert.equal(researchDatasetPath({data: '/files/unlisted/', datasets: [{}]}, workspace, isPublic), workspace + '#datasets-title');
  assert.equal(researchDatasetPath({data: '/files/unlisted/'}, workspace, isPublic), undefined);
  assert.equal(researchDatasetPath({datasets: [{}]}, undefined, isPublic), undefined);
});
