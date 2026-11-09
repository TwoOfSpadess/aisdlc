// Builds the release notes outline for build-docx.mjs, and the same notes as
// markdown for the GitHub Release, from the collected data and a hand-written
// narrative.
//
//   node release-outline.mjs --data <release.json> --narrative <narrative.json> --out <outline.json> --md <notes.md>
//
// narrative.json: { "title", "subtitle", "meta": [runs...], "blocks": [block...],
//   "notes": { "<item number>": "what a user or the team can now do" } }
// Blocks are as in build-docx.mjs, plus placeholders filled from the data:
//   { "auto": "delivered" | "waiting" | "notInRelease" | "facts" | "decisions" }
// "waiting" is for a draft: items that passed test but are not in production yet.

import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_BRANCH, REPO_URL, parseArgs } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
if (!args.data || !args.narrative || !args.out || !args.md) {
  console.error('Usage: node release-outline.mjs --data <release.json> --narrative <narrative.json> --out <outline.json> --md <notes.md>');
  process.exit(1);
}
const data = JSON.parse(readFileSync(args.data, 'utf8'));
const narrative = JSON.parse(readFileSync(args.narrative, 'utf8'));

const link = (i) => ({ text: `#${i.number} ${i.title}`, url: i.url ?? `${REPO_URL}/issues/${i.number}` });
const prLinks = (i) => i.pulls.flatMap((p, k) => [k ? ', ' : '', { text: `#${p.number}`, url: p.url }]);
const epicOf = (i) => data.epics.find((e) => e.number === i.parent?.number);
const byEpic = (items) => {
  const groups = new Map();
  for (const i of items) {
    const key = epicOf(i)?.title ?? 'No epic';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
};

// Delivered and waiting items get a "What it means" column from the narrative notes;
// items not in the release are listed with their status only.
function itemTable(items, third, withNotes = true) {
  if (!items.length) return [{ p: 'None.' }];
  const rows = [];
  for (const [epic, list] of byEpic(items)) {
    for (const i of list.sort((a, b) => a.number - b.number)) {
      rows.push([epic, [link(i)], ...(withNotes ? [narrative.notes?.[i.number] ?? ''] : []), third(i)]);
    }
  }
  const columns = withNotes
    ? [{ title: 'Epic', width: 1.8 }, { title: 'Item', width: 2.6 }, { title: 'What it means', width: 3.4 }, { title: third.title, width: 1.2 }]
    : [{ title: 'Epic', width: 2.4 }, { title: 'Item', width: 4.6 }, { title: third.title, width: 2 }];
  return [{ table: { columns, rows } }];
}
const built = Object.assign((i) => (i.pulls.length ? prLinks(i) : ''), { title: 'Built in' });
const status = Object.assign((i) => i.status ?? 'No status', { title: 'Status' });

const delivered = () => itemTable(data.items.filter((i) => i.delivery === 'delivered'), built);
const waiting = () => itemTable(data.items.filter((i) => i.delivery === 'waiting'), built);
const notInRelease = () => itemTable(data.items.filter((i) => ['open', 'dropped'].includes(i.delivery)), status, false);

function facts() {
  const n = (d) => data.items.filter((i) => i.delivery === d).length;
  const tags = data.productionTags;
  const rows = [
    ['Delivered', String(n('delivered')), 'Live in production, or finished work that does not deploy.'],
    ['Waiting for production', String(n('waiting')), 'Passed test, not yet released.'],
    ['Not in this release', String(n('open') + n('dropped')), 'Still in progress, or moved out.'],
    ['Pull requests', String(new Set(data.items.flatMap((i) => i.pulls.map((p) => p.number))).size), 'Merged pull requests that built these items.'],
    ['Production releases', tags.length ? `${tags.length} (${tags[0]} to ${tags.at(-1)})` : 'none yet', 'Tagged production deployments since the release began.'],
    ['Decision records', String(data.decisions.length), 'Decisions recorded since the release began.'],
  ];
  return [{ table: { columns: [{ title: 'Measure', width: 1.8 }, { title: 'Count', width: 2.4 }, { title: 'What it means', width: 4.8 }], rows } }];
}

function decisions() {
  if (!data.decisions.length) return [{ p: 'No decision records in this release.' }];
  return [{ bullets: data.decisions.map((d) => [{ text: `Decision ${d.number}`, url: `${REPO_URL}/blob/${DEFAULT_BRANCH}/${d.path}` }, `: ${d.title}`]) }];
}

const AUTO = { delivered, waiting, notInRelease, facts, decisions };
const blocks = narrative.blocks.flatMap((b) => (b.auto ? AUTO[b.auto]() : [b]));
const outline = { title: narrative.title, subtitle: narrative.subtitle, meta: narrative.meta, blocks };
writeFileSync(args.out, JSON.stringify(outline, null, 2));

// The same outline as markdown, for the GitHub Release body.
const runsMd = (runs) => (typeof runs === 'string' ? runs : runs.map((r) => (typeof r === 'string' ? r
  : r.url ? `[${r.text}](${r.url})` : r.b ? `**${r.b}**` : r.i ? `_${r.i}_` : r.text ?? '')).join(''));
const cellMd = (c) => (c?.lines ? c.lines.map(runsMd).join('<br>') : c?.runs !== undefined ? runsMd(c.runs) : runsMd(c ?? ''))
  .replace(/\|/g, '\\|').replace(/\n/g, '<br>');
const md = [`# ${outline.title}`, '', `_${outline.subtitle}_`, ''];
if (outline.meta) for (const m of outline.meta) md.push(runsMd(m), '');
for (const b of blocks) {
  if (b.h1) md.push(`## ${b.h1}`, '');
  else if (b.h2) md.push(`### ${b.h2}`, '');
  else if (b.p) md.push(runsMd(b.p), '');
  else if (b.note) md.push(`> ${runsMd(b.note)}`, '');
  else if (b.bullets) md.push(...b.bullets.map((x) => `- ${runsMd(x)}`), '');
  else if (b.table) {
    md.push(`| ${b.table.columns.map((c) => c.title).join(' | ')} |`, `|${b.table.columns.map(() => ' --- ').join('|')}|`);
    md.push(...b.table.rows.map((r) => `| ${r.map(cellMd).join(' | ')} |`), '');
  }
}
writeFileSync(args.md, md.join('\n'));
console.log(`Outline written to ${args.out} (${blocks.length} blocks); markdown to ${args.md}`);
