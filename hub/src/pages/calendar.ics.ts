import type { APIRoute } from 'astro';
import { getPublicEntries, getPublicLogs } from '../lib/content';
import { calendarToICS, researchCalendar } from '../lib/research-platform.mjs';

export const GET: APIRoute = async () => {
  const [research, notes, projects, logs] = await Promise.all([getPublicEntries('research'), getPublicEntries('notes'), getPublicEntries('projects'), getPublicLogs()]);
  const body = calendarToICS(researchCalendar({ research, notes, projects, logs }));
  return new Response(body, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="academic-calendar.ics"' } });
};
