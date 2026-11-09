// Collects everything the weekly status report needs for one period, read-only,
// and writes it as one JSON file.
//
//   node collect.mjs --from 2026-10-12 --to 2026-10-18 --out <file.json> [--overlap 10]
//
// --from and --to are calendar days in this computer's local time zone; the
// period runs from the start of --from to the end of --to. Either can carry a
// local time instead (2026-11-02T14:22), to start or end a period mid-day.
// --overlap widens it by that many minutes on both sides, so nothing falls
// between two reports.
//
// Board moves do not change an Issue's updatedAt, so board items are found from
// each Issue's own timeline (status changes, comments, closings and so on), not
// from updatedAt.

import { writeFileSync } from 'node:fs';
import { OWNER, REPO, PROJECT, DEFAULT_BRANCH, parseArgs, gh, graphql, git, boardItems } from './lib.mjs';

const DEPLOY_ENVS = ['test', 'production'];

const args = parseArgs(process.argv.slice(2));
if (!args.from || !args.to || !args.out) {
  console.error('Usage: node collect.mjs --from YYYY-MM-DD --to YYYY-MM-DD --out file.json [--overlap minutes]');
  process.exit(1);
}
const overlapMs = Number(args.overlap ?? 10) * 60_000;
const withTime = (day, time) => new Date(day.includes('T') ? day : `${day}T${time}`);
const periodStart = withTime(args.from, '00:00:00');
const periodEnd = withTime(args.to, '23:59:59.999');
if (isNaN(periodStart) || isNaN(periodEnd)) {
  console.error('--from and --to take YYYY-MM-DD or YYYY-MM-DDTHH:MM (local time).');
  process.exit(1);
}
const since = new Date(periodStart.getTime() - overlapMs);
const until = new Date(periodEnd.getTime() + overlapMs);
const inWindow = (iso) => iso && new Date(iso) >= since && new Date(iso) <= until;

// 2. What happened to each Issue in the period, from its own timeline. Events
//    after the period are kept too, to work out how things stood when it ended.
const TIMELINE = `
  timelineItems(first: 100, since: $since, itemTypes: [ISSUE_COMMENT, CLOSED_EVENT, REOPENED_EVENT,
    PROJECT_V2_ITEM_STATUS_CHANGED_EVENT, ADDED_TO_PROJECT_V2_EVENT, LABELED_EVENT, UNLABELED_EVENT,
    MILESTONED_EVENT, DEMILESTONED_EVENT, ASSIGNED_EVENT, UNASSIGNED_EVENT, SUB_ISSUE_ADDED_EVENT,
    SUB_ISSUE_REMOVED_EVENT, CONNECTED_EVENT, CROSS_REFERENCED_EVENT, RENAMED_TITLE_EVENT]) {
    nodes { __typename
      ... on IssueComment { createdAt url body author { login } }
      ... on ClosedEvent { createdAt stateReason actor { login } }
      ... on ReopenedEvent { createdAt actor { login } }
      ... on ProjectV2ItemStatusChangedEvent { createdAt previousStatus status actor { login } project { number } }
      ... on AddedToProjectV2Event { createdAt actor { login } }
      ... on LabeledEvent { createdAt label { name } actor { login } }
      ... on UnlabeledEvent { createdAt label { name } actor { login } }
      ... on MilestonedEvent { createdAt milestoneTitle actor { login } }
      ... on DemilestonedEvent { createdAt milestoneTitle actor { login } }
      ... on AssignedEvent { createdAt assignee { ... on User { login } } actor { login } }
      ... on UnassignedEvent { createdAt assignee { ... on User { login } } actor { login } }
      ... on SubIssueAddedEvent { createdAt subIssue { number title } actor { login } }
      ... on SubIssueRemovedEvent { createdAt subIssue { number title } actor { login } }
      ... on RenamedTitleEvent { createdAt previousTitle currentTitle actor { login } }
      ... on CrossReferencedEvent { createdAt source { __typename ... on PullRequest { number title url merged } ... on Issue { number title url } } }
    } }`;

function simplify(e) {
  const who = e.actor?.login ?? e.author?.login ?? null;
  const base = { type: e.__typename.replace(/Event$/, ''), at: e.createdAt, by: who };
  switch (e.__typename) {
    case 'IssueComment': return { ...base, url: e.url, text: e.body };
    case 'ClosedEvent': return { ...base, reason: e.stateReason };
    case 'ProjectV2ItemStatusChangedEvent':
      return e.project?.number === PROJECT ? { ...base, type: 'StatusChanged', from: e.previousStatus, to: e.status } : null;
    case 'LabeledEvent': case 'UnlabeledEvent': return { ...base, label: e.label?.name };
    case 'MilestonedEvent': case 'DemilestonedEvent': return { ...base, milestone: e.milestoneTitle };
    case 'AssignedEvent': case 'UnassignedEvent': return { ...base, assignee: e.assignee?.login };
    case 'SubIssueAddedEvent': case 'SubIssueRemovedEvent': return { ...base, subIssue: e.subIssue };
    case 'RenamedTitleEvent': return { ...base, from: e.previousTitle, to: e.currentTitle };
    case 'CrossReferencedEvent': return { ...base, source: e.source };
    default: return base;
  }
}

