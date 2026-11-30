import {deriveActivity, isPublishedActivitySource} from './activity.mjs';
import {logIdentity, logPath, researchLogData} from './research.mjs';

/**
 * Keep collection ordering while screening against source metadata, including
 * visibility fields that the Astro collection schemas do not return.
 * @template {{id: string, data: {featured?: boolean}}} T
 * @param {T[]} entries
 * @param {'research'|'note'|'project'} kind
 * @param {Map<string, any>} sources
 */
export function selectHomepageEntries(entries, kind, sources, {featured = false, limit = 3} = {}) {
  const published = [];
  const examples = [];
  let hasPublished = false;
  for (const entry of entries) {
    const source = sources.get(`${kind}:${entry.id}`);
    if (!isPublishedActivitySource(source, {includeDemo: true})) continue;
    const demo = source.metadata?.demo === true;
    if (!demo) hasPublished = true;
    if (featured && !entry.data.featured) continue;
    (demo ? examples : published).push(entry);
  }
  return {published: published.slice(0, limit), examples: hasPublished ? [] : examples.slice(0, limit)};
}

/** @param {Array<{id: string, data: Record<string, any>}>} logs @param {Map<string, any>} sources */
export function selectHomepageLogs(logs, sources, limit = 3) {
  const published = [];
  const examples = [];
  for (const entry of logs) {
    const log = researchLogData(entry);
    const source = sources.get(`log:${logIdentity(entry)}`);
    const project = sources.get(`research:${log.project}`);
    if (!isPublishedActivitySource(source, {includeDemo: true})
      || !isPublishedActivitySource(project, {includeDemo: true})
      || source.parent !== project.id) continue;
    const demo = source.metadata?.demo === true || project.metadata?.demo === true;
    const item = {title: log.title, project: project.title, date: log.date, path: logPath(entry)};
    (demo ? examples : published).push(item);
  }
  return {published: published.slice(0, limit), examples: published.length ? [] : examples.slice(0, limit)};
}

/** Use the same publication boundary and durable source URLs as Activity. */
export function publicFeedItems(nodes, limit = 50) {
  const sources = new Map(nodes.map(node => [node.id, node]));
  return deriveActivity(nodes)
    .filter(event => ['note', 'chapter', 'log'].includes(event.sourceType))
    .slice(0, limit)
    .map(event => {
      const parent = event.sourceType === 'log' ? sources.get(sources.get(event.sourceId)?.parent) : undefined;
      return {
        title: parent ? `${parent.title}: ${event.title}` : event.title,
        date: event.date,
        description: event.summary,
        path: event.path,
      };
    });
}
