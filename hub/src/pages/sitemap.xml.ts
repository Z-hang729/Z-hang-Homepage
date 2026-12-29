import type { APIRoute } from 'astro';
import { allEntries, entryPath, escapeXML, getDocuments, getPublicLogs, tagSlug } from '../lib/content';
import { latestPublicationDay } from '../lib/discovery-metadata.mjs';
import { url } from '../lib/site';
import {getFiles} from '../lib/file-records';
import {stableFilePath} from '../lib/files.mjs';
import {logPath} from '../lib/research.mjs';
import {readAcademicRecords} from '../lib/academic-records.mjs';
export const GET: APIRoute = async ({ site }) => {
  if (!site) throw new Error('SITE_URL is required to generate the sitemap.');
  const [entries, logs] = await Promise.all([allEntries(), getPublicLogs()]);
  const staticPaths = ['/', '/research/', '/notes/', '/projects/', '/about/', '/cv/', '/publications/', '/search/', '/tags/', '/changelog/','/academic/','/figures/','/references/','/activity/','/packages/','/knowledge/', '/research-studio/', '/calendar/', '/export/', '/workflow/', '/notebook/', '/datasets/', '/experiments/', '/provenance/', '/research/health/'];
  const tags = [...new Set(entries.flatMap((entry) => entry.data.tags.map(tagSlug)))].map((tag) => `/tags/${tag}/`);
  const pages = new Map<string, string | undefined>();
  for (const path of [...staticPaths, '/files/', ...tags]) pages.set(path, undefined);
  for (const entry of entries) {
    pages.set(entryPath(entry), latestPublicationDay(entry.data.updated, entry.data.date));
    if (entry.collection === 'research') {
      pages.set(`/research/${entry.id}/workspace/`, latestPublicationDay(entry.data.updated));
      pages.set(`/research/${entry.id}/plan/`, latestPublicationDay(entry.data.updated));
    }
  }
  for (const kind of ['research', 'notes', 'projects'] as const) {
    for (const document of getDocuments(kind)) {
      const { updated, date } = document.module.frontmatter;
      pages.set(`/${kind}/${document.slug}/`, latestPublicationDay(updated, date));
    }
  }
  for (const kind of ['figures', 'references', 'packages']) {
    for (const record of readAcademicRecords(kind)) {
      pages.set(`/${kind}/${record.id.split(':')[1]}/`, latestPublicationDay(record.updated, record.date));
    }
  }
  for (const file of getFiles()) {
    if (!file.isFolderBundle) pages.set(stableFilePath(file.id), latestPublicationDay(file.updatedAt, file.uploadedAt));
  }
  for (const log of logs) {
    const dates = [log.data.updated, log.data.date];
    pages.set(logPath(log), latestPublicationDay(...dates));
    // Logs render inline on the project page. A newer public log can therefore
    // be the most recent significant change to that page.
    const project = `/research/${log.data.project}/`;
    if (pages.has(project)) pages.set(project, latestPublicationDay(pages.get(project), ...dates));
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...pages].map(([path, day]) => `<url><loc>${escapeXML(new URL(url(path), site).href)}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}</url>`).join('')}</urlset>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
