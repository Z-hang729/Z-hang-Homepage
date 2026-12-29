import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, unlink, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {stringify} from 'yaml';
import {normalizeFileMetadata} from '../src/lib/files.mjs';

const root = path.resolve(import.meta.dirname, '..');
const artifacts = path.join(root, '.local');
await mkdir(artifacts, {recursive: true});
const fixture = await mkdtemp(path.join(artifacts, 'publication-qa-'));
const modules = path.join(fixture, 'node_modules');
const base = '/publication-qa';
const visible = 'visibilityqa-public';
const example = 'visibilityqa-example';
const unlisted = 'visibilityqa-unlisted';
const draft = 'visibilityqa-draft';
const privateSlug = 'visibilityqa-private';
const archived = 'visibilityqa-archived';
const hiddenChapter = 'visibilityqa-chapter-draft';
const hiddenLog = 'visibilityqa-log-draft';
const unlistedChapter = 'visibilityqa-chapter-unlisted';
const unlistedLog = 'visibilityqa-log-unlisted';
const day = '2026-10-03';

async function put(name, data) {
  const file = path.join(fixture, 'src/content', name);
  await mkdir(path.dirname(file), {recursive: true});
  await writeFile(file, `---\n${stringify(data.metadata)}---\n\n${data.body}\n`, 'utf8');
}

const record = (slug, fields = {}, body = 'Synthetic publication fixture.') => ({
  metadata: {title: slug, description: slug + ' summary', date: day, updated: day, tags: [slug], ...fields},
  body,
});
const note = {course: 'Synthetic course', semester: '2026 Fall', category: 'Physics'};
const research = {status: 'Planning'};
const hidden = {publicationStatus: 'draft'};
const direct = {publicationStatus: 'published', visibility: 'unlisted'};
const publicNote = (slug) => `/notes/${slug}/`;
const publicResearch = (slug) => `/research/${slug}/`;
const chapterURL = slug => publicNote(visible) + `files/${slug}/`;
const logURL = slug => publicResearch(visible) + `logs/${slug}/`;

const forbidden = [draft, privateSlug, archived, hiddenChapter, hiddenLog];
const unlistedOnly = [unlisted, unlistedChapter, unlistedLog];
const fileCases = [
  ['draft', { draft: true }, false], ['archived', { publicationStatus: 'archived' }, false],
  ['derivative', { isDerivative: true }, false], ['example', { demo: true }, true],
  ['unlisted', { visibility: 'unlisted' }, true], ['child', { parentFileId: 'source' }, true],
  ['derived', { derivativeOf: 'source' }, true],
];
const routeIndex = route => path.join(fixture, 'dist', route.slice(1), 'index.html');

