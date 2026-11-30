import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rejectSymlinkOutput } from './path-safety.mjs';

const SITE_PATHS = ['hub', '.github/workflows/deploy.yml'];
const GIT_LOCATION_VARIABLES = ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE', 'GIT_PREFIX'];
const IN_PROGRESS = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge', 'sequencer'];

function redactURLs(value) {
  return value.replace(/((?:https?|ssh|git|file):\/\/)[^@/\s]+@/gi, '$1')
    .replace(/((?:https?|ssh|git|file):\/\/[^\s?#"'<>]+)[?#][^\s"'<>]*/gi, '$1')
    .replace(/\b(Authorization|Proxy-Authorization|Cookie|Set-Cookie):[^\r\n]*/gi, '$1: [redacted]');
}

function slashPath(value) { return value.split(path.sep).join('/'); }

function gitRunner(root, env, spawn) {
  const baseEnv = { ...env };
  for (const key of GIT_LOCATION_VARIABLES) delete baseEnv[key];
  return (args, { index, worktree, raw = false, inherit = false } = {}) => {
    const options = { cwd: root, env: { ...baseEnv, ...(index && { GIT_INDEX_FILE: index }) },
      shell: false, windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      stdio: [inherit ? 'inherit' : 'ignore', 'pipe', 'pipe'] };
    const command = ['-c', `safe.directory=${slashPath(root)}`, '-c', 'core.splitIndex=false',
      ...(worktree ? [`--work-tree=${worktree}`] : []), ...args];
    const result = spawn('git', command, options);
    if (result.error) throw new Error(redactURLs(result.error.message));
    if (result.status !== 0) throw new Error(redactURLs(result.stderr?.trim() || `git ${args[0]} failed (${result.signal || result.status}).`));
    if (inherit) {
      if (result.stdout) process.stdout.write(redactURLs(result.stdout));
      if (result.stderr) process.stderr.write(redactURLs(result.stderr));
    }
    return raw ? result.stdout || '' : result.stdout?.trim() || '';
  };
}

function currentIdentity(git) {
  const branch = git(['branch', '--show-current']);
  if (!branch) throw new Error('Detached HEAD: switch to a branch before publishing.');
  const remote = git(['remote', 'get-url', 'origin']);
  const pushURLs = git(['remote', 'get-url', '--push', '--all', 'origin']).split(/\r?\n/);
  if (pushURLs.length !== 1 || !pushURLs[0]) throw new Error('The publish helper needs one push destination for origin.');
  return { branch, head: git(['rev-parse', '--verify', 'HEAD']), remote, pushRemote: pushURLs[0] };
}

function comparablePath(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

async function openContext({ hub, env = process.env, spawn = spawnSync }) {
  const hubPath = await fs.realpath(hub);
  const root = path.dirname(hubPath);
  if (path.basename(hubPath) !== 'hub') throw new Error('Expected the hub directory in the academic-site repository.');
  const git = gitRunner(root, env, spawn);
  const top = await fs.realpath(git(['rev-parse', '--show-toplevel']));
  if (comparablePath(top) !== comparablePath(root)) throw new Error('Expected the hub directory at the root of the Git working tree.');
  const identity = currentIdentity(git);
  return { identity, context: { root, hub: hubPath, git, branch: identity.branch, head: identity.head,
    remote: redactURLs(identity.remote), pushRemote: redactURLs(identity.pushRemote) } };
}

export async function readPublishContext(options) { return (await openContext(options)).context; }

async function exists(file) {
  try { await fs.lstat(file); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function ensureReady(git) {
  for (const marker of IN_PROGRESS) {
    const file = git(['rev-parse', '--path-format=absolute', '--git-path', marker]);
    if (await exists(file)) throw new Error('Finish the current Git operation before publishing.');
  }
  if (git(['ls-files', '--unmerged'])) throw new Error('Resolve Git index conflicts before publishing.');
}

function captureTree(git, head, index, worktree) {
  const options = { index, worktree };
  git(['read-tree', head], options);
  git(['add', '--all', '--', ...SITE_PATHS], options);
  return git(['write-tree'], options);
}

export async function createPublishPlan(options) {
  const { identity, context } = await openContext(options);
  const { git, head, root } = context;
  await ensureReady(git);
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const scratch = await fs.mkdtemp(path.join(temporaryRoot, 'academic-publish-'));
  const snapshotRoot = path.join(scratch, 'site');
  const candidateIndex = path.join(scratch, 'candidate-index');
  const currentIndex = path.join(scratch, 'current-index');
  const indexToInstall = path.join(scratch, 'index-to-install');
  const pathspecFile = path.join(scratch, 'published-paths');
  let materialized = false;
  let disposed = false;

  async function dispose() {
    if (disposed) return;
    await rejectSymlinkOutput(temporaryRoot, scratch);
    await fs.rm(scratch, { recursive: true, force: true });
    disposed = true;
  }

  try {
    const tree = captureTree(git, head, candidateIndex);
    const changes = git(['-c', 'core.quotePath=false', 'diff', '--no-ext-diff', '--name-status', head, tree]);
    const changedPaths = git(['diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', head, tree], { raw: true });

    async function materialize() {
      if (disposed) throw new Error('The reviewed publishing plan has been closed.');
      if (!materialized) {
        await fs.mkdir(snapshotRoot);
        git(['checkout-index', '--all', `--prefix=${slashPath(snapshotRoot)}/`], { index: candidateIndex });
        materialized = true;
      }
      return { root: snapshotRoot, hub: path.join(snapshotRoot, 'hub') };
    }

    function assertDestination(expectedHead = head) {
      if (disposed) throw new Error('The reviewed publishing plan has been closed.');
      const now = currentIdentity(git);
      if (now.branch !== identity.branch || now.head !== expectedHead) throw new Error('The Git branch or HEAD changed. Review a fresh publishing plan.');
      if (now.remote !== identity.remote || now.pushRemote !== identity.pushRemote) throw new Error('The Git remote changed. Review a fresh publishing plan.');
    }

    async function assertCurrent() {
      assertDestination();
      await ensureReady(git);
      if (captureTree(git, head, currentIndex) !== tree) throw new Error('The website files changed. Review a fresh publishing plan.');
    }

    function assertSnapshot() {
      if (disposed) throw new Error('The reviewed publishing plan has been closed.');
      if (!materialized) throw new Error('Materialize the reviewed tree before committing.');
      if (captureTree(git, head, currentIndex, snapshotRoot) !== tree) {
        throw new Error('The checks changed files in the reviewed snapshot. Review and validate again.');
      }
    }

    async function commit(message) {
      await assertCurrent();
      assertSnapshot();
      if (!changedPaths) return { sha: head, tree };

      const originalIndex = git(['rev-parse', '--path-format=absolute', '--git-path', 'index']);
      const lockPath = `${originalIndex}.lock`;
      let lock;
      try { lock = await fs.open(lockPath, 'wx'); }
      catch (error) {
        if (error.code === 'EEXIST') throw new Error('Another Git operation is using the index. Review and retry when it finishes.');
        throw error;
      }
      let indexInstalled = false;
      let updatedHead;
      try {
        // Git's own index lock prevents a concurrent staging operation while
        // we prepare the new index, run hooks, and update the scoped entries.
        await assertCurrent();
        if (await exists(originalIndex)) await fs.copyFile(originalIndex, indexToInstall);
        else git(['read-tree', '--empty'], { index: indexToInstall });
        git(['update-index', '--no-split-index'], { index: indexToInstall });
        await fs.writeFile(pathspecFile, changedPaths);
        git(['--literal-pathspecs', 'reset', '--quiet', '--no-refresh', tree,
          `--pathspec-from-file=${pathspecFile}`, '--pathspec-file-nul'], { index: indexToInstall });
        const hooks = git(['rev-parse', '--path-format=absolute', '--git-path', 'hooks']);
        git(['-c', `core.hooksPath=${hooks}`, 'commit', '-m', message],
          { index: candidateIndex, worktree: snapshotRoot, inherit: true });
        updatedHead = git(['rev-parse', '--verify', 'HEAD']);
        if (git(['rev-parse', 'HEAD^{tree}']) !== tree || git(['rev-parse', 'HEAD^']) !== head ||
            git(['branch', '--show-current']) !== identity.branch) {
          throw new Error('Git created a commit that differs from the reviewed snapshot.');
        }
        await lock.writeFile(await fs.readFile(indexToInstall));
        await lock.sync();
        await lock.close();
        lock = undefined;
        await fs.rename(lockPath, originalIndex);
        indexInstalled = true;
        return { sha: updatedHead, tree };
      } catch (error) {
        if (updatedHead) throw new Error(`${error.message} Local commit ${updatedHead} was kept. Review Git status before pushing.`);
        throw error;
      } finally {
        if (lock) await lock.close();
        if (!indexInstalled) await fs.rm(lockPath, { force: true });
      }
    }

    return { ...context, tree, changes, materialize, assertCurrent, assertSnapshot, assertDestination, commit, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}
