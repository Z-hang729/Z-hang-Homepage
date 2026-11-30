import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import PDFDocument from 'pdfkit';
import YAML from 'yaml';
import { parseFrontmatter } from './validate-content.mjs';
import { stageFitsQuicklookFixture, assertBuiltFitsQuicklook } from './lib/fits-quicklook-fixture.mjs';

const root = path.resolve(import.meta.dirname, '..');
const keep = process.argv.slice(2).includes('--keep');
const npm = process.env.npm_execpath;
assert.ok(npm, 'Run via npm run test:archive-import');
await mkdir(path.join(root, '.local'), { recursive: true });
const artifacts = await realpath(path.join(root, '.local'));
const fixture = await mkdtemp(path.join(artifacts, 'archive-import-qa-'));
const site = path.join(fixture, 'site');
const modules = path.join(site, 'node_modules');
const base = '/archive-import-qa';
const origin = 'https://archive-import-qa.example';
const researchSlug = 'synthetic-solar-observation';
const noteSlug = 'synthetic-plasma-course';
const observationChapter = 'Analysis/序列 01.md';
const lectureChapter = 'Lecture Notes/Week 01/files/波动.md';
const homeworkChapter = 'Homework/Problem 01.mdx';
const importedLogs = [
  { path: 'logs/2026-10-06.md', slug: '2026-10-06', date: '2026-10-06', updated: '2026-10-06', title: 'Synthetic calibration setup' },
  { path: 'logs/Field notes/index.mdx', slug: 'index', date: '2026-10-07', updated: '2026-10-11', title: 'Synthetic alignment follow-up' },
];
const withheldLog = {
  path: 'logs/2026-10-08-withheld-draft.md', slug: '2026-10-08-withheld-draft', text: 'FixturePrivateLogMarker',
};

// The fixture's two-by-two RGB image has valid IHDR, IDAT and IEND checksums.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNgYPj/NS+A4cSd2SqxaQAn5wXZR3FYSQAAAABJRU5ErkJggg==', 'base64');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const encodePath = value => value.split('/').map(encodeURIComponent).join('/');
const assetURL = (kind, slug, filename) => `/uploads/${kind}/${slug}/${encodePath(filename)}`;
const chapterURL = (kind, slug, filename) => `/${kind}/${slug}/files/${encodePath(filename.replace(/\.mdx?$/, ''))}/`;
const logURL = slug => `/research/${researchSlug}/logs/${slug}/`;

async function syntheticPDF() {
  const pdf = new PDFDocument({ info: { Title: 'Synthetic archive import fixture' } });
  const chunks = [];
  const complete = new Promise((resolve, reject) => {
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });
  pdf.text('Synthetic archive import fixture');
  pdf.end();
  return complete;
}

function syntheticFITS() {
  const header = ['SIMPLE  =                    T', 'BITPIX  =                    8',
    'NAXIS   =                    2', 'NAXIS1  =                    2', 'NAXIS2  =                    2', 'END']
    .map(card => card.padEnd(80)).join('').padEnd(2880);
  const pixels = Buffer.alloc(2880);
  pixels.set([0, 25, 50, 75]);
  return Buffer.concat([Buffer.from(header), pixels]);
}

function run(args, { expectFailure = false } = {}) {
  const child = spawnSync(process.execPath, [npm, ...args], {
    cwd: site,
    encoding: 'utf8',
    timeout: 300000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, SITE_URL: origin, SITE_BASE_PATH: base,
      REPO_URL: '', PUBLIC_OWNER_BACKEND_URL: '', ASTRO_TELEMETRY_DISABLED: '1' },
  });
  const output = [child.error?.message, child.stdout, child.stderr].filter(Boolean).join('\n');
  if (expectFailure) assert.equal(child.status, 1, output);
  else assert.equal(child.status, 0, output);
  return output;
}

const dist = path.join(site, 'dist');
const readPage = route => readFile(path.join(dist, decodeURIComponent(route).slice(1), 'index.html'), 'utf8');

function assertAttribute(html, attribute, expected) {
  const values = Array.from(html.matchAll(new RegExp(`\\b${attribute}="([^"]*)"`, 'g')), match => match[1]);
  assert.ok(values.includes(expected), `Expected ${attribute}="${expected}"`);
}

