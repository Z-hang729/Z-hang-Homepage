import {readKnowledgeNodes} from './knowledge-source.mjs';
import {remarkKnowledgeLinks,knowledgeNode,knowledgePublicationIndex} from '../src/lib/knowledge.mjs';

export default function remarkKnowledge(){
  return (tree,file)=>{
    const nodes=readKnowledgeNodes(),source=knowledgeNode(String(file.path||'').replaceAll('\\','/').replace(/^.*?\/src\//,'src/'),file.data?.astro?.frontmatter||{});
    const states=knowledgePublicationIndex(nodes);
    const base=(process.env.SITE_BASE_PATH||'').replace(/\/$/,'');
    return remarkKnowledgeLinks({nodes,source,base,canLink:node=>states.get(node.id)==='public'})(tree,file);
  };
}
