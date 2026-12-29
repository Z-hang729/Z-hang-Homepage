import {contentPublicationState} from './content-publication.mjs';
import {getCourseChapters} from './notes.mjs';

// A chapter may be an example in its own right, but it cannot remove its course's Demo flag.
function isExample(entry, chapter) {
  return entry.data.demo === true || chapter?.demo === true;
}

/**
 * Preserve the order from allEntries() and the inherited publication state from getDocuments().
 * Explicit knowledge connections and source links are separate from these suggestions.
 * @param {import('./content').HubEntry} entry
 * @param {import('./content').HubEntry[]} entries
 * @param {ReturnType<typeof import('./content').getDocuments>} documents
 * @param {Record<string, any>} [documentMetadata]
 */
export function articleNavigation(entry, entries, documents, documentMetadata) {
  const demo = isExample(entry, documentMetadata);
  const tags = documentMetadata?.tags ?? entry.data.tags;
  const candidates = entries.filter(item => isExample(item) === demo && contentPublicationState(item.data) === 'public');
  const siblings = candidates.filter(item => item.collection === entry.collection);
  const position = siblings.findIndex(item => item.id === entry.id);
  const related = candidates.filter(item =>
    (item.collection !== entry.collection || item.id !== entry.id) && item.data.tags.some(tag => tags.includes(tag))
  ).slice(0, 3);
  const chapters = getCourseChapters(entry.id, documents.filter(document =>
    document.state === 'public' && isExample(entry, document.module.frontmatter) === demo
  ), entry.data.documents);
  return {
    demo,
    previous: position > 0 ? siblings[position - 1] : undefined,
    next: position >= 0 ? siblings[position + 1] : undefined,
    related,
    chapters,
  };
}