function pageMetadata(html, type) {
  const nodes = Array.from(html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g),
    match => JSON.parse(match[1]));
  return nodes.find(node => node['@type'] === type);
}

async function importAndVerify({ kind, slug, title, source, files, flags, omitted = [], logs = [], withheld, cover, paper }) {
  for (const [filename, bytes] of Object.entries(files)) {
    const absolute = path.join(source, filename);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, bytes);
  }
  const args = ['run', `import:${kind}`, '--', source, '--title', title, '--date', '2026-10-03', '--yes', ...flags];
  const content = path.join(site, 'src', 'content', kind, slug);
  const uploads = path.join(site, 'public', 'uploads', kind, slug);
  const logDirectory = path.join(site, 'src', 'content', 'logs', slug);
  const preview = run([...args, '--dry-run']);
  assert.ok(preview.includes(`Preview for ${kind}/${slug}`));
  assert.ok(preview.includes('Overview source: README.md'));
  if (cover) assert.ok(preview.includes(`Cover: ${cover}`));
  if (paper) assert.ok(preview.includes(`Paper: ${paper}`));
  for (const filename of omitted) assert.ok(preview.includes(filename));
  for (const log of logs) assert.ok(preview.includes(logURL(log.slug)), 'Preview shows the canonical log route');
  if (withheld) assert.ok(!preview.includes(withheld.slug), 'Preview withholds draft identifiers');
  await assert.rejects(readdir(content), { code: 'ENOENT' });
  await assert.rejects(readdir(uploads), { code: 'ENOENT' });
  if (logs.length) {
    await assert.rejects(readdir(logDirectory), { code: 'ENOENT' });
    await mkdir(logDirectory, { recursive: true });
    const existingLog = path.join(logDirectory, logs[0].slug + '.md');
    const existingText = 'Already stored log.\n';
    await writeFile(existingLog, existingText, { flag: 'wx' });
    assert.match(run([...args, '--dry-run'], { expectFailure: true }), /Import target already exists/);
    assert.match(run(args, { expectFailure: true }), /Import target already exists/);
    assert.equal(await readFile(existingLog, 'utf8'), existingText);
    await assert.rejects(readdir(content), { code: 'ENOENT' });
    await assert.rejects(readdir(uploads), { code: 'ENOENT' });
    await unlink(existingLog);
    await rmdir(logDirectory);
  }

  assert.match(run(args), /Imported \d+ files into/);
  const indexBytes = await readFile(path.join(content, 'index.md'));
  assert.match(run(args, { expectFailure: true }), /Import target already exists/);
  assert.deepEqual(await readFile(path.join(content, 'index.md')), indexBytes);
  const { data } = parseFrontmatter(indexBytes.toString('utf8'));
  const manifest = YAML.parse(await readFile(path.join(content, 'metadata.yaml'), 'utf8'));
  assert.equal(manifest.slug, slug);
  assert.equal(data.title, title);
  assert.deepEqual(manifest.omitted.map(file => file.path), omitted);
  for (const log of logs) {
    const result = manifest.logs.find(item => item.path === log.path);
    assert.equal(result?.slug, log.slug);
    assert.equal(result?.url, logURL(log.slug));
    const { data: logData } = parseFrontmatter(await readFile(path.join(logDirectory, log.slug + '.md'), 'utf8'));
    assert.equal(logData.project, slug);
    assert.equal(logData.title, log.title);
    assert.equal(logData.date, log.date);
    assert.equal(logData.updated ?? logData.date, log.updated);
    assert.ok(logData.attachments.some(item => item.url === assetURL(kind, slug, log.path)));
    const ordinaryReadingCopy = path.join(content, 'files', log.path.replace(/\.mdx?$/, '.md'));
    await assert.rejects(readFile(ordinaryReadingCopy), { code: 'ENOENT' });
  }
  if (withheld) {
    assert.ok(!indexBytes.includes(withheld.slug));
    assert.ok(!JSON.stringify(manifest).includes(withheld.slug));
    await assert.rejects(readFile(path.join(logDirectory, withheld.slug + '.md')), { code: 'ENOENT' });
    await assert.rejects(readFile(path.join(content, 'files', withheld.path)), { code: 'ENOENT' });
  }
  if (cover) assert.equal(data.cover, assetURL(kind, slug, cover));
  if (paper) {
    const paperURL = assetURL(kind, slug, paper);
    assert.equal(data.paper, paperURL);
    assert.equal(manifest.paper, paperURL);
    assert.ok(data.attachments.some(link => link.url === paperURL && link.type === 'pdf'));
  }

  for (const [filename, bytes] of Object.entries(files)) {
    const expected = sha256(bytes);
    assert.equal(sha256(await readFile(path.join(source, filename))), expected, filename);
    if (omitted.includes(filename) || filename === withheld?.path) await assert.rejects(readFile(path.join(uploads, filename)), { code: 'ENOENT' });
    else assert.equal(sha256(await readFile(path.join(uploads, filename))), expected, filename);
  }
  return { data, manifest };
}

