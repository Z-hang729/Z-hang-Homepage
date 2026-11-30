import { contentPublicationState } from './content-publication.mjs';
import { assertSlug, parseYAML, validDate, validateMetadata } from './owner/policy.mjs';

const logMetadataFields = [
  'description', 'summary', 'updated', 'status', 'kind', 'demo', 'attachments',
  'relatedNotes', 'relatedProjects', 'relatedFiles', 'relatedFigures',
  'relatedReferences', 'relatedPackages', 'relatedResearch', 'relatedLogs', 'relations',
];

export function isResearchLogSource(filePath) {
  return /^logs\/.+\.mdx?$/i.test(filePath);
}

function readMetadata(text) {
  const opening = /^---[ \t]*\r?\n/.exec(text);
  if (!opening) return { metadata: {}, body: text };
  const remainder = text.slice(opening[0].length);
  const closing = /^---[ \t]*(?:\r?\n|$)/m.exec(remainder);
  if (!closing) throw new Error('Unclosed YAML frontmatter.');
  const yaml = remainder.slice(0, closing.index);
  const metadata = yaml.trim() ? parseYAML(yaml) : {};
  if (!metadata || typeof metadata !== 'object' || Object.getPrototypeOf(metadata) !== Object.prototype) {
    throw new Error('YAML frontmatter must be a mapping.');
  }
  return { metadata, body: remainder.slice(closing.index + closing[0].length) };
}

function logSlug(stem) {
  const canonical = stem.normalize('NFKC').trim().toLowerCase();
  const slug = canonical.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const hasNonAsciiText = /[\p{L}\p{N}]/u.test(canonical.replace(/[a-z0-9]/g, ''));
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(slug);
  if (slug && slug.length <= 72 && !hasNonAsciiText && !reserved) return slug;
  // Retain a stable identity for names whose letters and digits cannot all be used in a slug.
  let hash = 0x811c9dc5;
  for (const character of canonical) hash = Math.imul(hash ^ character.codePointAt(0), 0x01000193);
  const suffix = (hash >>> 0).toString(36);
  const prefix = slug.slice(0, 71 - suffix.length).replace(/-+$/g, '') || 'log';
  return `${prefix}-${suffix}`;
}

/** Classify Markdown within the source project's logs directory. */
export function parseResearchLog(filePath, text, { project, fallbackTags = [] }) {
  if (!isResearchLogSource(filePath)) return null;
  try {
    const { metadata, body } = readMetadata(text.replace(/^\uFEFF/, ''));
    // Import retains original downloads. An unlisted route cannot protect those public bytes.
    if (contentPublicationState(metadata) !== 'public') return { kind: 'omit' };

    const stem = filePath.slice(filePath.lastIndexOf('/') + 1).replace(/\.mdx?$/i, '');
    const filenameDate = /^(\d{4}-\d{2}-\d{2})(?=$|[-_ ])/.exec(stem)?.[1];
    const hasMetadataDate = Object.hasOwn(metadata, 'date');
    if (!hasMetadataDate && !filenameDate) return null;
    const date = hasMetadataDate ? metadata.date : filenameDate;
    if (!validDate(date) || (filenameDate && !validDate(filenameDate))) {
      throw new Error('Log date must be a valid YYYY-MM-DD calendar date.');
    }
    if (filenameDate && date !== filenameDate) {
      throw new Error('Log frontmatter date must match the date in its filename.');
    }

    const slug = logSlug(stem);
    const heading = /^ {0,3}#[ \t]+([^\r\n]*)/m.exec(body)?.[1]?.replace(/[ \t]+#+[ \t]*$/, '').trim();
    const data = {
      title: metadata.title ?? (heading || stem),
      project,
      date,
      tags: metadata.tags === undefined ? fallbackTags : metadata.tags,
    };
    for (const key of logMetadataFields) {
      if (Object.hasOwn(metadata, key)) data[key] = metadata[key];
    }
    if (data.description !== undefined && typeof data.description !== 'string') {
      throw new Error('Log description must be text.');
    }
    assertSlug(slug);
    validateMetadata(data, { log: true });
    if (data.attachments?.some(item => item.type !== undefined && typeof item.type !== 'string')) {
      throw new Error('Log attachment types must be text.');
    }
    if (data.relations?.some(item => typeof item.target !== 'string' || (item.type !== undefined && !item.type))) {
      throw new Error('Log relations need a text target and a supported optional type.');
    }
    return { kind: 'log', slug, data, body };
  } catch (error) {
    throw new Error(`${filePath}: ${error.message}`, { cause: error });
  }
}
