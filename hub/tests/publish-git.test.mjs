import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createPublishPlan, readPublishContext } from '../scripts/lib/publish-git.mjs';
import { rejectSymlinkOutput } from '../scripts/lib/path-safety.mjs';

async function fixture(t) {
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(temporaryRoot, 'academic-publish-test-'));
  t.after(async () => {
    await rejectSymlinkOutput(temporaryRoot, root);
    await fs.rm(root, { recursive: true, force: true });
  });
  const write = async (file, content) => {
    const output = path.join(root, file);
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, content);
  };
  function git(...args) {
    const result = spawnSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  git('init', '-q', '--initial-branch=main');
  git('config', 'user.name', 'Publish fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.autocrlf', 'false');
  git('config', 'core.hooksPath', '.git/hooks');
  git('remote', 'add', 'origin', 'https://github.com/example/academic-site.git');
  await write('.github/workflows/deploy.yml', 'name: Pages\n');
  await write('.gitignore', 'hub/dist/\n');
  await write('other.md', 'existing outside the publishing scope\n');
  await write('hub/index.md', 'published\n');
  await write('hub/unused.md', 'to be deleted\n');
  git('add', '-A');
  git('commit', '-qm', 'Baseline');
  return { root, hub: path.join(root, 'hub'), git, write, index: path.join(root, '.git/index') };
}

test('the reviewed tree includes additions, edits and deletions but preserves external staging', async t => {
  const subject = await fixture(t);
  const { root, hub, git, index, write } = subject;
  const head = git('rev-parse', 'HEAD').trim();
  await write('other.md', 'staged outside the publishing scope\n');
  git('add', 'other.md');
  git('update-index', '--split-index');
  await write('other.md', 'new unstaged edit outside the scope\n');
  await write('hub/index.md', 'reviewed project edit\n');
  await write('hub/课件 [1].md', 'new notes\n');
  await write('hub/dist/private.txt', 'ignored local output\n');
  await write('.github/workflows/deploy.yml', 'name: Reviewed Pages\n');
  await fs.unlink(path.join(hub, 'unused.md'));
  const indexBefore = await fs.readFile(index);
  const plan = await createPublishPlan({ hub });
  t.after(plan.dispose);
  assert.match(plan.changes, /M\s+\.github\/workflows\/deploy\.yml/);
  assert.match(plan.changes, /M\s+hub\/index\.md/);
  assert.match(plan.changes, /A\s+hub\/课件 \[1\]\.md/);
  assert.match(plan.changes, /D\s+hub\/unused\.md/);
  assert.doesNotMatch(plan.changes, /other\.md|dist\/private\.txt/);
  const snapshot = await plan.materialize();
  assert.notEqual(snapshot.root, root);
  assert.deepEqual(await fs.readFile(index), indexBefore);
  assert.equal(await fs.readFile(path.join(snapshot.hub, 'index.md'), 'utf8'), 'reviewed project edit\n');
  assert.equal(await fs.readFile(path.join(snapshot.root, 'other.md'), 'utf8'), 'existing outside the publishing scope\n');
  await assert.rejects(fs.access(path.join(snapshot.hub, 'unused.md')), { code: 'ENOENT' });
  await assert.rejects(fs.access(path.join(snapshot.hub, 'dist/private.txt')), { code: 'ENOENT' });
  await fs.mkdir(path.join(snapshot.hub, 'dist'));
  await fs.writeFile(path.join(snapshot.hub, 'dist/check-output.txt'), 'generated build output\n');

  const receipt = await plan.commit('Publish reviewed fixture');
  assert.equal(receipt.sha, git('rev-parse', 'HEAD').trim());
  assert.equal(receipt.tree, plan.tree);
  assert.equal(git('rev-parse', 'HEAD^').trim(), head);
  assert.equal(git('show', 'HEAD:hub/课件 [1].md'), 'new notes\n');
  assert.equal(git('show', 'HEAD:other.md'), 'existing outside the publishing scope\n');
  assert.equal(git('show', ':other.md'), 'staged outside the publishing scope\n');
  assert.equal(await fs.readFile(path.join(root, 'other.md'), 'utf8'), 'new unstaged edit outside the scope\n');
  assert.equal(git('status', '--short', '--', 'hub', '.github').trim(), '');
});

