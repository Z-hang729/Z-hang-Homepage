import {contentID} from './knowledge.mjs';

/**
 * A note can be linked as a short ID or a typed relation. Only the shared
 * publication registry can make it a discoverable shortcut.
 * @param {{relatedNotes?: string[], relations?: {target:string}[]}} data
 * @param {(id: string) => boolean} isPublic
 */
export function publicResearchNotePaths(data, isPublic) {
  const targets = [
    ...(data.relatedNotes || []).map(id => ({id, type: 'note'})),
    ...(data.relations || []).map(relation => ({id: relation.target.split('#')[0], type: undefined})),
  ];
  const paths = new Set();
  for (const target of targets) {
    let id;
    try {
      id = contentID(target.id, target.type);
    } catch {
      // The metadata validator reports invalid targets. They are never links.
      continue;
    }
    if (!id.startsWith('note:') || !isPublic(id)) continue;
    paths.add('/notes/' + id.slice(5).split('/').map(encodeURIComponent).join('/') + '/');
  }
  return [...paths];
}

/**
 * Use an authored data URL when it is publicly discoverable. For an authored
 * structured catalog, the existing project workspace is the fallback.
 * @param {{data?: string, datasets?: unknown[]}} data
 * @param {string | undefined} workspacePath
 * @param {(href: string) => boolean} isDiscoverable
 */
export function researchDatasetPath(data, workspacePath, isDiscoverable) {
  if (data.data && isDiscoverable(data.data)) return data.data;
  return data.datasets?.length && workspacePath ? workspacePath + '#datasets-title' : undefined;
}
