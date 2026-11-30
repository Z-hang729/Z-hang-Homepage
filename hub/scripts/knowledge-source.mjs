import {readdirSync,readFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {knowledgeNodesFromFiles,buildKnowledgeGraph,publicKnowledgeGraph} from '../src/lib/knowledge.mjs';

function walk(directory){if(!existsSync(directory))return [];return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isSymbolicLink()?[]:entry.isDirectory()?walk(path.join(directory,entry.name)):[path.join(directory,entry.name)]);}
/** @returns {NonNullable<ReturnType<typeof import('../src/lib/knowledge.mjs').knowledgeNode>>[]} */
export function readKnowledgeNodes(root=process.cwd()) {
  const files=[...walk(path.join(root,'src/content')),...['files','figures','references','packages'].flatMap(kind=>walk(path.join(root,'src/data',kind)))].filter(file=>/\.(md|mdx|json)$/.test(file)).map(file=>({path:'hub/'+path.relative(root,file).replaceAll(path.sep,'/'),content:readFileSync(file,'utf8')}));
  return knowledgeNodesFromFiles(files);
}
export function readKnowledgeGraph(root=process.cwd(),{publicOnly=false}={}) {
  const graph=buildKnowledgeGraph(readKnowledgeNodes(root));return publicOnly?publicKnowledgeGraph(graph):graph;
}