test('a changed working site or a changed rendered snapshot cannot produce a commit', async t => {
  const { hub, git, index, write } = await fixture(t);
  await write('hub/index.md', 'reviewed\n');
  const head = git('rev-parse', 'HEAD');
  const indexBefore = await fs.readFile(index);
  const plan = await createPublishPlan({ hub });
  t.after(plan.dispose);
  const snapshot = await plan.materialize();
  await write('hub/index.md', 'edited after the review\n');
  await assert.rejects(plan.commit('Refuse stale'), /website files changed/);
  await write('hub/index.md', 'reviewed\n');
  await fs.writeFile(path.join(snapshot.hub, 'index.md'), 'generated tracked edit\n');
  await assert.rejects(plan.commit('Refuse changed build'), /checks changed files/);
  assert.equal(git('rev-parse', 'HEAD'), head);
  assert.deepEqual(await fs.readFile(index), indexBefore);
});

test('HEAD-only retry and remote display leave the repository and its index untouched', async t => {
  const { hub, git, index } = await fixture(t);
  git('remote', 'set-url', 'origin', 'https://owner:fake-key@github.com/example/academic-site.git?token=fake-key');
  const context = await readPublishContext({ hub });
  assert.equal(context.remote, 'https://github.com/example/academic-site.git');
  assert.equal(context.pushRemote, context.remote);
  const before = await fs.readFile(index);
  const plan = await createPublishPlan({ hub });
  t.after(plan.dispose);
  assert.equal(plan.changes, '');
  const snapshot = await plan.materialize();
  assert.equal(await fs.readFile(path.join(snapshot.hub, 'index.md'), 'utf8'), 'published\n');
  assert.deepEqual(await plan.commit('Resume the existing HEAD'), { sha: plan.head, tree: plan.tree });
  assert.equal(git('rev-parse', 'HEAD').trim(), plan.head);
  assert.deepEqual(await fs.readFile(index), before);
  git('remote', 'set-url', 'origin', 'https://github.com/example/changed.git');
  await assert.rejects(plan.assertCurrent(), /Git remote changed/);
});

test('a native hook rejection or another Git process preserves the original index', async t => {
  const { root, hub, git, index, write } = await fixture(t);
  await write('hub/new.md', 'reviewed addition\n');
  const head = git('rev-parse', 'HEAD');
  const indexBefore = await fs.readFile(index);
  const plan = await createPublishPlan({ hub });
  t.after(plan.dispose);
  const snapshot = await plan.materialize();
  await fs.writeFile(`${index}.lock`, 'another git operation', { flag: 'wx' });
  await assert.rejects(plan.commit('Wait for the other process'), /Another Git operation/);
  assert.equal(await fs.readFile(`${index}.lock`, 'utf8'), 'another git operation');
  await fs.unlink(`${index}.lock`);

  const hook = path.join(root, '.git/hooks/pre-commit');
  await fs.writeFile(hook, '#!/bin/sh\nprintf "fixture hook ran" > hook-receipt\nprintf "reject reviewed fixture\\n" >&2\nexit 1\n', { mode: 0o755 });
  await assert.rejects(plan.commit('Should not commit'), /reject reviewed fixture/);
  assert.equal(await fs.readFile(path.join(snapshot.root, 'hook-receipt'), 'utf8'), 'fixture hook ran');
  assert.equal(git('rev-parse', 'HEAD'), head);
  assert.deepEqual(await fs.readFile(index), indexBefore);
  await assert.rejects(fs.access(path.join(root, 'hook-receipt')), { code: 'ENOENT' });
  await assert.rejects(fs.access(`${index}.lock`), { code: 'ENOENT' });

  await fs.writeFile(hook, '#!/bin/sh\nprintf "hook-modified addition\\n" > hub/new.md\ngit add -- hub/new.md\n', { mode: 0o755 });
  await assert.rejects(plan.commit('A hook modifies the approved tree'), /differs from the reviewed snapshot.*Local commit/s);
  assert.notEqual(git('rev-parse', 'HEAD^{tree}').trim(), plan.tree);
  assert.equal(await fs.readFile(path.join(hub, 'new.md'), 'utf8'), 'reviewed addition\n');
  assert.deepEqual(await fs.readFile(index), indexBefore);
});
