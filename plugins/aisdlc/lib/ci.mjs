// The CI side: fetch what the gates need from GitHub, evaluate, and post the result as
// commit statuses on the pull request's head commit. The aisdlc workflows run this from
// the default branch's .aisdlc copy, never from the pull request, so a PR can't change
// the rules it is checked against.

import { readFileSync } from 'node:fs';
import { checkMerges, checkMoves, renderFindings } from './audit.mjs';
import { evaluateAll, evaluateGuard } from './gates.mjs';

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function readEvent(env = process.env) {
  return { name: env.GITHUB_EVENT_NAME, payload: JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')), repo: env.GITHUB_REPOSITORY };
}

// The pull request an event is about, or null.
export function prNumberFrom(name, payload) {
  if (payload.pull_request) return payload.pull_request.number;
  if (name === 'issue_comment') return payload.issue?.pull_request ? payload.issue.number : null;
  if (name === 'workflow_run') return payload.workflow_run?.pull_requests?.[0]?.number ?? null;
  return null;
}

export function fetchPr(gh, repo, number) {
  const p = gh.json(['api', `repos/${repo}/pulls/${number}`]);
  return { number, base: p.base.ref, head: p.head.ref, headRepo: p.head.repo?.full_name ?? null, headSha: p.head.sha, author: p.user.login, draft: p.draft, body: p.body ?? '', state: p.state };
}

export function fetchPrDetails(gh, repo, number) {
  return {
    reviews: gh.paginate(`repos/${repo}/pulls/${number}/reviews`).map((r) => ({ user: r.user?.login, state: r.state, commitId: r.commit_id })),
    comments: gh.paginate(`repos/${repo}/issues/${number}/comments`).map((c) => ({ user: c.user?.login, body: c.body })),
    files: gh.paginate(`repos/${repo}/pulls/${number}/files`).map((f) => ({ filename: f.filename, previous_filename: f.previous_filename })),
  };
}

export function postStatus(gh, repo, sha, context, { state, description }) {
  gh.text(['api', '-X', 'POST', `repos/${repo}/statuses/${sha}`,
    '-f', `state=${state}`, '-f', `context=${context}`, '-f', `description=${description.slice(0, 140)}`]);
}

export function runGates({ cfg, gh, event, log = console.log }) {
  const number = prNumberFrom(event.name, event.payload);
  if (!number) return log('No pull request in this event. Nothing to check.');
  const pr = fetchPr(gh, event.repo, number);
  if (pr.state !== 'open') return log(`PR #${number} is ${pr.state}. Nothing to check.`);
  const results = evaluateAll({ cfg, pr, ...fetchPrDetails(gh, event.repo, number) });
  for (const [context, result] of Object.entries(results)) {
    postStatus(gh, event.repo, pr.headSha, context, result);
    log(`${context}: ${result.state} - ${result.description}`);
  }
  return results;
}

export function runGuard({ cfg, gh, event, log = console.log, wait = sleep }) {
  const branch = event.payload.ref.replace('refs/heads/', '');
  const sha = event.payload.after;
  let merged = 0;
  // GitHub can take a few seconds to link a fresh merge commit to its pull request.
  const createdOnly = event.payload.created && (event.payload.commits ?? []).length === 0;
  for (let attempt = 1; attempt <= 4 && !createdOnly; attempt += 1) {
    const pulls = gh.json(['api', `repos/${event.repo}/commits/${sha}/pulls`]) ?? [];
    merged = pulls.filter((p) => p.base.ref === branch && p.merged_at).length;
    if (merged || event.payload.forced) break;
    if (attempt < 4) wait(15000);
  }
  const problem = evaluateGuard({
    cfg, branch, forced: event.payload.forced, mergedPrCount: merged,
    created: Boolean(event.payload.created), newCommits: (event.payload.commits ?? []).length,
  });
  if (!problem) return log('Landed through a merged pull request. Nothing to report.');
  const actor = event.payload.sender?.login ?? 'someone';
  gh.text(['issue', 'create', '--repo', event.repo, '--title', `aisdlc: '${branch}' ${problem}`, '--body',
    `**@${actor}** pushed \`${sha.slice(0, 7)}\` to \`${branch}\`, and it ${problem}.\n\n`
    + 'Changes to stage branches arrive only by pull request. If this was deliberate (an emergency fix), say why here; '
    + `if it was a mistake, revert it through a pull request. The governance owners close this Issue.\n\nChanges: ${event.payload.compare ?? ''}`]);
  return log(`Opened an Issue: '${branch}' ${problem}.`);
}

const TIMELINE = (n) => `i${n}: issue(number: ${n}) { timelineItems(first: 100, since: $since, itemTypes: [PROJECT_V2_ITEM_STATUS_CHANGED_EVENT]) {
  nodes { ... on ProjectV2ItemStatusChangedEvent { createdAt previousStatus status actor { login } project { number } } } } }`;

export function fetchMoves(cfg, gh, since) {
  const [owner, name] = cfg.project.repo.split('/');
  const issues = gh.json(['issue', 'list', '--repo', cfg.project.repo, '--state', 'all', '--limit', '1000',
    '--search', `updated:>=${since.slice(0, 10)}`, '--json', 'number']) ?? [];
  const moves = [];
  for (let i = 0; i < issues.length; i += 25) {
    const chunk = issues.slice(i, i + 25);
    const data = gh.graphql(`query($since: DateTime!) { repository(owner: "${owner}", name: "${name}") { ${chunk.map((x) => TIMELINE(x.number)).join('\n')} } }`, { since });
    for (const x of chunk) {
      for (const e of data.repository[`i${x.number}`]?.timelineItems.nodes ?? []) {
        if (e.project?.number !== cfg.board?.number) continue;
        moves.push({ issue: x.number, actor: e.actor?.login ?? 'ghost', from: e.previousStatus, to: e.status, at: e.createdAt });
      }
    }
  }
  return moves;
}

export function fetchMerges(cfg, gh, since) {
  const prs = gh.json(['pr', 'list', '--repo', cfg.project.repo, '--state', 'merged', '--limit', '300',
    '--search', `merged:>=${since.slice(0, 10)}`, '--json', 'number,baseRefName']) ?? [];
  return prs.filter((p) => cfg.environments.branches.includes(p.baseRefName)).map((p) => {
    const pr = fetchPr(gh, cfg.project.repo, p.number);
    const { reviews, comments } = fetchPrDetails(gh, cfg.project.repo, p.number);
    return { ...pr, draft: false, reviews, comments };
  });
}

export function runAudit({ cfg, gh, days = 7, now = new Date(), log = console.log }) {
  const since = new Date(now.getTime() - days * 86400000).toISOString();
  const moves = cfg.board?.number ? checkMoves(cfg, fetchMoves(cfg, gh, since)) : [];
  const merges = checkMerges(cfg, fetchMerges(cfg, gh, since));
  if (!moves.length && !merges.length) return log(`aisdlc audit: nothing found since ${since.slice(0, 10)}.`);
  const body = renderFindings({ moves, merges, since: since.slice(0, 10) });
  const open = gh.json(['issue', 'list', '--repo', cfg.project.repo, '--state', 'open', '--search', 'in:title "aisdlc audit findings"', '--json', 'number']) ?? [];
  if (open[0]) gh.text(['issue', 'comment', String(open[0].number), '--repo', cfg.project.repo, '--body', body]);
  else gh.text(['issue', 'create', '--repo', cfg.project.repo, '--title', 'aisdlc audit findings', '--body', body]);
  return log(`aisdlc audit: ${moves.length} board move(s) and ${merges.length} merge(s) need attention.`);
}
