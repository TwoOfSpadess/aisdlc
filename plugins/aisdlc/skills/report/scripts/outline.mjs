// Builds the report outline for build-docx.mjs from the collected data and a
// hand-written narrative.
//
//   node outline.mjs --data <collected.json> --narrative <narrative.json> --out <outline.json>
//
// narrative.json: { "title", "subtitle", "meta": [runs...], "blocks": [block...],
//   "health": { "<milestone title>": { "rating": "Green|Yellow|Red", "reason": "..." } },
//   "epicNotes": { "<epic number>": "plain-words line" } }
// Blocks are as in build-docx.mjs, plus placeholders that this script fills from
// the data: { "auto": "health" | "releases" | "epics" | "flow" | "raid" }.
// The report summarises; it never lists every changed item.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_BRANCH, REPO_URL } from './lib.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => {
  if (a.startsWith('--')) pairs.push([a.slice(2), all[i + 1]]);
  return pairs;
}, []));
if (!args.data || !args.narrative || !args.out) {
  console.error('Usage: node outline.mjs --data <collected.json> --narrative <narrative.json> --out <outline.json>');
  process.exit(1);
}
const data = JSON.parse(readFileSync(args.data, 'utf8'));
const narrative = JSON.parse(readFileSync(args.narrative, 'utf8'));

const RAID = ['risk', 'assumption', 'problem', 'decision', 'action-item'];
const until = new Date(data.period.until);

const link = (i) => ({ text: `#${i.number} ${i.title}`, url: i.url ?? `${REPO_URL}/issues/${i.number}` });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
function releaseNumber(title) { return Number(title.match(/Release (\d+)/)?.[1] ?? 99); }

// What each status move means for progress. An item counts once per kind.
const KINDS = [
  ['refined', 'Finished refinement', (m) => m.to === 'Ready for Dev' && ['Refining', 'Backlog', '', null].includes(m.from)],
  ['flagged', 'Flagged back to refining', (m) => m.to === 'Refining' && ['Ready for Dev', 'In Dev'].includes(m.from)],
  ['started', 'Started build', (m) => m.to === 'In Dev'],
  ['toTest', 'Went to test', (m) => m.to === 'Ready for Test'],
  ['passed', 'Passed test', (m) => ['Ready for Prod', 'In Prod', 'Done'].includes(m.to) && ['Ready for Test', 'In Test'].includes(m.from)],
  ['sentBack', 'Sent back after test', (m) => m.to === 'Changes Requested'],
  ['toProd', 'Reached production', (m) => m.to === 'In Prod'],
  ['done', 'Moved to Done', (m) => m.to === 'Done'],
];
function kindsOf(item) {
  const moves = item.events.filter((e) => e.type === 'StatusChanged');
  return new Set(KINDS.filter(([, , test]) => moves.some(test)).map(([k]) => k));
}
function tally(items) {
  const t = Object.fromEntries(KINDS.map(([k]) => [k, 0]));
  for (const i of items) for (const k of kindsOf(i)) t[k] += 1;
  return t;
}
const work = data.changedItems.filter((i) => !i.labels.includes('epic') && !RAID.includes(i.labels.find((l) => RAID.includes(l))));

// Health colours: the cell is shaded in the rating's own colour.
const HEALTH_FILL = { Green: '92D050', Yellow: 'FFFF00', Red: 'FF5050' };

function health() {
  const rows = Object.entries(narrative.health ?? {})
    .sort(([a], [b]) => releaseNumber(a) - releaseNumber(b))
    .map(([title, h]) => {
      const m = data.milestones.find((x) => x.title === title);
      return [[m ? { text: title, url: m.url } : title], { runs: h.rating, fill: HEALTH_FILL[h.rating], bold: true }, h.reason];
    });
  return [{ table: { columns: [{ title: 'Release', width: 2.4 }, { title: 'Health', width: 0.9 }, { title: 'Why', width: 6 }], rows } },
    { p: [{ i: 'Health is based on flow, not dates. Green: moving. Yellow: slowed by stuck items or open questions. Red: blocked.' }] }];
}

function releases() {
  const ms = [...data.milestones].sort((a, b) => releaseNumber(a.title) - releaseNumber(b.title))
    .map((m) => ({ m, t: tally(work.filter((i) => i.end.milestone === m.title)) }))
    .filter(({ t }) => Object.values(t).some((n) => n > 0));
  const shown = KINDS.filter(([k]) => ms.some(({ t }) => t[k] > 0));
  const done = (m) => `${m.byStatus.Done ?? 0} of ${Object.values(m.byStatus).reduce((s, n) => s + n, 0)}`;
  return [{ table: {
    columns: [{ title: 'Release', width: 2.4 }, ...shown.map(([, label]) => ({ title: label, width: 1 })), { title: 'Total done at week end', width: 1.1 }],
    rows: ms.map(({ m, t }) => [[{ text: m.title, url: m.url }], ...shown.map(([k]) => String(t[k])), done(m)]),
  } }, { p: 'Every column except the last counts stories and spikes that made that move this week. One item can '
    + 'count in several columns: a story that went from Refining to Ready for Dev, then In Dev, then Ready for Test '
    + 'counts under Finished refinement, Started build and Went to test. The last column is a snapshot: everything '
    + 'in Done at the end of the week, including items finished in earlier weeks, out of all items in the release.' }];
}

