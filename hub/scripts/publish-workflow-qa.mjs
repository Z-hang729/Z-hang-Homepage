import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runPublish } from './publish.mjs';

const npmCli = process.env.npm_execpath;
assert.ok(npmCli, 'Run with npm run test:publish-workflow.');

const temporaryRoot = await realpath(tmpdir());
const scratch = await mkdtemp(path.join(temporaryRoot, 'academic-publish-qa-'));
const checkout = path.join(scratch, "Publish QA's checkout");
const hub = path.join(checkout, 'hub');
const bare = path.join(scratch, 'file remote.git');
const report = path.join(scratch, 'verification.jsonl');
const scopedSource = path.join(hub, 'article.md');
const baseSource = '# Baseline\n';
const nextSource = '# Reviewed change\n';
const workflow = '.github/workflows/deploy.yml';
const privateFile = 'outside-website.md';
const otherWorkflow = '.github/workflows/notes.yml';
const candidateAddition = 'hub/added note.md';

const env = { ...process.env };
for (const name of Object.keys(env)) if (name.startsWith('GIT_')) delete env[name];
Object.assign(env, {
  GIT_ALLOW_PROTOCOL: 'file',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: path.join(scratch, 'empty-git-config'),
  GIT_TERMINAL_PROMPT: '0',
  npm_config_offline: 'true',
  ACADEMIC_PUBLISH_QA_REPORT: report,
});

