import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {latestPublicationDay, publicationDay, serializeStructuredData} from '../src/lib/discovery-metadata.mjs';

const source=async path=>readFile(new URL(`../${path}`,import.meta.url),'utf8');

test('BaseLayout keeps the Person identity schema and accepts page-specific structured data',async()=>{
  const layout=await source('src/layouts/BaseLayout.astro');
  assert.match(layout,/['"]@type['"]:\s*['"]Person['"]/);
  assert.match(layout,/structuredData\?:\s*Record/);
  assert.match(layout,/application\/ld\+json/);
});

test('structured data safely preserves literal strings inside a raw-text script element', () => {
  const input = {name: 'A < B & C > D', description: 'Literal </script> and line separators \u2028\u2029'};
  const output = serializeStructuredData(input);
  assert.doesNotMatch(output, /[<>&\u2028\u2029]/);
  assert.deepEqual(JSON.parse(output), input);
});

test('sitemap dates are derived from valid authored day or datetime values', () => {
  assert.equal(publicationDay('2026-02-29'), undefined);
  assert.equal(publicationDay('2026-02-30T13:00:00Z'), undefined);
  assert.equal(publicationDay('2026-02-28 also prose'), undefined);
  assert.equal(publicationDay('2026-10-06T23:45:00-04:00'), '2026-10-06');
  assert.equal(latestPublicationDay('2026-10-06', new Date('2026-10-07T00:00:00Z'), 'invalid'), '2026-10-07');
  assert.equal(latestPublicationDay('unrecorded', undefined), undefined);
});

test('research and project Article pages expose source metadata as schema.org records',async()=>{
  const article=await source('src/components/Article.astro');
  assert.match(article,/schemaType\s*=\s*entry\.collection\s*===\s*'research'\s*\?\s*'ResearchProject'/);
  assert.match(article,/entry\.collection\s*===\s*'projects'\s*\?\s*'CreativeWork'/);
  assert.match(article,/structuredData=\{structuredData\}/);
});

test('references and packages emit scholarly metadata without inventing records',async()=>{
  const reference=await source('src/pages/references/[slug].astro');
  const packagePage=await source('src/components/ResearchPackageDetail.astro');
  assert.match(reference,/ScholarlyArticle/);
  assert.match(reference,/record\.doi/);
  assert.match(packagePage,/['"]@type['"]:\s*['"]Dataset['"]/);
  assert.match(packagePage,/entry\.version/);
  assert.match(packagePage,/structuredData=\{packageSchema\}/);
});