function counts(t, created) {
  const parts = KINDS.filter(([k]) => t[k] > 0).map(([k, label]) => `${label}: ${t[k]}`);
  if (created) parts.unshift(`New stories: ${created}`);
  return parts;
}

function epics() {
  const byEpic = new Map();
  for (const i of work) {
    if (!i.parent) continue;
    if (!byEpic.has(i.parent.number)) byEpic.set(i.parent.number, []);
    byEpic.get(i.parent.number).push(i);
  }
  const rows = [];
  for (const e of [...data.epics].sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }))) {
    const items = byEpic.get(e.number) ?? [];
    const lines = counts(tally(items), items.filter((i) => i.createdInPeriod).length);
    const note = narrative.epicNotes?.[e.number];
    if (!lines.length && !note) continue;
    rows.push([[{ text: `#${e.number}`, url: e.url }], e.title, note ?? '', { lines: lines.length ? lines : ['none'] }]);
  }
  return [{ table: {
    columns: [{ title: 'Ref', width: 0.6 }, { title: 'Epic', width: 2 }, { title: 'What moved this week', width: 3.8 }, { title: 'Moves this week', width: 2.6 }],
    rows,
  } }];
}

function flow() {
  const by = (statuses) => data.inFlight.filter((i) => statuses.includes(i.status));
  const days = (i) => Math.floor((until - new Date(i.enteredStatusAt)) / 86_400_000);
  const oldest = [...data.inFlight].filter((i) => i.enteredStatusAt).sort((a, b) => days(b) - days(a))[0];
  const deploys = (env) => data.deployments.filter((d) => d.environment === env && d.outcome === 'success').length;
  const rows = [
    ['Finished', String(work.filter((i) => kindsOf(i).has('done')).length), 'Items that moved to Done this week.'],
    ['In progress', String(by(['In Dev', 'Changes Requested']).length), 'Being built or reworked at week end.'],
    ['Waiting for test', String(by(['Ready for Test', 'In Test']).length), 'Built and on test, waiting for the product owner to test.'],
    ['Waiting for production', String(by(['Ready for Prod']).length), 'Passed test, waiting for a production release.'],
    ['Oldest waiting', oldest ? plural(days(oldest), 'day') : 'none', oldest ? `The longest any in-flight item had sat in its status (${oldest.status}).` : 'Nothing in flight.'],
    ['Deployments', `${deploys('test')} to test, ${deploys('production')} to production`, 'Successful deployments this week.'],
    ['Merged pull requests', String(data.mergedPulls.length), 'Code and document changes merged this week.'],
  ];
  return [{ table: { columns: [{ title: 'Measure', width: 1.8 }, { title: 'This week', width: 1.8 }, { title: 'What it means', width: 5.4 }], rows } }];
}

function decisionTitle(path) {
  try {
    const text = execFileSync('git', ['show', `origin/${DEFAULT_BRANCH}:${path}`], { encoding: 'utf8' });
    return text.split('\n')[0].replace(/^#\s*/, '').replace(/^\d{3}\s*[—-]\s*/, '').replace(/`/g, '');
  } catch { return path.split('/').pop(); }
}

function raid() {
  const raidOf = (i) => i.labels.find((l) => RAID.includes(l));
  const raidItems = data.changedItems.filter(raidOf);
  const closed = raidItems.filter((i) => i.events.some((e) => e.type === 'Closed'));
  const created = raidItems.filter((i) => i.createdInPeriod);
  const records = [];
  for (const p of data.mergedPulls.filter((x) => x.base === DEFAULT_BRANCH)) {
    for (const f of p.files.filter((x) => x.changeType === 'ADDED' && /^docs\/decisions\/\d{3}-/.test(x.path))) {
      const n = f.path.match(/(\d{3})-/)[1];
      records.push([{ text: `Decision ${n}`, url: `${REPO_URL}/blob/${DEFAULT_BRANCH}/${f.path}` }, `: ${decisionTitle(f.path)}`]);
    }
  }
  const blocks = [{ h2: 'Decisions made' }];
  blocks.push(records.length ? { bullets: records } : { p: 'No new decision records this week.' });
  blocks.push({ h2: 'RAID items closed' });
  blocks.push(closed.length ? { bullets: closed.map((i) => [link(i), ` (${raidOf(i)})`]) } : { p: 'No RAID items were closed this week.' });
  blocks.push({ h2: 'New RAID items' });
  blocks.push(created.length ? { bullets: created.map((i) => [link(i), ` (${raidOf(i)})`]) } : { p: 'No new RAID items this week.' });
  return blocks;
}

const AUTO = { health, releases, epics, flow, raid };
const blocks = narrative.blocks.flatMap((b) => (b.auto ? AUTO[b.auto]() : [b]));
writeFileSync(args.out, JSON.stringify({ title: narrative.title, subtitle: narrative.subtitle, meta: narrative.meta, blocks }, null, 2));
console.log(`Outline written to ${args.out} (${blocks.length} blocks)`);