function execute(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', timeout: 45_000, windowsHide: true });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

function git(cwd, ...args) {
  const result = execute('git', args, cwd);
  assert.equal(result.status, 0, result.stderr || result.stdout || args.join(' '));
  return result.stdout;
}

const gitSite = (...args) => git(checkout, ...args);
const gitRemote = (...args) => git(bare, ...args);
const hash = value => createHash('sha256').update(value).digest('hex');

async function setup() {
  await mkdir(path.join(hub, 'scripts'), { recursive: true });
  await mkdir(path.join(hub, 'node_modules'));
  await mkdir(path.join(checkout, '.github', 'workflows'), { recursive: true });
  await mkdir(bare);
  const scripts = Object.fromEntries(['check', 'test', 'build'].map(step => [step, `node scripts/fixture-check.mjs ${step}`]));
  const metadata = { name: 'academic-publish-fixture', version: '1.0.0' };
  await Promise.all([
    writeFile(path.join(checkout, '.gitignore'), 'node_modules/\ndist/\n.env\n'),
    writeFile(path.join(checkout, workflow), 'name: Baseline workflow\n'),
    writeFile(path.join(checkout, privateFile), 'Independent baseline\n'),
    writeFile(path.join(hub, 'package.json'), JSON.stringify({ ...metadata, private: true, scripts: { ...scripts, publish: 'node scripts/publish.mjs' } })),
    writeFile(path.join(hub, 'package-lock.json'), JSON.stringify({ ...metadata, lockfileVersion: 3, requires: true, packages: { '': metadata } })),
    writeFile(scopedSource, baseSource),
    cp(new URL('./publish.mjs', import.meta.url), path.join(hub, 'scripts', 'publish.mjs')),
    cp(new URL('./lib/', import.meta.url), path.join(hub, 'scripts', 'lib'), { recursive: true }),
    writeFile(path.join(hub, 'scripts', 'fixture-check.mjs'), `
import { appendFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const step = process.argv[2];
const content = readFileSync('article.md');
appendFileSync(process.env.ACADEMIC_PUBLISH_QA_REPORT, JSON.stringify({ step, cwd: realpathSync('.'), source: createHash('sha256').update(content).digest('hex') }) + '\\n');
if (step === 'build') {
  mkdirSync('dist', { recursive: true });
  writeFileSync('dist/generated.txt', 'Isolated build output.\\n');
  if (process.env.ACADEMIC_PUBLISH_QA_MUTATE === 'yes') writeFileSync('article.md', '# Changed in verification\\n');
}
`),
  ]);
  gitSite('init', '--initial-branch=main');
  gitRemote('init', '--bare', '--initial-branch=main');
  gitSite('config', 'user.name', 'Academic Publish QA');
  gitSite('config', 'user.email', 'publish-qa@example.invalid');
  gitSite('config', 'commit.gpgsign', 'false');
  gitSite('config', 'core.autocrlf', 'false');
  gitSite('remote', 'add', 'origin', pathToFileURL(bare).href);
  gitSite('add', '--all');
  gitSite('commit', '-m', 'Baseline');
  gitSite('push', '-u', 'origin', 'main');
}

async function prepareSiteEdits() {
  await writeFile(scopedSource, nextSource);
  await writeFile(path.join(checkout, workflow), 'name: Reviewed workflow\n');
  await writeFile(path.join(checkout, candidateAddition), 'Reviewed new reading note\n');
  await writeFile(path.join(checkout, privateFile), 'Unrelated staged edit\n');
  gitSite('add', '--', privateFile);
  await writeFile(path.join(checkout, otherWorkflow), 'name: Unscoped workflow\n');
}

function refs() {
  return {
    local: gitSite('rev-parse', 'HEAD'),
    remote: gitRemote('for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/'),
    status: gitSite('status', '--porcelain=v1'),
    index: gitSite('diff', '--cached', '--binary'),
  };
}

async function assertNoReviewWork() {
  await assert.rejects(readFile(report), { code: 'ENOENT' });
  await assert.rejects(readFile(path.join(hub, 'dist', 'generated.txt')), { code: 'ENOENT' });
}

async function verifySnapshot(source) {
  const records = (await readFile(report, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(records.map(record => record.step), ['check', 'test', 'build']);
  assert.equal(new Set(records.map(record => record.cwd)).size, 1);
  assert.notEqual(records[0].cwd, await realpath(hub));
  assert.ok(records.every(record => record.source === hash(source)), 'All validation steps must read the reviewed file');
  await assert.rejects(readFile(path.join(hub, 'dist', 'generated.txt')), { code: 'ENOENT' });
}

function invoke(confirm, args = ['Reviewed fixture change']) {
  let output = '';
  const stream = { write(chunk) { output += String(chunk); return true; } };
  return {
    result: runPublish({ args, hub, env, npmCli, output: stream, confirm }),
    output: () => output,
  };
}

async function clearReport() {
  await rm(report, { force: true });
}

try {
  await setup();
  const baseline = gitSite('rev-parse', 'HEAD');
  await prepareSiteEdits();
  const before = refs();

  const dry = execute(process.execPath, [npmCli, 'run', 'publish', '--', '--dry-run'], hub);
  assert.equal(dry.status, 0, dry.stderr || dry.stdout);
  assert.match(dry.stdout, /article\.md/);
  assert.match(dry.stdout, /added note\.md/);
  const reviewedTree = /^Candidate tree: ([a-f0-9]{40})\r?$/m.exec(dry.stdout)?.[1];
  assert.ok(reviewedTree, 'Preview should identify the exact Git tree.');
  assert.deepEqual(refs(), before);
  await assertNoReviewWork();

  const requestedSha = 'f'.repeat(40);
  const receipt = execute(process.execPath, [npmCli, 'run', 'publish', '--', '--status', requestedSha], hub);
  assert.equal(receipt.status, 0, receipt.stderr || receipt.stdout);
  assert.ok(receipt.stdout.includes(`Commit: ${requestedSha}`));
  assert.match(receipt.stdout, /lookup does not apply/i);
  assert.deepEqual(refs(), before);
  await assertNoReviewWork();

  const unattended = execute(process.execPath, [npmCli, 'run', 'publish', '--', 'Unattended push'], hub);
  assert.notEqual(unattended.status, 0);
  assert.match(unattended.stderr + unattended.stdout, /interactive|terminal|confirmation/i);
  assert.deepEqual(refs(), before);
  await assertNoReviewWork();
  console.log('Dry-run, exact-SHA status and noninteractive refusal preserve the worktree, index and remote refs.');

  let prompts = 0;
  const cancellation = invoke(async prompt => {
    prompts++;
    assert.match(prompt, /PUBLISH/);
    await verifySnapshot(nextSource);
    return 'publish';
  });
  await cancellation.result;
  assert.equal(prompts, 1);
  assert.match(cancellation.output(), /cancel/i);
  assert.deepEqual(refs(), before);
  await clearReport();
  console.log('Wrong-case confirmation preserves the worktree, index and refs.');

  const concurrentSource = '# New edit after review\n';
  const concurrent = invoke(async () => {
    await verifySnapshot(nextSource);
    await writeFile(scopedSource, concurrentSource);
    return 'PUBLISH';
  });
  await assert.rejects(concurrent.result, /chang|stale|again/i);
  assert.deepEqual(refs(), before);
  assert.equal(await readFile(scopedSource, 'utf8'), concurrentSource);
  await writeFile(scopedSource, nextSource);
  await clearReport();
  console.log('A working edit made during confirmation is retained and the stale review is refused.');

  const approval = invoke(async prompt => {
    assert.match(prompt, /PUBLISH/);
    await verifySnapshot(nextSource);
    return 'PUBLISH';
  });
  await approval.result;
  const published = gitSite('rev-parse', 'HEAD');
  assert.notEqual(published, baseline);
  assert.equal(gitRemote('rev-parse', 'refs/heads/main'), published);
  assert.equal(gitRemote('rev-parse', `${published}^{tree}`), reviewedTree);
  assert.equal(gitRemote('show', `${published}:hub/article.md`), nextSource.trim());
  assert.equal(gitRemote('show', `${published}:${candidateAddition}`), 'Reviewed new reading note');
  assert.equal(gitRemote('show', `${published}:${workflow}`), 'name: Reviewed workflow');
  assert.equal(gitRemote('show', `${published}:${privateFile}`), 'Independent baseline');
  assert.equal(gitSite('diff', '--cached', '--binary'), before.index);
  assert.equal(gitSite('status', '--porcelain=v1'), `M  ${privateFile}\n?? ${otherWorkflow}`);
  assert.equal(await readFile(path.join(checkout, privateFile), 'utf8'), 'Unrelated staged edit\n');
  assert.equal(await readFile(path.join(checkout, otherWorkflow), 'utf8'), 'name: Unscoped workflow\n');
  assert.match(approval.output(), new RegExp(published));
  await clearReport();
  console.log('Confirmed publish pushes the exact checked site and workflow commit, leaving unrelated changes staged or untracked.');

  const feature = 'review/workflow-qa';
  const featureSource = '# Feature test\n';
  gitSite('switch', '-c', feature);
  await writeFile(scopedSource, featureSource);
  const featureApproval = invoke(async () => {
    await verifySnapshot(featureSource);
    return 'PUBLISH';
  });
  await featureApproval.result;
  const featureHead = gitSite('rev-parse', 'HEAD');
  assert.equal(gitRemote('rev-parse', `refs/heads/${feature}`), featureHead);
  assert.equal(gitRemote('rev-parse', 'refs/heads/main'), published);
  assert.equal(gitSite('diff', '--cached', '--binary'), before.index);
  await clearReport();
  console.log('Feature branch publish updates only that branch.');

  const aheadSource = '# Already committed after a failed push\n';
  await writeFile(scopedSource, aheadSource);
  gitSite('commit', '--only', '-m', 'An unpushed site commit', '--', 'hub/article.md');
  const ahead = gitSite('rev-parse', 'HEAD');
  let changedSnapshotPrompted = false;
  env.ACADEMIC_PUBLISH_QA_MUTATE = 'yes';
  try {
    const changedSnapshot = invoke(async () => { changedSnapshotPrompted = true; return 'PUBLISH'; });
    await assert.rejects(changedSnapshot.result, /changed.*snapshot|snapshot.*changed/i);
  } finally { delete env.ACADEMIC_PUBLISH_QA_MUTATE; }
  assert.equal(changedSnapshotPrompted, false);
  assert.equal(gitSite('rev-parse', 'HEAD'), ahead);
  assert.equal(gitRemote('rev-parse', `refs/heads/${feature}`), featureHead);
  assert.equal(await readFile(scopedSource, 'utf8'), aheadSource);
  assert.equal(gitSite('diff', '--cached', '--binary'), before.index);
  await clearReport();
  console.log('A build that rewrites the reviewed snapshot cannot push an already committed branch.');

  const retry = invoke(async () => {
    await verifySnapshot(aheadSource);
    return 'PUBLISH';
  });
  await retry.result;
  assert.equal(gitSite('rev-parse', 'HEAD'), ahead);
  assert.equal(gitRemote('rev-parse', `refs/heads/${feature}`), ahead);
  assert.equal(gitRemote('rev-parse', 'refs/heads/main'), published);
  assert.equal(gitSite('diff', '--cached', '--binary'), before.index);
  console.log('An already committed local-ahead branch can retry the exact push without another commit.');
} finally {
  const target = await realpath(scratch);
  assert.equal(path.dirname(target), temporaryRoot);
  assert.match(path.basename(target), /^academic-publish-qa-/);
  await rm(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