try {
  for (const name of ['astro.config.mjs', 'package.json', 'tsconfig.json', 'scripts', 'src', 'public']) {
    await cp(path.join(root, name), path.join(site, name), { recursive: true });
  }
  await symlink(path.join(root, 'node_modules'), modules, process.platform === 'win32' ? 'junction' : 'dir');
  const pdf = await syntheticPDF();

  const research = await importAndVerify({
    kind: 'research', slug: researchSlug, title: 'Synthetic Solar Observation',
    source: path.join(fixture, 'inputs', 'Solar observation'),
    flags: ['--status', 'In Progress', '--tags', 'Archive QA, Solar Physics'],
    cover: 'cover.png', paper: 'paper.pdf', omitted: ['Raw/Frame 01.fts'],
    logs: importedLogs, withheld: withheldLog,
    files: {
      'README.md': '# Synthetic observations\n\nSynthetic solar archive overview.\n\n[Read analysis](<Analysis/序列 01.md>)\n\n[Calibration entry](logs/2026-10-06.md#setup-details)\n',
      'cover.png': png,
      'paper.pdf': pdf,
      'References/Paper.pdf': pdf,
      'Figures/模拟 01.png': png,
      'Code/inspect.py': '# Synthetic reader example\nprint(42)\n',
      'Raw/Frame 01.fts': syntheticFITS(),
      [observationChapter]: '# Sequence analysis\n\n![Synthetic observation](<../Figures/模拟 01.png>)\n\n[Analysis source](../Code/inspect.py)\n\n[See follow-up](<../logs/Field notes/index.mdx#alignment-check>)\n',
      [importedLogs[0].path]: '# Synthetic calibration setup\n\n## Setup details\n\n![Calibration image](<../Figures/模拟 01.png>)\n',
      [importedLogs[1].path]: '---\r\ntitle: Synthetic alignment follow-up\r\ndate: 2026-10-07\r\nupdated: 2026-10-11\r\nkind: experiment\r\nstatus: Completed\r\nsummary: Alignment after calibration.\r\ntags: [Optics]\r\n---\r\n\r\n## Alignment check\r\n\r\n[Initial calibration](../2026-10-06.md#setup-details)\r\n\r\n[Sequence analysis](<../../Analysis/序列 01.md>)\r\n\r\n<div>Inert log source</div>\r\n',
      [withheldLog.path]: `---\ntitle: ${withheldLog.text}\ndate: 2026-10-08\ndraft: true\n---\n\n${withheldLog.text} exists only in the source.\n`,
    },
  });
  assert.equal(research.data.description, 'Synthetic solar archive overview.');
  assert.equal(research.data.status, 'In Progress');
  assert.equal(research.manifest.files.find(file => file.path === 'Code/inspect.py').type, 'code');
  assert.equal(research.manifest.files.find(file => file.path === 'Figures/模拟 01.png').type, 'image');
  assert.match(research.manifest.omitted[0].reason, /Raw scientific data/);

  const notes = await importAndVerify({
    kind: 'notes', slug: noteSlug, title: 'Synthetic Plasma Course',
    source: path.join(fixture, 'inputs', 'Course materials'),
    flags: ['--semester', '2026 Fall', '--category', 'Space Physics', '--tags', 'Archive QA'],
    files: {
      'README.md': '# Course materials\n\nSynthetic semester archive overview.\n\n[Week one](<Lecture Notes/Week 01/files/波动.md>)\n',
      'Figures/等离子体 图.png': png,
      'References/Final Review.pdf': pdf,
      [lectureChapter]: '# Plasma oscillations\n\n## Dispersion example\n\n$$\n\\omega^2 = \\omega_p^2 + k^2c^2\n$$\n\n```python\nprint(42)\n```\n\n![Synthetic dispersion plot][plot]\n\n[Homework](<../../../Homework/Problem 01.mdx#reading-check>)\n\n[plot]: <../../../Figures/等离子体 图.png>\n',
      [homeworkChapter]: '# Exercise one\n\n## Reading check\n\n[Return to lecture](<../Lecture Notes/Week 01/files/波动.md#dispersion-example>)\n\n<div>Inert imported source</div>\n',
    },
  });
  assert.equal(notes.data.semester, '2026 Fall');
  assert.equal(notes.data.category, 'Space Physics');
  assert.equal(notes.data.description, 'Synthetic semester archive overview.');
  assert.equal(notes.data.paper, undefined);
  assert.ok(notes.data.documents.some(item => item.path === 'Homework/Problem 01.md'));

  await stageFitsQuicklookFixture({root: site, sourceDir: path.join(fixture, 'inputs', 'Fits quicklook'), researchSlug});
  const build = run(['run', 'build']);
  const linkSummary = build.match(/Links valid: \d+ HTML pages and \d+ local links\/assets\/anchors checked/);
  assert.ok(linkSummary, 'Build checked all HTML pages and links');
  const researchHome = await readPage(`/research/${researchSlug}/`);
  assertAttribute(researchHome, 'href', base + assetURL('research', researchSlug, 'paper.pdf'));
  assert.match(researchHome, /Paper ↗/);
  assert.match(researchHome, /class="pdf-viewer"/);
  assertAttribute(researchHome, 'href', base + chapterURL('research', researchSlug, observationChapter));
  assertAttribute(researchHome, 'href', `${base}/research/${researchSlug}/plan/`);
  assertAttribute(researchHome, 'href', '#research-log');
  assertAttribute(researchHome, 'href', base + logURL(importedLogs[0].slug) + '#setup-details');
  const timelineIds = Array.from(researchHome.matchAll(/<li\b[^>]*\bdata-log-id="([^"]*)"/g), match => match[1]);
  assert.deepEqual(timelineIds, ['image-alignment', 'observation-notes', importedLogs[1].slug, importedLogs[0].slug]
    .map(slug => `${researchSlug}/${slug}`));
  const archive = await readPage('/research/');
  const recordCard = Array.from(archive.matchAll(/<article\b[\s\S]*?<\/article>/g), match => match[0])
    .find(card => card.includes(`data-owner-slug="${researchSlug}"`));
  assert.ok(recordCard, 'Research archive contains the imported project');
  assertAttribute(recordCard, 'data-research-start', '2026-10-03');
  assert.match(recordCard, /Fixture collaborator/);
  assertAttribute(recordCard, 'href', 'https://example.invalid/synthetic/repository');
  assertAttribute(recordCard, 'href', `${base}/notes/${noteSlug}/`);
  assertAttribute(recordCard, 'href', base + assetURL('research', researchSlug, 'paper.pdf'));
  const observation = await readPage(chapterURL('research', researchSlug, observationChapter));
  assertAttribute(observation, 'src', base + assetURL('research', researchSlug, 'Figures/模拟 01.png'));
  assertAttribute(observation, 'href', base + assetURL('research', researchSlug, 'Code/inspect.py'));
  assertAttribute(observation, 'href', base + logURL(importedLogs[1].slug) + '#alignment-check');
  const calibrationPage = await readPage(logURL(importedLogs[0].slug));
  assertAttribute(calibrationPage, 'id', 'setup-details');
  assertAttribute(calibrationPage, 'src', base + assetURL('research', researchSlug, 'Figures/模拟 01.png'));
  const followUpPage = await readPage(logURL(importedLogs[1].slug));
  assertAttribute(followUpPage, 'id', 'alignment-check');
  assertAttribute(followUpPage, 'href', base + logURL(importedLogs[0].slug) + '#setup-details');
  assertAttribute(followUpPage, 'href', base + chapterURL('research', researchSlug, observationChapter));
  const escapedFollowUp = followUpPage.replace(/&#0*60;|&#x0*3c;|&lt;/gi, '&lt;')
    .replace(/&#0*62;|&#x0*3e;|&gt;/gi, '>');
  assert.ok(escapedFollowUp.includes('&lt;div>Inert log source&lt;/div>'));
  for (const log of importedLogs) {
    const original = await readFile(path.join(site, 'public', 'uploads', 'research', researchSlug, log.path));
    assert.deepEqual(await readFile(path.join(dist, 'uploads', 'research', researchSlug, log.path)), original);
    assertAttribute(await readPage(logURL(log.slug)), 'href', base + assetURL('research', researchSlug, log.path));
    await assert.rejects(readPage(chapterURL('research', researchSlug, log.path)), { code: 'ENOENT' });
  }
  await assert.rejects(readPage(logURL(withheldLog.slug)), { code: 'ENOENT' });
  await assert.rejects(readPage(chapterURL('research', researchSlug, withheldLog.path)), { code: 'ENOENT' });
  await assert.rejects(readFile(path.join(dist, 'uploads', 'research', researchSlug, withheldLog.path)), { code: 'ENOENT' });
  await assert.rejects(readFile(path.join(dist, 'uploads', 'research', researchSlug, 'Raw', 'Frame 01.fts')), { code: 'ENOENT' });
  assert.equal(sha256(await readFile(path.join(dist, 'uploads', 'research', researchSlug, 'paper.pdf'))), sha256(pdf));
  assert.equal(sha256(await readFile(path.join(dist, 'uploads', 'research', researchSlug, 'Figures/模拟 01.png'))), sha256(png));

  const course = await readPage(`/notes/${noteSlug}/`);
  assert.match(course, /data-course-navigation/);
  assert.match(course, /Lecture Notes/);
  assert.match(course, /Week 01/);
  assert.match(course, /Homework/);
  assertAttribute(course, 'data-chapter-group', 'Lecture Notes/Week 01/files');
  assertAttribute(course, 'href', base + chapterURL('notes', noteSlug, lectureChapter));
  assertAttribute(course, 'data', base + assetURL('notes', noteSlug, 'References/Final Review.pdf') + '#view=FitH');

  const lecture = await readPage(chapterURL('notes', noteSlug, lectureChapter));
  assert.match(lecture, /class="katex-display"/);
  assert.match(lecture, /class="[^"]*astro-code/);
  assert.ok(Array.from(lecture.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g), match => match[0])
    .some(link => link.includes(`href="${base + chapterURL('notes', noteSlug, lectureChapter)}"`)), 'The active chapter remains selected on its stable route');
  assertAttribute(lecture, 'src', base + assetURL('notes', noteSlug, 'Figures/等离子体 图.png'));
  assertAttribute(lecture, 'href', base + chapterURL('notes', noteSlug, homeworkChapter) + '#reading-check');
  const chapterCanonical = new URL(base + chapterURL('notes', noteSlug, lectureChapter), origin).href;
  assertAttribute(lecture, 'href', chapterCanonical);
  assert.equal(pageMetadata(lecture, 'LearningResource')?.url, chapterCanonical);
  const logRoute = `/research/${researchSlug}/logs/image-alignment/`;
  const logCanonical = new URL(base + logRoute, origin).href;
  assert.equal(pageMetadata(await readPage(logRoute), 'Article')?.url, logCanonical);
  const sitemap = await readFile(path.join(dist, 'sitemap.xml'), 'utf8');
  const projectCanonical = new URL(`${base}/research/${researchSlug}/`, origin).href;
  assert.ok(sitemap.includes(`<loc>${projectCanonical}</loc><lastmod>2026-11-30</lastmod>`));
  assert.ok(sitemap.includes(`<loc>${logCanonical}</loc><lastmod>2026-11-30</lastmod>`));
  const {data: chapterFields} = parseFrontmatter(await readFile(path.join(site, 'src/content/notes', noteSlug, 'files', lectureChapter), 'utf8'));
  assert.ok(sitemap.includes(`<loc>${chapterCanonical}</loc><lastmod>${chapterFields.updated}</lastmod>`));
  const rss = await readFile(path.join(dist, 'rss.xml'), 'utf8');
  assert.ok(rss.includes(`<guid isPermaLink="true">${logCanonical}</guid>`));
  for (const log of importedLogs) {
    const route = logURL(log.slug);
    const canonical = new URL(base + route, origin).href;
    const article = pageMetadata(await readPage(route), 'Article');
    assert.equal(article?.url, canonical);
    assert.equal(article?.datePublished, log.date);
    assert.ok(sitemap.includes(`<loc>${canonical}</loc><lastmod>${log.updated}</lastmod>`));
    assert.ok(rss.includes(`<guid isPermaLink="true">${canonical}</guid>`));
  }
  for (const page of [researchHome, archive, observation, calibrationPage, followUpPage, sitemap, rss]) {
    assert.ok(!page.includes(withheldLog.slug), 'No draft filename in public output');
    assert.ok(!page.includes(withheldLog.text), 'No draft text in public output');
  }
  const feedDate = rss.match(/<lastBuildDate>(.*?)<\/lastBuildDate>/)?.[1];
  assert.ok(feedDate);
  assert.equal(feedDate, rss.match(/<pubDate>(.*?)<\/pubDate>/)?.[1]);
  const shareImage = new URL(base + '/images/social-card.png', origin).href;
  assert.ok(lecture.includes(`name="twitter:image" content="${shareImage}"`));
  assert.ok(lecture.includes(`property="og:image" content="${shareImage}"`));
  const card = await readFile(path.join(dist, 'images/social-card.png'));
  assert.deepEqual([...card.subarray(0,8)], [137,80,78,71,13,10,26,10]);
  assert.deepEqual([card.readUInt32BE(16), card.readUInt32BE(20)], [1200,630]);
  const homework = await readPage(chapterURL('notes', noteSlug, homeworkChapter));
  assertAttribute(homework, 'href', base + chapterURL('notes', noteSlug, lectureChapter) + '#dispersion-example');
  const escapedHomework = homework.replace(/&#0*60;|&#x0*3c;|&lt;/gi, '&lt;')
    .replace(/&#0*62;|&#x0*3e;|&gt;/gi, '>');
  assert.ok(escapedHomework.includes('&lt;div>Inert imported source&lt;/div>'), 'Imported MDX HTML remains visible as inert text');
  const fragmentRoot = path.join(dist, 'pagefind', 'fragment');
  const indexedNames = new Set();
  for (const fragment of await readdir(fragmentRoot)) {
    const text = gunzipSync(await readFile(path.join(fragmentRoot, fragment))).toString('utf8');
    assert.ok(!text.includes(withheldLog.slug) && !text.toLowerCase().includes(withheldLog.text.toLowerCase()), 'No draft in Pagefind');
    const indexed = JSON.parse(text.slice(text.indexOf('{')));
    if (indexed.url) indexedNames.add(decodeURIComponent(indexed.url));
  }
  for (const route of [`/research/${researchSlug}/`, `/notes/${noteSlug}/`,
    chapterURL('research', researchSlug, observationChapter), chapterURL('notes', noteSlug, lectureChapter),
    ...importedLogs.map(log => logURL(log.slug))]) {
    assert.ok(indexedNames.has(decodeURIComponent(route)), `Pagefind did not index ${route}`);
  }
  await assertBuiltFitsQuicklook({root: site, basePath: base});
  console.log(linkSummary[0]);
  console.log('Archive import fixture passed: CLI previews and repeats, original checksums, canonical research logs, draft exclusion, PDF and image links, math/code, RSS, sitemap and Pagefind.');
} finally {
  await unlink(modules).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (keep) console.log(`Isolated archive fixture retained at ${site}`);
  else {
    assert.equal(path.dirname(await realpath(fixture)), artifacts);
    assert.ok(path.basename(fixture).startsWith('archive-import-qa-'));
    await rm(fixture, { recursive: true, force: true });
  }
}
