import assert from 'node:assert/strict';
import test from 'node:test';
import { parseGitHubRemote, readPagesPublishStatus } from '../scripts/lib/pages-publish-status.mjs';

const sha = 'a'.repeat(40);
const previousSha = 'b'.repeat(40);
const remote = 'https://user:secret@example.invalid/Team/Academic-Hub.git';
const github = remote.replace('example.invalid', 'github.com');
const repositoryUrl = 'https://github.com/Team/Academic-Hub';
const siteUrl = 'https://team.github.io/Academic-Hub/';
const yesterday = '2026-11-29T02:03:04Z';
const today = '2026-11-30T10:11:12Z';
const run = { id: 12, head_sha: sha, head_branch: 'main', status: 'completed', conclusion: 'success', updated_at: today, event: 'push' };
const deployment = { id: 34, sha, ref: 'main', environment: 'github-pages', created_at: today };

function fixture({ runs = [], deployments = [], statuses = {} } = {}) {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://api.github.com');
    assert.ok(!options.headers.Authorization);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    if (parsed.pathname.endsWith('/actions/workflows/deploy.yml/runs')) {
      return runs instanceof Response ? runs : Response.json({ workflow_runs: runs });
    }
    if (parsed.pathname.endsWith('/deployments')) {
      return deployments instanceof Response ? deployments : Response.json(deployments);
    }
    const id = parsed.pathname.match(/\/deployments\/(\d+)\/statuses$/)?.[1];
    if (id) return statuses[id] instanceof Response ? statuses[id] : Response.json(statuses[id] ?? []);
    throw new Error('Unexpected request');
  };
  const lookup = branch => readPagesPublishStatus({ remote: github, sha, branch: branch || 'main', fetcher });
  return { calls, fetcher, lookup };
}

test('recognizes ordinary GitHub remotes and strips credentials from displayed links', () => {
  const expected = { owner: 'Team', repo: 'Academic-Hub', url: repositoryUrl };
  for (const value of [github, `${repositoryUrl}/`, 'git@github.com:Team/Academic-Hub.git',
    'ssh://git@github.com/Team/Academic-Hub.git', 'ssh://git@ssh.github.com:443/Team/Academic-Hub.git']) {
    assert.deepEqual(parseGitHubRemote(value), expected);
  }
  for (const value of [remote, `/tmp/Team/repo.git`, 'https://github.com@evil.invalid/Team/Repo',
    'https://github.com/Team/Repo?token=secret', 'https://github.com:444/Team/Repo',
    'git@github.com:Team/Repo.git\nignored', 'https://github.com/Team/Repo/settings']) {
    assert.equal(parseGitHubRemote(value), null);
  }
});

test('matches the exact SHA, branch and GitHub Pages environment before declaring publication', async () => {
  const { calls, lookup } = fixture({
    runs: [run, { ...run, id: 13, event: 'pull_request' }, { ...run, id: 14, head_branch: 'review' }],
    deployments: [deployment, { ...deployment, id: 35, sha: previousSha }, { ...deployment, id: 36, ref: 'review' },
      { ...deployment, id: 37, environment: 'other' }],
    statuses: { 34: [{ id: 55, state: 'in_progress', created_at: yesterday },
      { id: 56, state: 'success', created_at: today, environment_url: siteUrl }] },
  });
  const result = await lookup();
  assert.equal(result.state, 'published');
  assert.equal(result.siteUrl, siteUrl);
  assert.equal(result.repositoryUrl, repositoryUrl);
  assert.equal(result.commitUrl, `${repositoryUrl}/commit/${sha}`);
  assert.deepEqual(result.run, { id: 12, url: `${repositoryUrl}/actions/runs/12`, status: 'completed', conclusion: 'success', updatedAt: today });
  assert.deepEqual(result.deployment, { id: 34, state: 'success', updatedAt: today });
  assert.equal(calls.length, 3);
  const runQuery = new URL(calls.find(call => call.url.includes('/runs?')).url).searchParams;
  assert.equal(runQuery.get('head_sha'), sha);
  assert.equal(runQuery.get('branch'), 'main');
  const deploymentQuery = new URL(calls.find(call => call.url.includes('/deployments?')).url).searchParams;
  assert.equal(deploymentQuery.get('sha'), sha);
  assert.equal(deploymentQuery.get('environment'), 'github-pages');
  assert.doesNotMatch(JSON.stringify(calls), /secret/);
});

test('workflow success alone gives no Pages receipt and cannot inherit another deployment', async () => {
  const { lookup } = fixture({ runs: [run], deployments: [{ ...deployment, sha: previousSha }] });
  const result = await lookup();
  assert.equal(result.state, 'unconfirmed');
  assert.equal(result.siteUrl, undefined);
  assert.equal(result.deployment, undefined);
  assert.equal((await fixture().lookup()).state, 'not-found');
  assert.equal((await fixture().lookup('feature/example')).state, 'not-applicable');
});

test('reports workflow and Pages progress, cancellation, failures, and superseded deployments', async () => {
  const cases = [
    ['queued', { runs: [{ ...run, status: 'queued', conclusion: null }] }],
    ['building', { runs: [{ ...run, status: 'in_progress', conclusion: null }] }],
    ['cancelled', { runs: [{ ...run, conclusion: 'cancelled' }] }],
    ['failed', { runs: [{ ...run, conclusion: 'failure' }] }],
    ['deploying', { deployments: [deployment], statuses: { 34: [{ state: 'in_progress', created_at: today }] } }],
    ['failed', { deployments: [deployment], statuses: { 34: [{ state: 'failure', created_at: today }] } }],
    ['inactive', { deployments: [deployment], statuses: { 34: [{ state: 'success', created_at: yesterday, environment_url: siteUrl },
      { state: 'inactive', created_at: today }] } }],
  ];
  for (const [state, data] of cases) {
    const result = await fixture(data).lookup();
    assert.equal(result.state, state);
    assert.equal(result.siteUrl, undefined);
  }
});

test('omits credential-bearing links and raw API error details', async () => {
  const limited = new Response('403 secret details', { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
  const blocked = await fixture({ deployments: limited, runs: [run] }).lookup();
  assert.equal(blocked.state, 'unavailable');
  assert.match(blocked.problems.join(' '), /rate limit/i);
  assert.doesNotMatch(JSON.stringify(blocked), /secret/);
  const badEnvironment = await fixture({ deployments: [deployment], statuses: { 34: [{
    state: 'success', created_at: today, environment_url: 'https://attacker:secret@example.invalid/' }] } }).lookup();
  assert.equal(badEnvironment.state, 'published');
  assert.equal(badEnvironment.siteUrl, undefined);
});

test('reports inaccessible and malformed APIs without network details or leaked secrets', async () => {
  const broken = await readPagesPublishStatus({ remote: github, sha, branch: 'main', fetcher: async () => { throw new Error('proxy credentials: secret'); } });
  assert.equal(broken.state, 'unavailable');
  assert.doesNotMatch(JSON.stringify(broken), /secret/);
  assert.equal((await fixture({ runs: null, deployments: [] }).lookup()).state, 'unavailable');
  const { calls, fetcher } = fixture();
  assert.equal((await readPagesPublishStatus({ remote, sha, branch: 'main', fetcher })).state, 'not-applicable');
  assert.equal((await readPagesPublishStatus({ remote: github, sha: 'deadbeef', branch: 'main', fetcher })).state, 'unavailable');
  assert.equal(calls.length, 0);
});
