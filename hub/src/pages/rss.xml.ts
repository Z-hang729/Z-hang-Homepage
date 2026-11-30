import type { APIRoute } from 'astro';
import { escapeXML } from '../lib/content';
import { publicFeedItems } from '../lib/public-discovery.mjs';
import { profile, url } from '../lib/site';
import { readKnowledgeNodes } from '../../scripts/knowledge-source.mjs';
export const GET: APIRoute = ({ site }) => {
  if (!site) throw new Error('SITE_URL is required to generate RSS.');
  const absolute = (path: string) => new URL(url(path), site).href;
  const records = publicFeedItems(readKnowledgeNodes());
  const items = records.map(item => {
    const href = escapeXML(absolute(item.path));
    const date = new Date(`${item.date}T00:00:00Z`).toUTCString();
    return `<item><title>${escapeXML(item.title)}</title><link>${href}</link><guid isPermaLink="true">${href}</guid><description>${escapeXML(item.description)}</description><pubDate>${date}</pubDate></item>`;
  });
  const updated = records[0]?.date;
  const lastBuild = updated ? `<lastBuildDate>${new Date(`${updated}T00:00:00Z`).toUTCString()}</lastBuildDate>` : '';
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${escapeXML(profile.displayName || 'Z-hang')} — Academic archive</title><link>${escapeXML(absolute('/'))}</link><description>Research updates and course notes.</description><language>en</language>${lastBuild}<atom:link href="${escapeXML(absolute('/rss.xml'))}" rel="self" type="application/rss+xml"/>${items.join('')}</channel></rss>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
