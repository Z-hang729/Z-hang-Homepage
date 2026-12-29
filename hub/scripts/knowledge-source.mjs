import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { knowledgeNodesFromFiles, buildKnowledgeGraph, publicKnowledgeGraph } from '../src/lib/knowledge.mjs';

function walk(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    if (entry.isSymbolicLink()) return [];
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}

function readSource(root) {
  const files = [
    ...walk(path.join(root, 'src/content')),
    ...['files', 'figures', 'references', 'packages'].flatMap(kind => walk(path.join(root, 'src/data', kind))),
  ].filter(file => /\.(md|mdx|json)$/.test(file)).map(file => ({
    path: 'hub/' + path.relative(root, file).replaceAll(path.sep, '/'),
    content: readFileSync(file, 'utf8'),
  }));
  return knowledgeNodesFromFiles(files);
}

// Metadata and relation lists are shared by otherwise independent routes.
// Freeze iteratively so nested author records and aliases are safe to reuse.
function immutable(value) {
  const stack = [value];
  while (stack.length) {
    const item = stack.pop();
    if (!item || typeof item !== 'object' || Object.isFrozen(item)) continue;
    Object.freeze(item);
    for (const child of Object.values(item)) stack.push(child);
  }
  return value;
}

export function createKnowledgeReader({ snapshot = false } = {}) {
  const builds = snapshot ? new Map() : undefined;
  const protect = value => snapshot ? immutable(value) : value;
  function source(root) {
    const key = path.resolve(root);
    const existing = builds?.get(key);
    if (existing) return existing;
    const entry = { nodes: protect(readSource(key)) };
    builds?.set(key, entry);
    return entry;
  }
  return {
    nodes(root) { return source(root).nodes; },
    graph(root, publicOnly) {
      const entry = source(root);
      // Validate identity and relation invariants before caching any graph.
      // A public caller only ever receives the separate, stripped projection.
      entry.graph ??= protect(buildKnowledgeGraph(entry.nodes));
      if (!publicOnly) return entry.graph;
      return entry.publicGraph ??= protect(publicKnowledgeGraph(entry.graph));
    },
  };
}

// Astro's static production SSR bundle is scoped to one build. DEV and plain
// Node tools (including local Owner writes) must see every filesystem change.
const reader = createKnowledgeReader({ snapshot: import.meta.env?.SSR && import.meta.env.PROD });

/** @returns {NonNullable<ReturnType<typeof import('../src/lib/knowledge.mjs').knowledgeNode>>[]} */
export function readKnowledgeNodes(root = process.cwd()) {
  return reader.nodes(root);
}
export function readKnowledgeGraph(root = process.cwd(), { publicOnly = false } = {}) {
  return reader.graph(root, publicOnly);
}
