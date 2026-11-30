const workflowFile = 'deploy.yml';
const pagesEnvironment = 'github-pages';
const reportableEvents = new Set(['push', 'workflow_dispatch']);
const queuedWorkflow = new Set(['queued', 'waiting', 'requested', 'pending']);
const failedWorkflow = new Set(['failure', 'timed_out', 'action_required', 'startup_failure']);
const activeDeployment = new Set(['queued', 'pending', 'in_progress']);

export function parseGitHubRemote(remote) {
  if (typeof remote !== 'string' || /[\s\x00-\x1f\x7f\\]/.test(remote)) return null;
  const scp = /^git@github\.com:(.+)$/i.exec(remote);
  let path = scp?.[1];
  if (!path) {
    let url;
    try { url = new URL(remote); } catch { return null; }
    const https = url.protocol === 'https:' && url.hostname === 'github.com' && !url.port;
    const ssh = url.protocol === 'ssh:' && url.hostname === 'github.com' && (!url.port || url.port === '22');
    const sshOverHttps = url.protocol === 'ssh:' && url.hostname === 'ssh.github.com' && url.port === '443';
    if ((!https && !ssh && !sshOverHttps) || url.search || url.hash) return null;
    path = url.pathname.slice(1);
  }
  const match = /^([a-z\d](?:[a-z\d-]{0,37}[a-z\d])?)\/([a-z\d_.-]{1,104})\/?$/i.exec(path);
  if (!match) return null;
  const [owner, repo] = [match[1], match[2].replace(/\.git$/i, '')];
  if (!repo || repo === '.' || repo === '..' || repo.length > 100) return null;
  return { owner, repo, url: `https://github.com/${owner}/${repo}` };
}

function timestamp(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)
    && Number.isFinite(Date.parse(value)) ? value : null;
}

function latest(records, field = 'created_at') {
  return [...records].sort((first, second) => (Date.parse(timestamp(second[field]) ?? '') || 0)
    - (Date.parse(timestamp(first[field]) ?? '') || 0) || (second.id || 0) - (first.id || 0))[0];
}

function safeSiteUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\x00-\x1f\x7f\\]/.test(value)) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash ? url.href : null;
}

async function apiRequest(fetcher, endpoint, signal) {
  try {
    const response = await fetcher(endpoint.href, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'academic-hub-publish-status',
      },
      credentials: 'omit', redirect: 'error', signal,
    });
    if (!response.ok) {
      if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
        return { error: 'GitHub rate limit reached.' };
      }
      return { error: `GitHub returned HTTP ${response.status}.` };
    }
    return { data: await response.json() };
  } catch {
    return { error: signal.aborted ? 'GitHub request timed out.' : 'GitHub API could not be read.' };
  }
}

function safeEnum(value) {
  return typeof value === 'string' && /^[a-z][a-z_]{0,31}$/.test(value) ? value : null;
}

export async function readPagesPublishStatus({ remote, sha, branch, fetcher = fetch } = {}) {
  if (typeof sha !== 'string' || !/^[a-f\d]{40}$/i.test(sha) || typeof branch !== 'string' || !branch || /[\s\x00-\x1f\x7f]/.test(branch)) {
    return { state: 'unavailable', detail: 'Provide a full Git commit SHA and its branch.' };
  }
  sha = sha.toLowerCase();
  const repository = parseGitHubRemote(remote);
  if (!repository) return { state: 'not-applicable', sha, branch, detail: 'Automatic status is available for public GitHub.com repositories.' };

  const result = {
    sha, branch,
    repositoryUrl: repository.url,
    commitUrl: `${repository.url}/commit/${sha}`,
    actionsUrl: `${repository.url}/actions/workflows/${workflowFile}`,
  };
  const apiBase = `https://api.github.com/repos/${repository.owner}/${repository.repo}`;
  const signal = AbortSignal.timeout(12000);
  const read = (suffix, query) => {
    const endpoint = new URL(apiBase + suffix);
    endpoint.search = new URLSearchParams(query).toString();
    return apiRequest(fetcher, endpoint, signal);
  };
  const [workflows, deployments] = await Promise.all([
    read(`/actions/workflows/${workflowFile}/runs`, { head_sha: sha, branch, per_page: '30' }),
    read('/deployments', { sha, environment: pagesEnvironment, per_page: '30' }),
  ]);

  const problems = [];
  const runs = workflows.data?.workflow_runs;
  const deploymentsList = deployments.data;
  if (!Array.isArray(runs)) problems.push(`Workflow runs: ${workflows.error || 'Unexpected GitHub response.'}`);
  if (!Array.isArray(deploymentsList)) problems.push(`Pages deployments: ${deployments.error || 'Unexpected GitHub response.'}`);
  const run = Array.isArray(runs) && latest(runs.filter(candidate =>
    Number.isSafeInteger(candidate?.id) && candidate.id > 0 && candidate.head_sha === sha
    && candidate.head_branch === branch && reportableEvents.has(candidate.event)));
  if (run) {
    result.run = {
      id: run.id, url: `${repository.url}/actions/runs/${run.id}`,
      status: safeEnum(run.status), conclusion: safeEnum(run.conclusion), updatedAt: timestamp(run.updated_at),
    };
  }
  const deployment = Array.isArray(deploymentsList) && latest(deploymentsList.filter(candidate =>
    Number.isSafeInteger(candidate?.id) && candidate.id > 0 && candidate.sha === sha
    && candidate.environment === pagesEnvironment && [branch, `refs/heads/${branch}`].includes(candidate.ref)));
  if (deployment) {
    const statuses = await read(`/deployments/${deployment.id}/statuses`, { per_page: '30' });
    if (!Array.isArray(statuses.data)) problems.push(`Pages status: ${statuses.error || 'Unexpected GitHub response.'}`);
    const status = Array.isArray(statuses.data) && latest(statuses.data.filter(candidate => candidate && safeEnum(candidate.state)));
    result.deployment = { id: deployment.id, state: safeEnum(status?.state), updatedAt: timestamp(status?.created_at) };
    if (status?.state === 'success') {
      const siteUrl = safeSiteUrl(status.environment_url);
      if (siteUrl) result.siteUrl = siteUrl;
    }
  }

  const finish = (state, detail) => ({ ...result, state, detail, ...(problems.length && { problems }) });
  const deployed = result.deployment?.state;
  if (deployed === 'success') return finish('published', 'GitHub Pages reports a successful deployment for this commit.');
  if (deployed === 'inactive') return finish('inactive', 'GitHub marked this Pages deployment inactive.');
  if (deployed === 'failure' || deployed === 'error') return finish('failed', 'The Pages deployment failed.');
  if (run?.conclusion === 'cancelled') return finish('cancelled', 'The deployment workflow was cancelled.');
  if (failedWorkflow.has(run?.conclusion)) return finish('failed', 'The deployment workflow failed or requires attention.');
  if (activeDeployment.has(deployed)) return finish('deploying', 'GitHub is processing the Pages deployment.');
  if (queuedWorkflow.has(run?.status)) return finish('queued', 'The deployment workflow is waiting to start.');
  if (run?.status === 'in_progress') return finish('building', 'GitHub is running the deployment workflow.');
  if (problems.length) return finish('unavailable', 'The Pages deployment could not be confirmed.');
  if (run || deployment) return finish('unconfirmed', 'GitHub has not reported a successful Pages deployment for this commit.');
  return branch === 'main'
    ? finish('not-found', 'No matching workflow or Pages deployment has been recorded yet.')
    : finish('not-applicable', 'Only updates to main automatically trigger this Pages workflow.');
}
