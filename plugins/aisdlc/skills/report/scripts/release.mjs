// Collects what the release notes for one release milestone need, read-only,
// and writes it as one JSON file.
//
//   node release.mjs --milestone "Release 1 – Trip Spine" --out <file.json>
//
// It works on a release that is still open (a draft) as well as a finished one.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { OWNER, REPO, DEFAULT_BRANCH, parseArgs, gh, graphql, git, boardItems } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
if (!args.milestone || !args.out) {
  console.error('Usage: node release.mjs --milestone "<milestone title>" --out file.json');
  process.exit(1);
}

// Delivered: live in production, or finished work that never deploys (Done).
const DELIVERED = ['In Prod', 'Done'];
const WAITING = ['Ready for Prod'];

const milestone = JSON.parse(gh(['api', `repos/${OWNER}/${REPO}/milestones?state=all&per_page=100`]))
  .find((m) => m.title === args.milestone);
if (!milestone) {
  console.error(`No milestone called "${args.milestone}".`);
  process.exit(1);
}

const board = boardItems();
const epics = board.filter((i) => i.labels.includes('epic'));
const items = board.filter((i) => i.milestone === milestone.title && !i.labels.includes('epic'));

// The pull requests that built each item: merged into dev, and named after it
// (branch "feat/70-..." or a title ending "(#70)"). Promotion pull requests are left out.
const pulls = {};
for (let k = 0; k < items.length; k += 20) {
  const chunk = items.slice(k, k + 20);
  const body = chunk.map((i) => `i${i.number}: issue(number: ${i.number}) {
    timelineItems(first: 100, itemTypes: [CROSS_REFERENCED_EVENT]) { nodes { ... on CrossReferencedEvent {
      source { ... on PullRequest { number title url merged mergedAt baseRefName headRefName } } } } } }`).join('\n');
  const d = graphql(`query { repository(owner: "${OWNER}", name: "${REPO}") { ${body} } }`);
  for (const i of chunk) {
    const named = (p) => new RegExp(`(^|/)${i.number}-`).test(p.headRefName) || p.title.trim().endsWith(`(#${i.number})`);
    pulls[i.number] = d.repository[`i${i.number}`].timelineItems.nodes
      .map((n) => n.source)
      .filter((p) => p?.number && p.merged && p.baseRefName === DEFAULT_BRANCH && named(p) && p.mergedAt >= milestone.created_at)
      .map(({ number, title, url, mergedAt }) => ({ number, title, url, mergedAt }));
  }
}

const delivery = (i) => (DELIVERED.includes(i.status) || (i.state === 'CLOSED' && i.stateReason === 'COMPLETED')
  ? 'delivered' : WAITING.includes(i.status) ? 'waiting' : i.state === 'CLOSED' ? 'dropped' : 'open');

// Production releases: every production deploy is tagged release-YYYY-MM-DD-<commit> (docs/environments.md).
const tags = JSON.parse(gh(['api', `repos/${OWNER}/${REPO}/git/matching-refs/tags/release-`]))
  .map((t) => t.ref.replace('refs/tags/', ''))
  .filter((name) => name.slice(8, 18) >= milestone.created_at.slice(0, 10))
  .sort();

const deployments = JSON.parse(gh(['api', `repos/${OWNER}/${REPO}/deployments?environment=production&per_page=100`, '--paginate']))
  .filter((d) => d.created_at >= milestone.created_at);

// Decision records on dev that were first added after the milestone was created
// (following renames, so a renumbered record keeps its original date).
git(['fetch', '--quiet', 'origin', DEFAULT_BRANCH]);
const quiet = (argv) => execFileSync('git', argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const decisions = git(['ls-tree', '--name-only', `origin/${DEFAULT_BRANCH}`, 'docs/decisions/'])
  .split('\n').map((l) => l.trim()).filter((l) => /^docs\/decisions\/\d{3}-.*\.md$/.test(l))
  .map((path) => ({
    number: path.match(/(\d{3})-/)[1], path,
    title: quiet(['show', `origin/${DEFAULT_BRANCH}:${path}`]).split('\n')[0].replace(/^#\s*/, '').replace(/^\d{3}\s*[—-]\s*/, '').replace(/`/g, ''),
    addedAt: quiet(['log', `origin/${DEFAULT_BRANCH}`, '--follow', '--diff-filter=A', '--format=%cI', '--', path]).trim().split('\n').pop(),
  }))
  .filter((d) => d.addedAt && new Date(d.addedAt) >= new Date(milestone.created_at));

const out = {
  collectedAt: new Date().toISOString(),
  milestone: { number: milestone.number, title: milestone.title, url: milestone.html_url, state: milestone.state,
    description: milestone.description, createdAt: milestone.created_at, closedAt: milestone.closed_at },
  epics: epics.map((e) => ({ number: e.number, title: e.title, url: e.url })),
  items: items.map((i) => ({ number: i.number, title: i.title, url: i.url, state: i.state, stateReason: i.stateReason,
    status: i.status, labels: i.labels, parent: i.parent, closedAt: i.closedAt, delivery: delivery(i), pulls: pulls[i.number] })),
  productionTags: tags,
  productionDeployments: deployments.length,
  decisions: decisions.sort((a, b) => a.number.localeCompare(b.number)),
};
writeFileSync(args.out, JSON.stringify(out, null, 2));
const count = (d) => out.items.filter((i) => i.delivery === d).length;
console.log(`${milestone.title} (${milestone.state}): ${out.items.length} items; delivered ${count('delivered')}, `
  + `waiting for production ${count('waiting')}, still open ${count('open')}, dropped ${count('dropped')}. `
  + `Production tags: ${tags.length}. Decision records: ${decisions.length}. Written to ${args.out}`);
