export const normalizeArchiveText = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

export type ArchiveScope = 'published' | 'examples' | 'all';

// The input is the discoverable collection from getPublicEntries, never direct routes.
export function archiveTotals(entries: { data: { demo: boolean } }[]) {
  const examples = entries.filter(entry => entry.data.demo).length;
  return { published: entries.length - examples, examples };
}

// Old shared searches covered both kinds. A deliberate scope always takes priority.
export function archiveScope(catalog: string | null, query: string, owner: boolean): ArchiveScope {
  if (catalog === 'published' || catalog === 'examples' || catalog === 'all') return catalog;
  return query.trim() || owner ? 'all' : 'published';
}

export function inArchiveScope(scope: ArchiveScope, demo: boolean) {
  return scope === 'all' || (scope === 'examples') === demo;
}

type CardText = {
  title: string;
  description: string;
  tags: string[];
  course?: string;
  category?: string;
};

// Keep fields separate so a phrase cannot match across a title/description boundary.
export function archiveSearchText(card: CardText, translations: Record<string, string>) {
  const fields = [card.title, card.course || ''];
  for (const value of [card.description, ...card.tags, card.category || '']) {
    const key = value.replace(/\s+/g, ' ').trim();
    fields.push(key);
    if (Object.hasOwn(translations, key)) fields.push(translations[key]);
  }
  return [...new Set(fields.map(normalizeArchiveText).filter(Boolean))].join('\n');
}

// ISO calendar dates sort lexically. Stable sorting a copy preserves editorial ties and Grid.
export function timelineOrder<T extends Pick<HTMLElement, 'dataset'>>(cards: T[]) {
  return [...cards].sort((left, right) => {
    const a = left.dataset.archiveStart || '';
    const b = right.dataset.archiveStart || '';
    return a < b ? 1 : a > b ? -1 : 0;
  });
}