// GitHub quietly drops timeline items, with no error, when one query asks for too
// many Issues: at 20 per query, status moves went missing. Keep this small.
const ISSUES_PER_QUERY = 5;

function timelines(numbers) {
  const out = {};
  for (let i = 0; i < numbers.length; i += ISSUES_PER_QUERY) {
    const chunk = numbers.slice(i, i + ISSUES_PER_QUERY);
    const body = chunk.map((n) => `i${n}: issue(number: ${n}) { ${TIMELINE} }`).join('\n');
    const d = graphql(
      `query($since: DateTime!) { repository(owner: "${OWNER}", name: "${REPO}") { ${body} } }`,
      { since: since.toISOString() },
    );
    for (const n of chunk) {
      const nodes = d.repository[`i${n}`]?.timelineItems.nodes ?? [];
      if (nodes.length === 100) console.warn(`Issue ${n}: 100 timeline items in the period; some may be missing.`);
      const all = nodes.map(simplify).filter(Boolean);
      out[n] = { inPeriod: all.filter((e) => inWindow(e.at)), after: all.filter((e) => new Date(e.at) > until) };
    }
  }
  return out;
}

// 3. Pull requests merged in the period, with the files they changed.
function mergedPulls() {
  const q = `repo:${OWNER}/${REPO} is:pr is:merged merged:${since.toISOString().slice(0, 19)}Z..${until.toISOString().slice(0, 19)}Z`;
  const pulls = [];
  let after = null;
  do {
    const d = graphql(
      `query($q: String!, $after: String) { search(query: $q, type: ISSUE, first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { ... on PullRequest { number title url mergedAt baseRefName headRefName author { login }
          mergeCommit { oid }
          closingIssuesReferences(first: 10) { nodes { number title } }
          files(first: 100) { totalCount nodes { path additions deletions changeType } } } } } }`,
      after ? { q, after } : { q },
    );
    for (const p of d.search.nodes) {
      pulls.push({
        number: p.number, title: p.title, url: p.url, mergedAt: p.mergedAt, base: p.baseRefName,
        head: p.headRefName, author: p.author?.login, mergeCommit: p.mergeCommit?.oid,
        closes: p.closingIssuesReferences.nodes,
        filesTotal: p.files.totalCount, files: p.files.nodes,
      });
    }
    after = d.search.pageInfo.hasNextPage ? d.search.pageInfo.endCursor : null;
  } while (after);
  return pulls.sort((a, b) => a.mergedAt.localeCompare(b.mergedAt));
}

// 4. Commits that landed on the first stage branch in the period (first parent only: one line per
//    merge or direct push), cross-checked against the merged pull requests.
function devCommits(pulls) {
  git(['fetch', '--quiet', 'origin', DEFAULT_BRANCH]);
  const log = git(['log', `origin/${DEFAULT_BRANCH}`, '--first-parent', `--since=${since.toISOString()}`,
    `--until=${until.toISOString()}`, '--format=%H%x09%cI%x09%an%x09%s']);
  const byMerge = new Map(pulls.filter((p) => p.base === DEFAULT_BRANCH).map((p) => [p.mergeCommit, p.number]));
  const commits = log.trim().split('\n').filter(Boolean).map((line) => {
    const [sha, at, author, subject] = line.split('\t');
    return { sha, at, author, subject, pull: byMerge.get(sha) ?? null };
  });
  const onDev = new Set(commits.map((c) => c.sha));
  return {
    commits,
    directPushes: commits.filter((c) => c.pull === null),
    pullsIntoDevMissingFromLog: pulls.filter((p) => p.base === DEFAULT_BRANCH && !onDev.has(p.mergeCommit)).map((p) => p.number),
  };
}

// 5. Deployments to test and production in the period, with their outcome.
function deployments() {
  const all = JSON.parse(gh(['api', `repos/${OWNER}/${REPO}/deployments?per_page=100`, '--paginate']));
  return all
    .filter((d) => DEPLOY_ENVS.includes(d.environment) && inWindow(d.created_at))
    .map((d) => {
      const statuses = JSON.parse(gh(['api', `repos/${OWNER}/${REPO}/deployments/${d.id}/statuses`]));
      const last = statuses[0];
      return { environment: d.environment, ref: d.ref, sha: d.sha, at: d.created_at, by: d.creator?.login,
        outcome: last?.state ?? 'unknown', url: last?.log_url ?? last?.environment_url ?? null };
    })
    .sort((a, b) => a.at.localeCompare(b.at));
}

// 6. Each milestone, with counts by board status as the period ended, and what closed in it.
// How an Issue stood when the period ended: undo the changes made since.
function atPeriodEnd(item, after) {
  const first = (types) => after.find((e) => types.includes(e.type));
  const status = first(['StatusChanged']);
  const closing = first(['Closed', 'Reopened']);
  const ms = first(['Milestoned', 'Demilestoned']);
  return {
    status: status ? status.from : item.status,
    state: closing ? (closing.type === 'Closed' ? 'OPEN' : 'CLOSED') : item.state,
    milestone: ms ? (ms.type === 'Milestoned' ? null : ms.milestone) : item.milestone,
  };
}