try {
  for (const name of ['astro.config.mjs', 'package.json', 'tsconfig.json', 'scripts', 'src', 'public']) {
    await cp(path.join(root, name), path.join(fixture, name), {recursive: true});
  }
  await symlink(path.join(root, 'node_modules'), modules, process.platform === 'win32' ? 'junction' : 'dir');

  for (const [kind, flags, directOnly] of fileCases) {
    const id = 'visibilityqa-file-' + kind;
    const metadata = normalizeFileMetadata({id, name: id + '.txt', storageProvider: 'external-url',
      downloadUrl: 'https://example.org/' + id, uploadedAt: day, updatedAt: day, size: 4});
    await writeFile(path.join(fixture, 'src/data/files', id + '.json'), JSON.stringify({...metadata, ...flags}));
    (directOnly ? unlistedOnly : forbidden).push(id);
  }

  await put(`notes/${visible}/index.md`, record(visible, {...note, searchAliases: ['visibilityqapublicsearch'],
    documents: [{title: 'Hidden chapter marker', path: hiddenChapter + '.md', url: chapterURL(hiddenChapter)}]},
  `[[note:${unlisted}]]\n\n[Draft chapter](${chapterURL(hiddenChapter)})\n\n[Ordinary related note](${publicNote(unlisted)})\n\n` +
  fileCases.map(([kind]) => `[[file:visibilityqa-file-${kind}]]`).join('\n\n')));
  await put(`notes/${draft}/index.md`, record(draft, {...note, ...hidden, searchAliases: ['visibilityqadraftsearch']}));
  await put(`notes/${example}/index.md`, record(example, {...note, demo: true, tags: [visible]}));
  await put(`notes/${unlisted}/index.md`, record(unlisted, {...note, ...direct, searchAliases: ['visibilityqaunlistedsearch']}));
  await put(`notes/${unlisted}/files/child.md`, record('Unlisted inherited chapter'));
  await put(`notes/${draft}/files/child.md`, record('Unpublished inherited chapter'));
  await put(`notes/${visible}/files/${hiddenChapter}.md`, record(hiddenChapter, hidden));
  await put(`notes/${visible}/files/${unlistedChapter}.md`, record(unlistedChapter, direct));
  await put(`projects/${privateSlug}/index.mdx`, record(privateSlug, {status: 'Planning', visibility: 'private'}));
  await put(`research/${visible}/index.md`, record(visible, {...research, relatedNotes: [`note:${unlisted}`, `note:${draft}`]}));
  await put(`research/${unlisted}/index.md`, record(unlisted, {...research, ...direct}));
  await put(`research/${draft}/index.md`, record(draft, {...research, ...hidden}));
  await put(`research/${archived}/index.md`, record(archived, {...research, publicationStatus: 'archived'}));
  await put(`logs/${visible}/observation.md`, record('visibilityqa-public-observation', {project: visible}));
  await put(`logs/${visible}/${hiddenLog}.md`, record(hiddenLog, {...hidden, project: visible}));
  await put(`logs/${visible}/${unlistedLog}.md`, record(unlistedLog, {...direct, project: visible}));
  await put(`logs/${unlisted}/child.md`, record('Unlisted inherited log', {project: unlisted}));
  await put(`logs/${draft}/child.md`, record('Unpublished inherited log', {project: draft}));
  await put('publications/visible.md', record('visibilityqa-scholarly-public', {type: 'Paper', authors: ['Synthetic author']}));
  await put('publications/hidden.md', record('visibilityqa-scholarly-hidden', {type: 'Paper', authors: ['Synthetic author'], ...hidden}));

  const npm = process.env.npm_execpath;
  assert.ok(npm, 'Run via npm run test:publication');
  const run = spawnSync(process.execPath, [npm, 'run', 'build'], {
    cwd: fixture, encoding: 'utf8', timeout: 300000, maxBuffer: 8 * 1024 * 1024,
    env: {...process.env, SITE_URL: 'https://publication-qa.example', SITE_BASE_PATH: base,
      REPO_URL: '', PUBLIC_OWNER_BACKEND_URL: '', ASTRO_TELEMETRY_DISABLED: '1'},
  });
  assert.equal(run.status, 0, [run.error?.message, run.stdout, run.stderr].filter(Boolean).join('\n'));
  const toRead = async name => readFile(path.join(fixture, 'dist', name), 'utf8');
  for (const [kind, , directOnly] of fileCases) {
    const page = toRead('files/visibilityqa-file-' + kind + '/index.html');
    if (directOnly) assert.match(await page, /data-pagefind-ignore="all"/, kind);
    else await assert.rejects(page, {code: 'ENOENT'}, kind);
  }

  for (const route of [publicNote(draft), publicNote(draft) + 'files/child/', publicResearch(draft),
    publicResearch(draft) + 'logs/child/', publicResearch(draft) + 'workspace/', publicResearch(draft) + 'plan/',
    `/projects/${privateSlug}/`, publicResearch(archived), chapterURL(hiddenChapter), logURL(hiddenLog)]) {
    await assert.rejects(readFile(routeIndex(route)), {code: 'ENOENT'}, route);
  }
  for (const route of [publicNote(unlisted), publicResearch(unlisted), publicNote(unlisted) + 'files/child/',
    publicResearch(unlisted) + 'logs/child/', chapterURL(unlistedChapter), logURL(unlistedLog)]) {
    const page = await readFile(routeIndex(route), 'utf8');
    assert.match(page, /<meta name="robots" content="noindex, nofollow"/, route);
    assert.match(page, /data-pagefind-ignore="all"/, route);
    assert.doesNotMatch(page, /data-pagefind-body/, route);
    if (route.includes('/logs/')) {
      const records = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
      assert.ok(records.every(record => record['@type'] !== 'Article'), 'Unlisted logs must omit Article metadata');
    }
  }

  const allHTML = await readdir(path.join(fixture, 'dist'), {recursive: true});
  const discoveryOutputs = [
    ...allHTML.filter(name => name.endsWith('.html') && !unlistedOnly.some(marker => name.includes(marker))),
    'sitemap.xml', 'rss.xml', 'calendar.ics', 'knowledge.json', `research/${visible}/export.json`,
  ];
  for (const name of discoveryOutputs) {
    const value = await toRead(name);
    for (const marker of [...forbidden, ...unlistedOnly, 'visibilityqa-scholarly-hidden']) {
      assert.ok(!value.includes(marker), `${marker} unexpectedly present in ${name}`);
    }
  }
  assert.match(await toRead('publications/index.html'), /visibilityqa-scholarly-public/);
  // Check the actual generated HTML before any browser scripts run. The two public
  // notes share a tag, but only one belongs in the default list or reading order.
  const archive = await toRead('notes/index.html');
  const cards = archive.match(/<article\b[^>]*\bdata-card\b[^>]*>/g) || [];
  const cardFor = slug => cards.find(card => card.includes(`data-owner-slug="${slug}"`));
  assert.match(cardFor(visible), /data-archive-demo="false"/);
  assert.doesNotMatch(cardFor(visible), /\shidden\b/);
  assert.match(cardFor(example), /data-archive-demo="true"/);
  assert.match(cardFor(example), /\shidden\b/);
  const sampleCount = cards.filter(card => card.includes('data-archive-demo="true"')).length;
  assert.ok(archive.includes(`data-published-count="${cards.length - sampleCount}"`));
  assert.ok(archive.includes(`data-example-count="${sampleCount}"`));
  assert.ok(!(await toRead(`notes/${visible}/index.html`)).includes(publicNote(example)));
  assert.match(await toRead(`notes/${example}/index.html`), /class="demo-notice"/);
  for (const route of [publicNote(visible), publicResearch(visible), logURL('observation')]) {
    assert.match(await readFile(routeIndex(route), 'utf8'), /data-pagefind-body/);
  }
  const observation = await readFile(routeIndex(logURL('observation')), 'utf8');
  const metadata = [...observation.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(match => JSON.parse(match[1])).find(record => record['@type'] === 'Article');
  assert.equal(metadata?.headline, 'visibilityqa-public-observation');
  assert.equal(new URL(metadata.url).pathname, base + logURL('observation'));
  assert.match(await toRead('calendar.ics'), /visibilityqa-public-observation/);
  assert.match(await toRead('rss.xml'), /visibilityqa-public-observation/);
  const fragments = path.join(fixture, 'dist/pagefind/fragment');
  const searchRecords = new Map();
  let publicAliasFound = false;
  for (const file of await readdir(fragments)) {
    const fragment = gunzipSync(await readFile(path.join(fragments, file))).toString('utf8');
    const record = JSON.parse(fragment.slice(fragment.indexOf('{')));
    searchRecords.set(record.url, record.meta);
    publicAliasFound ||= fragment.includes('visibilityqapublicsearch');
    for (const marker of [...unlistedOnly, ...forbidden, 'visibilityqaunlistedsearch', 'visibilityqadraftsearch']) {
      assert.ok(!fragment.includes(marker), `${marker} unexpectedly present in Pagefind`);
    }
  }
  assert.ok(publicAliasFound, 'Pagefind still indexes the public search alias');
  assert.equal(searchRecords.get(publicNote(visible))?.title, visible);
  assert.notEqual(searchRecords.get(publicNote(visible))?.catalog, 'Demo');
  assert.equal(searchRecords.get(publicNote(example))?.catalog, 'Demo');
  for (const path of ['/admin/', '/owner/', '/owner/publications/']) assert.ok(!searchRecords.has(path), path);
  const searchPage = await toRead('search/index.html');
  assert.equal((searchPage.match(/id="global-search"/g) || []).length, 1);
  assert.doesNotMatch(searchPage, /id="search-dialog"|npm run (?:build|preview)/);
  assert.match(searchPage, /data-search-routes/);
  console.log(`Publication fixture passed: ${discoveryOutputs.length} discovery outputs plus Pagefind. Direct routes, noindex and inherited restrictions checked.`);
} finally {
  await unlink(modules).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (path.dirname(fixture) === artifacts && path.basename(fixture).startsWith('publication-qa-')) {
    await rm(fixture, {recursive: true, force: true});
  }
}
