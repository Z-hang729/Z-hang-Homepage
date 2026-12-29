import { getCollection, type CollectionEntry } from 'astro:content';
import { readKnowledgeNodes } from '../../scripts/knowledge-source.mjs';
import { contentPublicationState, fileDiscoveryState } from './content-publication.mjs';
import { knowledgePublicationIndex } from './knowledge.mjs';
import { logIdentity } from './research.mjs';

export type ContentKind = 'research' | 'notes' | 'projects';
export type HubEntry = CollectionEntry<ContentKind>;
export type Heading = { depth: number; slug: string; text: string };
type PublicationState = ReturnType<typeof contentPublicationState>;
const contentTypes = { research: 'research', notes: 'note', projects: 'project' } as const;

function normalizedRoute(href: string) {
  if (!href.startsWith('/') || href.startsWith('//')) return undefined;
  try {
    const path = decodeURIComponent(new URL(href, 'https://content.invalid').pathname);
    const base = import.meta.env.BASE_URL.replace(/\/$/, '');
    const relative = base && path.startsWith(base + '/') ? path.slice(base.length) : path;
    return relative.replace(/\/index\.html$/, '/').replace(/\/+$/, '') || '/';
  } catch {
    return undefined;
  }
}

function readPublicationRegistry() {
  const nodes = readKnowledgeNodes();
  const byId = knowledgePublicationIndex(nodes);
  const byRoute = new Map<string, PublicationState>();
  for (const node of nodes) {
    if (node.type === 'file' && byId.get(node.id) === 'public') {
      const source: Record<string, unknown> = node.metadata;
      byId.set(node.id, source.isFolderBundle ? 'unlisted' : fileDiscoveryState(source));
    }
    const route = normalizedRoute(node.path);
    if (!route) continue;
    const state = byId.get(node.id) ?? 'hidden';
    // Ambiguous route declarations are not discoverable.
    byRoute.set(route, byRoute.has(route) ? 'hidden' : state);
  }
  return { byId, byRoute };
}

let registry: ReturnType<typeof readPublicationRegistry> | undefined;
function publicationRegistry() {
  if (import.meta.env.DEV) return readPublicationRegistry();
  return registry ??= readPublicationRegistry();
}

export function contentRouteState(pathOrId: string): PublicationState {
  const { byId, byRoute } = publicationRegistry();
  return byId.get(pathOrId) ?? byRoute.get(normalizedRoute(pathOrId) ?? '') ?? 'hidden';
}

/** Exclude known non-public records from generated links without dropping ordinary assets or external links. */
export function isDiscoverableContentLink(href: string) {
  if (/^https?:/i.test(href)) {
    try {
      const target = new URL(href);
      if (target.host !== new URL(process.env.SITE_URL || 'https://example.com').host) return true;
      href = target.pathname;
    } catch {
      return false;
    }
  }
  const route = normalizedRoute(href);
  if (!route) return true;
  const { byRoute } = publicationRegistry();
  if (byRoute.has(route)) return byRoute.get(route) === 'public';
  // Derived research pages serve a public project only and do not have their own source node.
  const study = route.match(/^\/research\/([^/]+)\/(?:workspace|plan|export\.(?:json|cff|bib))$/);
  return !study || byRoute.get(`/research/${study[1]}`) === 'public';
}

async function entriesWithVisibility<K extends ContentKind>(kind: K, direct: boolean) {
  const { byId } = publicationRegistry();
  return (await getCollection(kind)).filter(entry => {
    const state = byId.get(`${contentTypes[kind]}:${entry.id}`);
    return state === 'public' || (direct && state === 'unlisted');
  });
}

export function getPublicEntries<K extends ContentKind>(kind: K) {
  return entriesWithVisibility(kind, false);
}

export function getDirectEntries<K extends ContentKind>(kind: K) {
  return entriesWithVisibility(kind, true);
}

async function logsWithVisibility(direct: boolean) {
  const { byId } = publicationRegistry();
  return (await getCollection('logs')).filter(log => {
    const identity = logIdentity(log);
    const segments = identity.split('/');
    if (segments.length !== 2 || segments[0] !== log.data.project) return false;
    const state = byId.get(`log:${identity}`);
    return state === 'public' || (direct && state === 'unlisted');
  });
}

export const getPublicLogs = () => logsWithVisibility(false);
export const getDirectLogs = () => logsWithVisibility(true);
export const getPublications = () => getCollection('publications', ({ data }) => contentPublicationState(data) === 'public');

export function dateLabel(value: Date | string): string {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
export function readingMinutes(body = ''): number {
  const clean = body.replace(/<[^>]*>|```[\s\S]*?```/g, ' ');
  const chinese = (clean.match(/[\u3400-\u9fff]/g) || []).length;
  const words = clean.replace(/[\u3400-\u9fff]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 220 + chinese / 400));
}
export function tagSlug(tag: string): string { return tag.normalize('NFKC').toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, ''); }
export function entryPath(entry: Pick<HubEntry, 'collection' | 'id'>): string { return `/${entry.collection}/${entry.id}/`; }
export function sortLatest<T extends { data: { order?: number; updated?: Date | string; date: Date | string } }>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.data.order || 0) - (b.data.order || 0) || +new Date(b.data.updated || b.data.date) - +new Date(a.data.updated || a.data.date));
}
export async function allEntries(): Promise<HubEntry[]> {
  const [research, notes, projects] = await Promise.all([getPublicEntries('research'), getPublicEntries('notes'), getPublicEntries('projects')]);
  return sortLatest([...research, ...notes, ...projects]);
}
export function escapeXML(value: string): string { return value.replace(/[<>&"']/g, (character) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[character]!)); }

type DocumentModule = { default: any; frontmatter: Record<string, any>; getHeadings: () => Heading[];rawContent?:()=>string };
const documents = import.meta.glob<DocumentModule>('/src/content/{research,notes,projects}/**/files/**/*.{md,mdx}', { eager: true });
export function getDocuments(kind: ContentKind, { direct = false } = {}) {
  const { byId } = publicationRegistry();
  return Object.entries(documents).filter(([path]) => path.startsWith(`/src/content/${kind}/`)).flatMap(([path, module]) => {
    const relative = path.slice(`/src/content/${kind}/`.length).replace(/\.(md|mdx)$/, '');
    const state = byId.get(`${contentTypes[kind]}:${relative}`);
    if (state !== 'public' && !(direct && state === 'unlisted')) return [];
    return [{ slug: relative, parentId: relative.split('/files/')[0], module, path, state }];
  });
}