function milestones(items) {
  const list = JSON.parse(gh(['api', `repos/${OWNER}/${REPO}/milestones?state=all&per_page=100`]));
  return list.map((m) => {
    const mine = items.filter((i) => i.end.milestone === m.title && new Date(i.createdAt) <= until);
    const byStatus = {};
    for (const i of mine) byStatus[i.end.status ?? 'No status'] = (byStatus[i.end.status ?? 'No status'] ?? 0) + 1;
    return { number: m.number, title: m.title, state: m.state, url: m.html_url, description: m.description,
      // Counts as the period ended, not as of today.
      open: mine.filter((i) => i.end.state === 'OPEN').length,
      closed: mine.filter((i) => i.end.state === 'CLOSED').length, byStatus,
      closedInPeriod: mine.filter((i) => inWindow(i.closedAt)).map((i) => i.number) };
  });
}

// Issues that are not on the board but were touched since the period began, so
// nothing is missed. Their updatedAt is a fair filter: they have no board moves.
function offBoardIssues(onBoard) {
  const list = JSON.parse(gh(['issue', 'list', '--repo', `${OWNER}/${REPO}`, '--state', 'all', '--limit', '1000',
    '--search', `updated:>=${since.toISOString().slice(0, 10)}`,
    '--json', 'number,title,url,state,stateReason,createdAt,closedAt,labels,milestone,assignees']));
  return list.filter((i) => !onBoard.has(i.number)).map((i) => ({
    number: i.number, title: i.title, url: i.url, state: i.state, stateReason: i.stateReason,
    createdAt: i.createdAt, closedAt: i.closedAt, status: null, onBoard: false,
    labels: i.labels.map((l) => l.name), milestone: i.milestone?.title ?? null, parent: null,
    assignees: i.assignees.map((a) => a.login),
  }));
}

const board = boardItems().map((i) => ({ ...i, onBoard: true }));
const items = [...board, ...offBoardIssues(new Set(board.map((i) => i.number)))];
const events = timelines(items.map((i) => i.number));
for (const i of items) i.end = atPeriodEnd(i, events[i.number]?.after ?? []);
const changed = items
  .map((i) => ({ ...i, createdInPeriod: inWindow(i.createdAt), events: events[i.number]?.inPeriod ?? [] }))
  .filter((i) => i.createdInPeriod || i.events.length > 0);
const pulls = mergedPulls();

// 7. Work in flight when the period ended, and since when each item has sat in
//    its status, for the flow line (in progress, waiting for test, oldest waiting).
const IN_FLIGHT = ['In Dev', 'Changes Requested', 'Ready for Test', 'In Test', 'Ready for Prod'];
function inFlight() {
  const open = board.filter((i) => IN_FLIGHT.includes(i.end.status) && i.end.state === 'OPEN');
  const entered = {};
  for (let k = 0; k < open.length; k += ISSUES_PER_QUERY) {
    const chunk = open.slice(k, k + ISSUES_PER_QUERY);
    const body = chunk.map((i) => `i${i.number}: issue(number: ${i.number}) { timelineItems(last: 50, itemTypes: [PROJECT_V2_ITEM_STATUS_CHANGED_EVENT]) {
      nodes { ... on ProjectV2ItemStatusChangedEvent { createdAt project { number } } } } }`).join('\n');
    const d = graphql(`query { repository(owner: "${OWNER}", name: "${REPO}") { ${body} } }`);
    for (const i of chunk) {
      const moves = d.repository[`i${i.number}`].timelineItems.nodes
        .filter((e) => e.project?.number === PROJECT && new Date(e.createdAt) <= until);
      entered[i.number] = moves.at(-1)?.createdAt ?? null;
    }
  }
  return open.map((i) => ({ number: i.number, title: i.title, url: i.url, status: i.end.status,
    milestone: i.end.milestone, labels: i.labels, parent: i.parent, enteredStatusAt: entered[i.number] }));
}

const report = {
  period: { from: args.from, to: args.to, since: since.toISOString(), until: until.toISOString(), overlapMinutes: overlapMs / 60_000 },
  collectedAt: new Date().toISOString(),
  boardItemsTotal: board.length,
  changedItems: changed,
  mergedPulls: pulls,
  dev: devCommits(pulls),
  deployments: deployments(),
  milestones: milestones(items),
  inFlight: inFlight(),
  epics: board.filter((i) => i.labels.includes('epic')).map((i) => ({ number: i.number, title: i.title, url: i.url })),
};
writeFileSync(args.out, JSON.stringify(report, null, 2));
console.log(`Board items: ${board.length}, changed in period: ${changed.length}, merged PRs: ${pulls.length}, ` +
  `dev commits: ${report.dev.commits.length}, deployments: ${report.deployments.length}. Written to ${args.out}`);
