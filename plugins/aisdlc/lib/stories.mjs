// Turns an approved discovery proposal (epics and user stories as JSON) into GitHub
// Issues: epics first, then each story as a sub-issue of its epic, each added to the
// board in Backlog. It plans first and applies only when asked. It is resumable: keys
// already in the results are skipped, so a run that stopped part-way can run again.
//
// Stories land in Backlog, never Ready for Dev: refining them is the specify owner's job.

import { personByEmail } from './config.mjs';
import { decide } from './policy.mjs';
import { detectRun } from './run.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;
const strList = (v) => Array.isArray(v) && v.every(nonEmpty);

export function validateProposal(p, { forApply = false } = {}) {
  if (!isObj(p)) return ['the proposal must be a JSON object'];
  const errors = [];
  if (!isObj(p.source) || !nonEmpty(p.source.title) || !nonEmpty(p.source.date)) errors.push('source.title and source.date are required');
  const epics = Array.isArray(p.epics) ? p.epics : [];
  const stories = Array.isArray(p.stories) ? p.stories : [];
  if (!stories.length) errors.push('"stories" must list at least one story');
  const epicKeys = new Set();
  epics.forEach((e, i) => {
    if (!nonEmpty(e?.key)) errors.push(`epics[${i}].key is required`);
    else if (epicKeys.has(e.key)) errors.push(`epic key "${e.key}" is used twice`);
    else epicKeys.add(e.key);
    if (!Number.isInteger(e?.existing) && !nonEmpty(e?.title)) errors.push(`epics[${i}] needs a title, or "existing": <issue number>`);
  });
  const storyKeys = new Set();
  stories.forEach((s, i) => {
    const at = `stories[${i}]${nonEmpty(s?.key) ? ` (${s.key})` : ''}`;
    if (!nonEmpty(s?.key)) errors.push(`stories[${i}].key is required`);
    else if (storyKeys.has(s.key) || epicKeys.has(s.key)) errors.push(`key "${s.key}" is used twice`);
    else storyKeys.add(s.key);
    for (const f of ['title', 'persona', 'want', 'soThat']) if (!nonEmpty(s?.[f])) errors.push(`${at}.${f} is required`);
    if (!strList(s?.criteria) || s.criteria.length === 0) errors.push(`${at} needs at least one acceptance criterion`);
    if (s?.epic !== undefined && !epicKeys.has(s.epic)) errors.push(`${at}.epic "${s.epic}" is not an epic key`);
    if (!['stated', 'inferred'].includes(s?.confidence)) errors.push(`${at}.confidence must be "stated" or "inferred"`);
    if (!Array.isArray(s?.evidence) || s.evidence.length === 0) errors.push(`${at} needs evidence: at least one quote from the meeting`);
  });
  if (forApply && !(isObj(p.approval) && nonEmpty(p.approval.by) && nonEmpty(p.approval.at))) {
    errors.push('approval.by and approval.at are required to apply: the intake owner approves the proposal first');
  }
  return errors;
}

const sourceLine = (p) => `Source: ${p.source.title}, ${p.source.date}${p.source.file ? `, transcript ${p.source.file}` : ''}. `
  + `Proposed by the aisdlc discovery skill; approved by ${p.approval?.by ?? '(not yet approved)'} on ${p.approval?.at ?? '-'}.`;

const quote = (e) => `> "${String(e.quote ?? '').trim()}" (${[e.speaker, e.at].filter(Boolean).join(', ')})`;
const checklist = (items) => items.map((x) => `- [ ] ${x}`).join('\n');

export function epicBody(epic, p) {
  return [
    '### Outcome', '', epic.outcome ?? '', '',
    ...(epic.scope ? ['### In scope and out of scope', '', epic.scope, ''] : []),
    sourceLine(p),
  ].join('\n');
}

export function storyBody(story, p) {
  const questions = story.openQuestions ?? [];
  return [
    '### The story', '', `**As** ${story.persona}`, `**I want** ${story.want}`, `**so that** ${story.soThat}`, '',
    '### What goes wrong today without it', '', story.why ?? '_Not said in the meeting._', '',
    '### Acceptance criteria', '', checklist(story.criteria), '',
    '### Open questions', '', questions.length ? checklist(questions) : 'None raised in the meeting.', '',
    ...(story.notes ? ['### Notes', '', story.notes, ''] : []),
    // A blank line between quotes, or Markdown runs them into one paragraph.
    '### Evidence from the discovery meeting', '', story.evidence.map(quote).join('\n\n'), '',
    story.confidence === 'inferred'
      ? '**Confidence:** inferred from the discussion, not stated outright. Confirm in refinement.'
      : '**Confidence:** stated by participants.',
    '',
    sourceLine(p),
  ].join('\n');
}

