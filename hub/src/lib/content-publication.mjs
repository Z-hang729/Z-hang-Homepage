/** @typedef {'public'|'unlisted'|'hidden'} PublicationState */
/** @typedef {{id: string, type: string, parent?: unknown, metadata?: Record<string, unknown>, visibility?: unknown, publicationStatus?: unknown}} PublicationNode */

/**
 * Older content without publication metadata remains published. Explicit
 * unknown values are treated as hidden rather than widening discovery.
 * @param {{draft?: unknown, visibility?: unknown, publicationStatus?: unknown}} [metadata]
 * @returns {PublicationState}
 */
export function contentPublicationState(metadata = {}) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return 'hidden';
  if (metadata.draft !== undefined && metadata.draft !== false) return 'hidden';
  const status = metadata.publicationStatus;
  if (status !== undefined && status !== 'published' && status !== 'public') return 'hidden';
  const visibility = metadata.visibility;
  if (visibility === undefined || visibility === 'public') return 'public';
  return visibility === 'unlisted' ? 'unlisted' : 'hidden';
}

/**
 * Check raw flags before normalizing files. Legacy direct links can stay
 * unindexed. Explicit derivatives have never had standalone routes.
 * @param {Record<string, unknown>} source
 * @returns {PublicationState}
 */
export function fileDiscoveryState(source) {
  const state = contentPublicationState(source);
  if (state === 'hidden' || source.isDerivative) return 'hidden';
  if (source.demo || source.derivativeOf || source.parentFileId) return 'unlisted';
  return state;
}

/**
 * Apply the more restrictive state of a record and its ancestors. Missing
 * ancestors and cycles never produce routes. Walk iteratively for deep trees.
 * @param {Iterable<PublicationNode>} nodes
 * @param {{resolveParent?: (value: string, node: PublicationNode) => string}} [options]
 * @returns {Map<string, PublicationState>}
 */
export function createContentPublicationIndex(nodes, {resolveParent = value => value} = {}) {
  const byId = new Map(Array.from(nodes, node => [node.id, node]));
  /** @type {Map<string, PublicationState>} */
  const states = new Map();
  for (const start of byId.values()) {
    const branch = [];
    const visited = new Set();
    let current = start;
    /** @type {PublicationState} */
    let ancestor = 'hidden';
    while (current) {
      const prior = states.get(current.id);
      if (prior !== undefined) { ancestor = prior; break; }
      if (visited.has(current.id)) break;
      visited.add(current.id);
      const metadata = current.metadata || {};
      const state = contentPublicationState({
        draft: metadata.draft,
        visibility: metadata.visibility !== undefined ? metadata.visibility : current.visibility,
        publicationStatus: metadata.publicationStatus !== undefined ? metadata.publicationStatus : current.publicationStatus,
      });
      branch.push({id: current.id, state});
      if (state === 'hidden') break;
      if (current.parent === undefined || current.parent === null || current.parent === '') {
        ancestor = 'public';
        break;
      }
      if (typeof current.parent !== 'string') break;
      let id = current.parent;
      if (!byId.has(id)) {
        try { id = resolveParent(id, current); } catch { break; }
      }
      current = byId.get(id);
    }
    for (const item of branch.reverse()) {
      if (item.state === 'hidden' || ancestor === 'hidden') ancestor = 'hidden';
      else if (item.state === 'unlisted') ancestor = 'unlisted';
      states.set(item.id, ancestor);
    }
  }
  return states;
}
