import {contentID} from './knowledge.mjs';
import {isPublishedActivitySource} from './activity.mjs';
import {fileRelations, stableFilePath} from './files.mjs';
import {compareFiles, libraryCourseShortcut} from '../file-preview/library-model.mjs';
import {publicEntry, researchCalendar} from './research-platform.mjs';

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

// Studio uses the public collections for routes and the source metadata for
// flags (notably demo, draft and derivativeOf) lost during file normalization.
export function publicStudioSnapshot({research, notes, projects, logs, files, sources}) {
  const roots = new Map(sources.filter(node => !node.parent && isPublishedActivitySource(node, {includeDemo: true}))
    .map(node => [node.id, node]));
  const published = (kind, entries) => entries.filter(entry =>
    publicEntry(entry) && isPublishedActivitySource(roots.get(`${kind}:${entry.id}`)));
  const studies = published('research', research);
  const publicNotes = published('note', notes);
  const courses = publicNotes.map(note => roots.get(`note:${note.id}`)).filter(node => node.metadata.course);
  const courseById = new Map(courses.map(course => [course.id, course]));
  const isOriginal = file => !file.isFolderBundle && !file.isDerivative && !file.derivativeOf && !file.parentFileId;
  const originals = files.filter(file => {
    const source = roots.get(`file:${file.id}`);
    return file.visibility === 'public' && publicEntry(file) && isPublishedActivitySource(source)
      && isOriginal(file) && isOriginal(source.metadata);
  }).sort((a, b) => compareFiles(a, b));
  const shortcut = libraryCourseShortcut(originals, [...courses, ...originals.map(file => roots.get(`file:${file.id}`))]);
  // Follow the same ordered relation as the library, even for identical course titles.
  const course = shortcut
    ? fileRelations(shortcut.file, 'notes').map(id => courseById.get(`note:${id}`)).find(Boolean)
    : courses[0];
  const events = researchCalendar({research: studies, notes: publicNotes, projects: published('project', projects), logs});
  const examples = [...roots.values()].filter(node =>
    ['note', 'research', 'project'].includes(node.type) && node.metadata.demo === true);
  return {
    course: course && {title: course.title, path: course.path},
    handout: shortcut && course && {title: shortcut.file.displayName, path: stableFilePath(shortcut.file.id)},
    courses: courses.length,
    research: studies.length,
    tasks: studies.reduce((sum, entry) => sum + (Array.isArray(entry.data.tasks) ? entry.data.tasks.length : 0), 0),
    originals: originals.length,
    events: events.length,
    examples: examples.length,
  };
}

/** @param {Array<{findings: unknown[]}>} reports */
export function researchHealthNotice(reports) {
  if (!reports.length) return {
    title: 'No public research records to assess',
    detail: 'Checks will begin when a research record is published. Teaching examples are excluded.',
  };
  if (reports.some(report => report.findings.length)) return null;
  return {
    title: 'Nothing requires attention.',
    detail: 'No overdue tasks, stale active records or missing experiment outputs were detected in the current public records.',
  };
}
