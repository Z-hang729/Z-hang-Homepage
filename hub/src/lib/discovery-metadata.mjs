/** Serialize JSON for the raw text of an HTML script element. */
export function serializeStructuredData(record) {
  return JSON.stringify(record).replace(/[<>&\u2028\u2029]/g, character =>
    '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** @param {unknown} value @returns {string|undefined} */
export function publicationDay(value) {
  if (value instanceof Date) return Number.isFinite(+value) ? value.toISOString().slice(0, 10) : undefined;
  if (typeof value !== 'string') return;
  const match = value.match(/^(\d{4}-\d{2}-\d{2})(?:T\S+)?$/);
  if (!match || !Number.isFinite(Date.parse(value))) return;
  const day = new Date(match[1] + 'T00:00:00Z');
  if (Number.isFinite(+day) && day.toISOString().slice(0, 10) === match[1]) return match[1];
}

/** Use the latest recorded date. Unstamped pages need no lastmod value. */
export function latestPublicationDay(...values) {
  return values.map(publicationDay).filter(Boolean).sort().at(-1);
}
