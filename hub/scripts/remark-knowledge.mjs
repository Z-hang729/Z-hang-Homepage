import { createKnowledgeReader } from './knowledge-source.mjs';
import { remarkKnowledgeLinks, knowledgeNode, knowledgeDiscoveryIndex } from '../src/lib/knowledge.mjs';

// Markdown compilation runs in Astro's config process, outside the static
// renderer. Hold its lookup tables only for the current build command.
export default function createMarkdownKnowledge(root = process.cwd()) {
  let building = false;
  let catalog;
  function load() {
    const records = createKnowledgeReader({ snapshot: building }).nodes(root);
    const nodes = new Map(records.map(node => [node.id, node]));
    const states = knowledgeDiscoveryIndex(records);
    return { nodes, canLink: node => states.get(node.id) === 'public' };
  }
  return {
    integration: {
      name: 'knowledge-links',
      hooks: {
        'astro:config:setup'({ command }) {
          building = command === 'build';
          catalog = undefined;
        },
        'astro:build:done'() {
          building = false;
          catalog = undefined;
        },
      },
    },
    plugin() {
      return (tree, file) => {
        const index = building ? catalog ??= load() : load();
        const filename = String(file.path || '').replaceAll('\\', '/').replace(/^.*?\/src\//, 'src/');
        const source = knowledgeNode(filename, file.data?.astro?.frontmatter || {});
        const base = (process.env.SITE_BASE_PATH || '').replace(/\/$/, '');
        return remarkKnowledgeLinks({ ...index, source, base })(tree, file);
      };
    },
  };
}
