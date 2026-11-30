const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

const seasons = new Map([
  ['spring', 1], ['春', 1], ['summer', 2], ['夏', 2],
  ['fall', 3], ['autumn', 3], ['秋', 3], ['winter', 4], ['冬', 4],
]);

/**
 * Keep literal filter values and place known years and seasons in reverse chronological order.
 * @param {Iterable<string>} values
 */
export function groupSemesters(values) {
  /** @type {Map<string, {value:string, rank:number}[]>} */
  const years = new Map();
  /** @type {string[]} */
  const other = [];
  for (const value of new Set(values)) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const title = value.trim();
    const year = title.match(/^(\d{4})(?!\d)/)?.[1];
    if (!year) {
      other.push(value);
      continue;
    }
    const season = title.slice(year.length).trim().match(/^(?:[-–—年]\s*)?(spring|summer|fall|autumn|winter|[春夏秋冬])(?:\s*(?:季|学期))*$/i)?.[1];
    const terms = years.get(year) ?? [];
    terms.push({ value, rank: (season && seasons.get(season.toLowerCase())) || 0 });
    years.set(year, terms);
  }
  return {
    years: [...years].sort(([a], [b]) => Number(b) - Number(a)).map(([year, terms]) => ({
      year,
      terms: terms.sort((a, b) => b.rank - a.rank || natural.compare(a.value, b.value)).map(term => term.value),
    })),
    other: other.sort(natural.compare),
  };
}

export function chapterRelativePath(path) {
  return String(path).replaceAll('\\', '/').replace(/^\/+/, '')
    .replace(/^(?:hub\/)?src\/content\/(?:research|notes|projects)\/[^/]+\/files\//, '');
}

export function chapterIdentity(courseId, path) {
  return `note:${courseId}/files/${chapterRelativePath(path).replace(/\.mdx?$/i, '')}`;
}

export function chapterURL(courseId, path) {
  return `/notes/${encodeURIComponent(courseId)}/files/${chapterRelativePath(path).replace(/\.mdx?$/i, '').split('/').map(encodeURIComponent).join('/')}/`;
}

// Shared by the public reader and Owner chapter manager. Titles never identify a chapter.
export function getCourseChapters(courseId, documents, declaredDocuments = []) {
  const declared = new Map(declaredDocuments.map((item, index) => [chapterRelativePath(item.path), { ...item, index }]));
  return documents.filter(document => document.parentId === courseId || (document.kind === 'notes' && document.slug === courseId)).map(document => {
    const relativePath = chapterRelativePath(document.path), metadata = document.module?.frontmatter || document.metadata || {}, item = declared.get(relativePath);
    const order = Number.isFinite(metadata.order) ? metadata.order : Number.isFinite(item?.order) ? item.order : item?.index;
    return { id: chapterIdentity(courseId, relativePath), title: metadata.title || item?.title || relativePath.replace(/\.mdx?$/i, ''), path: document.path, relativePath, url: chapterURL(courseId, relativePath), order, explicitOrder: Number.isFinite(metadata.order) || Number.isFinite(item?.order), description: metadata.description || '', date: metadata.date, updated: metadata.updated, tags: metadata.tags || [], declaredIndex: item?.index ?? Infinity };
  }).sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || Number(b.explicitOrder) - Number(a.explicitOrder) || a.declaredIndex - b.declaredIndex || natural.compare(a.relativePath, b.relativePath));
}

export function getChapterNeighbors(chapters, activePath) {
  const index = chapters.findIndex(chapter => chapter.path === activePath || chapter.relativePath === chapterRelativePath(activePath) || chapter.id === activePath);
  return { previous: index > 0 ? chapters[index - 1] : undefined, next: index >= 0 ? chapters[index + 1] : undefined, index, total: chapters.length };
}

/** @typedef {{kind: 'chapter', chapter: {id:string, title:string, relativePath:string, url:string}}} ChapterLeaf */
/** @typedef {{kind: 'folder', name: string, path: string, children: Array<ChapterLeaf|ChapterFolder>, open: boolean}} ChapterFolder */

/**
 * Preserve the ordered chapters inside each real source folder. A folder's
 * position is determined by its first chapter and only the active branch opens.
 * @param {ChapterLeaf['chapter'][]} chapters
 * @param {string} [activeID]
 * @returns {Array<ChapterLeaf|ChapterFolder>}
 */
export function buildChapterTree(chapters, activeID) {
  /** @type {Array<ChapterLeaf|ChapterFolder>} */
  const roots = [];
  /** @type {Map<string, ChapterFolder>} */
  const folders = new Map();
  for (const chapter of chapters) {
    const ancestors = chapter.relativePath.split('/').slice(0, -1);
    let branch = roots;
    let path = '';
    for (const name of ancestors) {
      path = path ? `${path}/${name}` : name;
      let folder = folders.get(path);
      if (!folder) {
        folder = { kind: 'folder', name, path, children: [], open: false };
        folders.set(path, folder);
        branch.push(folder);
      }
      if (chapter.id === activeID) folder.open = true;
      branch = folder.children;
    }
    branch.push({ kind: 'chapter', chapter });
  }
  return roots;
}
