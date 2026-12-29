import assert from 'node:assert/strict';
import test from 'node:test';
import {fileDiscoveryState} from '../src/lib/content-publication.mjs';
import {publicKnowledgeGraph} from '../src/lib/knowledge.mjs';
import {compareFiles,libraryFolders} from '../src/file-preview/library-model.mjs';

test('only original, public file metadata belongs in discovery', () => {
  assert.equal(fileDiscoveryState({}), 'public');
  for (const flags of [{draft:true}, {publicationStatus:'archived'}, {visibility:'private'},
    {visibility:'unknown'}, {isDerivative:true}, {draft:true, demo:true}]) {
    assert.equal(fileDiscoveryState(flags), 'hidden');
  }
  for (const flags of [{visibility:'unlisted'}, {demo:true}, {parentFileId:'parent'}, {derivativeOf:'parent'}]) {
    assert.equal(fileDiscoveryState(flags), 'unlisted');
  }
});

test('a large folder list preserves ordering, display labels and the explicit ZIP association', () => {
  const originals = Array.from({length:1200}, (_, i) => ({
    id: 'file-' + i, originalName: 'File ' + (1200 - i), relativePath: 'course/unit-' + i % 47 + '/item-' + i,
  }));
  const first = {id:'zip-1',folderId:'course',isFolderBundle:true};
  const second = {...first,id:'zip-2'};
  const extra = [{id:'a',folderId:'course',folderName:'Old'}, {id:'b',folderId:'course',folderName:'Final'}];
  const visible = [...originals,...extra,{id:'solo',originalName:'solo.txt'}];
  const groups = libraryFolders([first,...visible,second],visible);
  assert.equal(groups.length,48);
  assert.deepEqual(groups[0].files, originals.filter((_,i)=>i%47===0));
  assert.equal(groups[1].id,'course/unit-1');
  assert.deepEqual(groups.at(-1),{id:'course',name:'Final',files:extra,bundle:first});
  assert.deepEqual([...originals].sort((a,b)=>compareFiles(a,b,'name')),originals.slice().reverse());
});

test('graph flags inherited examples without exporting metadata or auxiliary file relationships', () => {
  const records = [
    {id:'research:demo',type:'research',metadata:{demo:true}},
    {id:'log:demo/example',type:'log',parent:'research:demo',metadata:{}},
    {id:'note:real',type:'note',metadata:{}},
    {id:'file:public',type:'file',metadata:{description:'private field'}},
    ...[{isDerivative:true},{derivativeOf:'x'},{parentFileId:'y'},{isFolderBundle:true},{draft:true},{demo:true}]
      .map((metadata,index)=>({id:'file:excluded-'+index,type:'file',metadata})),
  ];
  const graph = publicKnowledgeGraph({
    nodes: records,
    edges: records.filter(item=>item.type==='file').map(file=>({source:'note:real',target:file.id,type:'attachment'})),
  });
  assert.deepEqual(graph.nodes.filter(node => node.demo).map(node=>node.id), ['research:demo','log:demo/example']);
  assert.deepEqual(graph.nodes.filter(node => !node.demo).map(node=>node.id), ['note:real','file:public']);
  assert.deepEqual(graph.edges.map(edge=>edge.target), ['file:public']);
  assert.doesNotMatch(JSON.stringify(graph), /excluded|metadata|private field/);
});
