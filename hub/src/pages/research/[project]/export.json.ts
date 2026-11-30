import type { APIRoute, GetStaticPaths } from 'astro';
import { contentRouteState, getPublicEntries } from '../../../lib/content';
import { exportResearchPackage, publicEntry } from '../../../lib/research-platform.mjs';

export const getStaticPaths: GetStaticPaths = async () => (await getPublicEntries('research')).filter(publicEntry).map(entry => ({ params: { project: entry.id }, props: { entry } }));
export const GET: APIRoute = ({ props }) => {
  const body = exportResearchPackage(props.entry, {
    base: import.meta.env.BASE_URL,
    isDiscoverable: (id: string) => contentRouteState(id) === 'public',
  }).json;
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="research-manifest.json"' } });
};
