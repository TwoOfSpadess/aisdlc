// Shared, read-only access to GitHub and git for the report scripts. The repo and the
// board come from the adopting repo's .aisdlc/config.json.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const CFG = JSON.parse(readFileSync(path.join(ROOT, '.aisdlc', 'config.json'), 'utf8'));
export const [OWNER, REPO] = CFG.project.repo.split('/');
export const PROJECT = CFG.board?.number ?? null;
export const PROJECT_NAME = CFG.project.name ?? REPO;
export const DEFAULT_BRANCH = CFG.environments?.branches?.[0] ?? 'dev';
const BOARD_OWNER = CFG.board?.owner ?? OWNER;
const OWNER_FIELD = CFG.board?.ownerType === 'User' ? 'user' : 'organization';
export const REPO_URL = `https://github.com/${OWNER}/${REPO}`;

export function parseArgs(argv) {
  return Object.fromEntries(argv.reduce((pairs, a, i, all) => {
    if (a.startsWith('--')) pairs.push([a.slice(2), all[i + 1]]);
    return pairs;
  }, []));
}

export function gh(argv, input) {
  return execFileSync('gh', argv, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
}
// The query goes in on stdin: batched queries are longer than Windows allows on a command line.
export function graphql(query, variables = {}) {
  const res = JSON.parse(gh(['api', 'graphql', '--input', '-'], JSON.stringify({ query, variables })));
  if (res.errors) throw new Error(JSON.stringify(res.errors));
  return res.data;
}
export function git(argv) {
  return execFileSync('git', argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

// Every board item that is an Issue, with its current status and the Issue's own fields.
// GitHub sometimes returns a short page (100 items, totalCount 0, no next page), so a read
// that does not add up is retried, and the script stops rather than report on part of the board.
export function boardItems() {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const read = readBoard();
    if (read.seen === read.total && read.total > 0) return read.items;
    console.warn(`Board read ${read.seen} of ${read.total} items (attempt ${attempt}); retrying.`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000 * attempt);
  }
  throw new Error('Could not read the whole board after 4 attempts; run again later.');
}

function readBoard() {
  const items = [];
  let after = null;
  let seen = 0;
  let total = 0;
  do {
    const d = graphql(
      `query($after: String) { ${OWNER_FIELD}(login: "${BOARD_OWNER}") { projectV2(number: ${PROJECT}) {
        items(first: 100, after: $after) { totalCount pageInfo { hasNextPage endCursor } nodes {
          status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
          content { __typename
            ... on Issue { number title url state stateReason createdAt closedAt
              labels(first: 20) { nodes { name } }
              milestone { number title }
              parent { number title }
              assignees(first: 5) { nodes { login } } }
            ... on PullRequest { number title url }
            ... on DraftIssue { title } } } } } } }`,
      after ? { after } : {},
    );
    const page = d[OWNER_FIELD].projectV2.items;
    total = page.totalCount;
    seen += page.nodes.length;
    for (const n of page.nodes) {
      if (n.content?.__typename !== 'Issue') continue;
      const c = n.content;
      items.push({
        number: c.number, title: c.title, url: c.url, state: c.state, stateReason: c.stateReason,
        createdAt: c.createdAt, closedAt: c.closedAt, status: n.status?.name ?? null,
        labels: c.labels.nodes.map((l) => l.name), milestone: c.milestone?.title ?? null,
        parent: c.parent ? { number: c.parent.number, title: c.parent.title } : null,
        assignees: c.assignees.nodes.map((a) => a.login),
      });
    }
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return { items, seen, total };
}