// What a run would do, in order: [{ key, kind, title, done }]
export function planStories(p, results = {}) {
  const epics = (p.epics ?? []).map((e) => ({
    key: e.key, kind: 'epic', title: e.existing ? `#${e.existing} (existing)` : e.title, done: Boolean(e.existing || results[e.key]),
  }));
  const stories = p.stories.map((s) => ({ key: s.key, kind: 'story', title: s.title, epic: s.epic ?? null, done: Boolean(results[s.key]) }));
  return [...epics, ...stories];
}

// The same check the hook makes, because a script's own gh calls are invisible to it.
export function checkPolicy({ cfg, email, env = process.env }) {
  const actions = [{ kind: 'issue-create' }, ...(cfg.board?.statusOptions?.backlog ? [{ kind: 'board-move', status: 'backlog' }] : [])];
  const ctx = { cfg, person: personByEmail(cfg, email), run: detectRun({ env }), currentBranch: null, prBase: () => null, changedOwned: [] };
  return decide(ctx, actions);
}

function createIssue(gh, repo, title, body, labels) {
  const url = gh.text(['issue', 'create', '--repo', repo, '--title', title, '--body-file', '-', ...labels.flatMap((l) => ['--label', l])], body).trim().split('\n').pop();
  const number = Number(url.match(/\/issues\/(\d+)/)?.[1]);
  if (!number) throw new Error(`Could not read the new Issue's number from: ${url}`);
  return { number, url };
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// The board item for an Issue already on the board. GitHub adds a sub-issue to its parent's
// board by itself, and its item list can lag a few seconds behind.
function findItem(cfg, gh, url, wait) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const list = gh.json(['project', 'item-list', String(cfg.board.number), '--owner', cfg.board.owner, '--limit', '1000', '--format', 'json']);
    const item = (list?.items ?? []).find((i) => i.content?.url === url);
    if (item) return item.id;
    if (attempt < 4) wait(3000);
  }
  throw new Error(`${url} is on the board but its item can't be found yet. Run again in a minute.`);
}

function addToBacklog(cfg, gh, url, wait) {
  if (!cfg.board?.number) return;
  let itemId;
  try {
    itemId = gh.json(['project', 'item-add', String(cfg.board.number), '--owner', cfg.board.owner, '--url', url, '--format', 'json'])?.id;
  } catch (err) {
    if (!/already exists/i.test(err.stderr ?? err.message)) throw err;
    itemId = findItem(cfg, gh, url, wait);
  }
  const backlog = cfg.board.statusOptions?.backlog;
  if (itemId && backlog) {
    gh.text(['project', 'item-edit', '--project-id', cfg.board.projectId, '--id', itemId,
      '--field-id', cfg.board.statusFieldId, '--single-select-option-id', backlog]);
  }
}

function linkSubIssue(gh, repo, parent, child) {
  const id = gh.json(['api', `repos/${repo}/issues/${child}`]).id;
  gh.text(['api', '-X', 'POST', `repos/${repo}/issues/${parent}/sub_issues`, '-F', `sub_issue_id=${id}`]);
}

// Creates what isn't created yet. Each Issue is recorded the moment it exists, and each
// later step (board, sub-issue link) as it completes, through `save`. So a run that stops
// part-way resumes where it stopped and never creates an Issue twice.
export function applyStories({ cfg, gh, proposal: p, results = {}, save = () => {}, log = () => {}, wait = pause }) {
  const repo = cfg.project.repo;
  let done = { ...results };
  const record = (key, patch) => {
    done = { ...done, [key]: { ...(done[key] ?? {}), ...patch } };
    save(done);
    return done[key];
  };
  const ensure = (key, title, body, labels) => done[key] ?? record(key, createIssue(gh, repo, title, body, labels));
  const onBoard = (key) => {
    if (!done[key].onBoard) {
      addToBacklog(cfg, gh, done[key].url, wait);
      record(key, { onBoard: true });
    }
  };
  for (const epic of p.epics ?? []) {
    if (epic.existing) {
      if (!done[epic.key]) record(epic.key, { number: epic.existing, existing: true });
      continue;
    }
    const fresh = !done[epic.key];
    ensure(epic.key, epic.title, epicBody(epic, p), ['epic', 'ai-assisted']);
    onBoard(epic.key);
    if (fresh) log(`epic  #${done[epic.key].number} ${epic.title}`);
  }
  for (const story of p.stories) {
    const fresh = !done[story.key];
    ensure(story.key, story.title, storyBody(story, p), ['story', 'ai-assisted']);
    onBoard(story.key);
    if (story.epic && !done[story.key].linked) {
      linkSubIssue(gh, repo, done[story.epic].number, done[story.key].number);
      record(story.key, { linked: true });
    }
    if (fresh) log(`story #${done[story.key].number} ${story.title}${story.epic ? ` (under #${done[story.epic].number})` : ''}`);
  }
  return done;
}
