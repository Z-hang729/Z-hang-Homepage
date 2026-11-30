import { spawnSync } from 'node:child_process';
import { realpath, symlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { createPublishPlan, readPublishContext } from './lib/publish-git.mjs';
import { parseGitHubRemote, readPagesPublishStatus } from './lib/pages-publish-status.mjs';

const defaultHub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const usage = [
  'Usage:',
  '  npm run publish -- "Update research notes"',
  '  npm run publish -- --dry-run',
  '  npm run publish -- --status [full commit SHA]',
  '',
  'The preview lists the candidate without changing the worktree, index, or remote.',
  'Publishing checks an isolated copy and requires typing PUBLISH before committing and pushing.',
  'The status command looks up the exact commit on GitHub Pages.',
].join('\n');

const statusLabels = {
  published: 'Published on GitHub Pages',
  queued: 'Queued on GitHub',
  building: 'Building on GitHub',
  deploying: 'Deploying to GitHub Pages',
  failed: 'GitHub build or deployment failed',
  cancelled: 'GitHub build or deployment cancelled',
  inactive: 'The previous deployment is inactive',
  unconfirmed: 'GitHub has yet to confirm this Pages deployment',
  'not-found': 'No GitHub Pages deployment recorded yet',
  unavailable: 'GitHub Pages status could not be retrieved',
  'not-applicable': 'GitHub Pages lookup does not apply to this destination',
};
const shaPattern = /^[0-9a-f]{40}$/i;

function parseArguments(args) {
  const [command, ...rest] = args;
  if (command === '--help' || command === '-h') return { mode: 'help' };
  if (command === '--dry-run' && !rest.length) return { mode: 'preview' };
  if (command === '--status' && (rest.length === 0 || (rest.length === 1 && shaPattern.test(rest[0])))) {
    return { mode: 'status', sha: rest[0]?.toLowerCase() };
  }
  if (args.some(arg => arg.startsWith('--'))) throw new Error(usage);
  return { mode: 'publish', message: args.join(' ').trim() || 'Update academic hub' };
}

function sameRemoteDestination(plan) {
  const fetchRemote = parseGitHubRemote(plan.remote);
  const pushRemote = parseGitHubRemote(plan.pushRemote || plan.remote);
  return plan.remote === (plan.pushRemote || plan.remote)
    || (fetchRemote && pushRemote && fetchRemote.url.toLowerCase() === pushRemote.url.toLowerCase());
}

function remoteBranch(plan) {
  if (!sameRemoteDestination(plan)) throw new Error('The origin fetch and push destinations differ. Configure both to use the site repository.');
  const ref = `refs/heads/${plan.branch}`;
  const lines = plan.git(['ls-remote', '--refs', 'origin', ref]).split('\n').filter(Boolean);
  if (!lines.length) return { ref, sha: null, outgoing: [] };
  const [sha, name] = lines[0].trim().split(/\s+/);
  if (lines.length !== 1 || !shaPattern.test(sha) || name !== ref) throw new Error('Could not identify the exact branch at origin.');
  let base;
  try { base = plan.git(['merge-base', sha, plan.head]); } catch { /* An unseen remote revision needs a local fetch. */ }
  if (base !== sha) throw new Error(`Origin/${plan.branch} has changes missing from your branch. Fetch and reconcile them before publishing.`);
  return { ref, sha, outgoing: plan.git(['log', '--oneline', `${sha}..${plan.head}`]).split('\n').filter(Boolean) };
}

async function validateSnapshot(plan, { npmCli, env, spawn }) {
  if (!npmCli) throw new Error('Run this helper through npm run publish.');
  const snapshot = await plan.materialize();
  let modules;
  try { modules = await realpath(path.join(plan.hub, 'node_modules')); }
  catch { throw new Error('Install the website dependencies with npm ci before publishing.'); }
  await symlink(modules, path.join(snapshot.hub, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const repo = parseGitHubRemote(plan.pushRemote || plan.remote);
  const buildEnv = { ...env };
  if (repo) {
    const expectedHost = `${repo.owner.toLowerCase()}.github.io`;
    buildEnv.SITE_URL ||= `https://${expectedHost}`;
    buildEnv.SITE_BASE_PATH ||= repo.repo.toLowerCase() === expectedHost ? '/' : `/${repo.repo}`;
    buildEnv.REPO_URL ||= repo.url;
  }
  // Ignore Git context provided by an invoking hook. This is a disposable copy.
  delete buildEnv.GIT_INDEX_FILE;
  delete buildEnv.GIT_DIR;
  delete buildEnv.GIT_WORK_TREE;
  for (const script of ['check', 'test', 'build']) {
    const result = spawn(process.execPath, [npmCli, 'run', script], { cwd: snapshot.hub, env: buildEnv, stdio: 'inherit', shell: false });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`npm run ${script} failed. Review the output before publishing.`);
  }
}

async function askForConfirmation(input, output, prompt) {
  const reader = createInterface({ input, output });
  try { return await reader.question(prompt); } finally { reader.close(); }
}

async function printStatus(context, sha, readStatus, write) {
  const remote = context.pushRemote || context.remote;
  const status = await readStatus({ remote, sha, branch: context.branch });
  write(`Commit: ${sha}\n${statusLabels[status.state] || statusLabels.unavailable}`);
  if (status.detail) write(status.detail);
  for (const problem of status.problems || []) write(problem);
  const updatedAt = status.deployment?.updatedAt || status.run?.updatedAt;
  if (updatedAt) write(`Updated: ${updatedAt}`);
  if (status.siteUrl) write(`Website: ${status.siteUrl}`);
  if (status.commitUrl) write(`Commit on GitHub: ${status.commitUrl}`);
  if (status.run?.url || status.actionsUrl) write(`Actions: ${status.run?.url || status.actionsUrl}`);
  return status;
}

export async function runPublish({
  args = process.argv.slice(2), hub = defaultHub, input = process.stdin, output = process.stdout, env = process.env,
  npmCli = env.npm_execpath, spawn = spawnSync, confirm, readStatus = readPagesPublishStatus,
} = {}) {
  const options = parseArguments(args);
  const write = message => output.write(`${message}\n`);
  if (options.mode === 'help') { write(usage); return { state: 'help' }; }
  if (options.mode === 'status') {
    const context = await readPublishContext({ hub, env, spawn });
    return printStatus(context, options.sha || context.head, readStatus, write);
  }
  if (options.mode === 'publish' && !confirm && (!input.isTTY || !output.isTTY)) {
    throw new Error('Publish requires an interactive terminal for explicit confirmation.');
  }

  const plan = await createPublishPlan({ hub, env, spawn });
  try {
    const repo = parseGitHubRemote(plan.pushRemote || plan.remote);
    write(`Destination: ${repo?.url || 'origin'}\nBranch: ${plan.branch}\nCurrent commit: ${plan.head}\nCandidate tree: ${plan.tree}`);
    write(plan.changes ? `Website changes:\n${plan.changes}` : 'No uncommitted website changes.');
    if (options.mode === 'preview') return { state: 'preview', tree: plan.tree };

    const remote = remoteBranch(plan);
    if (!plan.changes && remote.sha === plan.head) {
      write('Origin already has this commit.');
      return printStatus(plan, plan.head, readStatus, write);
    }

    if (!remote.sha) write(`The push will create ${remote.ref} on origin.`);
    else if (remote.outgoing.length) write(`Commits already prepared for this push:\n${remote.outgoing.join('\n')}`);
    write('Checking the reviewed candidate in an isolated copy.');
    await validateSnapshot(plan, { npmCli, env, spawn });
    await plan.assertSnapshot();
    await plan.assertCurrent();
    const prompt = `Type PUBLISH to push the reviewed version to origin/${plan.branch}: `;
    const response = await (confirm ? confirm(prompt) : askForConfirmation(input, output, prompt));
    if (response !== 'PUBLISH') { write('Cancelled. Your Git branch and index were preserved.'); return { state: 'cancelled' }; }

    await plan.assertCurrent();
    await plan.assertSnapshot();
    const { sha } = plan.changes ? await plan.commit(options.message) : { sha: plan.head };
    try {
      plan.assertDestination(sha);
      plan.git(['push', '--porcelain', '--no-follow-tags', '--recurse-submodules=no', 'origin', `${sha}:${remote.ref}`], { inherit: true });
    }
    catch (error) { throw new Error(`Commit ${sha} is ready locally. The push did not complete.\n${error.message}`, { cause: error }); }
    write(`Pushed ${sha} to origin/${plan.branch}.`);
    if (plan.branch === 'main' && repo) write('Run npm run publish -- --status to check this commit on GitHub Pages.');
    return printStatus(plan, sha, readStatus, write);
  } finally { await plan.dispose(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runPublish().catch(error => { console.error(error.message); process.exitCode = 1; });
}
