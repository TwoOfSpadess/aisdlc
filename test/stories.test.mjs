import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { classify } from '../plugins/aisdlc/lib/commands.mjs';
import { applyStories, checkPolicy, epicBody, planStories, storyBody, validateProposal } from '../plugins/aisdlc/lib/stories.mjs';
import { init } from '../plugins/aisdlc/lib/scaffold.mjs';
import { GhError } from '../plugins/aisdlc/lib/gh.mjs';
import { config, fakeGh, tempRepo } from './helpers.mjs';

const ghErrorWith = (stderr) => new GhError(['project', 'item-add'], stderr, 1);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXAMPLE = path.resolve(HERE, '../plugins/aisdlc/skills/discovery/example-proposal.json');
const SCRIPT = path.resolve(HERE, '../plugins/aisdlc/skills/discovery/scripts/create-stories.mjs');
const example = () => JSON.parse(readFileSync(EXAMPLE, 'utf8'));
const approved = () => ({ ...example(), approval: { by: 'pat-po', at: '2026-11-09' } });
const cfg = config();

test('the shipped example proposal is valid', () => {
  assert.deepEqual(validateProposal(example()), []);
  assert.match(validateProposal(example(), { forApply: true }).join('\n'), /approval\.by and approval\.at are required/);
});

test('validation names what a story is missing', () => {
  const p = example();
  p.stories[0] = { key: 'S1', epic: 'E9', title: 'x', criteria: [], confidence: 'maybe', evidence: [] };
  p.stories.push({ ...p.stories[1] });
  const errors = validateProposal(p).join('\n');
  for (const want of [/persona is required/, /want is required/, /soThat is required/, /at least one acceptance criterion/,
    /epic "E9" is not an epic key/, /confidence must be/, /needs evidence/, /key "S2" is used twice/]) {
    assert.match(errors, want);
  }
  assert.deepEqual(validateProposal(null), ['the proposal must be a JSON object']);
});

test('a story body reads like the story form, with its evidence and confidence', () => {
  const p = approved();
  const body = storyBody(p.stories[0], p);
  assert.match(body, /### The story\n\n\*\*As\*\* a dispatcher\n\*\*I want\*\* to see all/);
  assert.match(body, /### Acceptance criteria\n\n- \[ \] The list shows every job/);
  assert.match(body, /- \[ \] A job that gets assigned leaves the list without a reload \(inferred\)/);
  assert.match(body, /### Open questions\n\n- \[ \] Should cancelled jobs appear/);
  assert.match(body, /> "Every night I'm merging three spreadsheets and I always miss one\." \(Dispatcher \(Maria\), 00:04:12\)/);
  assert.match(body, /Confidence:\*\* stated by participants/);
  assert.match(body, /approved by pat-po on 2026-11-09\.$/);
  const inferred = storyBody(p.stories[1], p);
  assert.match(inferred, /None raised in the meeting\./);
  assert.match(inferred, /inferred from the discussion, not stated outright/);
  assert.match(epicBody(p.epics[0], p), /### Outcome\n\nA dispatcher builds/);
});

test('the plan lists epics then stories and marks what is done', () => {
  const plan = planStories(example(), { S1: { number: 3 } });
  assert.deepEqual(plan.map((s) => `${s.kind}:${s.key}:${s.done}`), ['epic:E1:false', 'epic:E2:true', 'story:S1:true', 'story:S2:false']);
});

function githubFake() {
  let next = 40;
  return fakeGh([
    ['issue create', () => `https://github.com/acme/widgets/issues/${(next += 1)}\n`],
    [(j) => /^api repos\/acme\/widgets\/issues\/\d+$/.test(j), (args) => ({ id: 9000 + Number(args[1].split('/').pop()) })],
    ['project item-add', { id: 'PVTI_x' }],
  ]);
}

test('apply creates epics first, links each story to its epic, and puts all in Backlog', () => {
  const { gh, calls } = githubFake();
  const saves = [];
  const done = applyStories({ cfg, gh, proposal: approved(), save: (r) => saves.push(r) });
  assert.deepEqual(done, {
    E1: { number: 41, url: 'https://github.com/acme/widgets/issues/41', onBoard: true },
    E2: { number: 12, existing: true },
    S1: { number: 42, url: 'https://github.com/acme/widgets/issues/42', onBoard: true, linked: true },
    S2: { number: 43, url: 'https://github.com/acme/widgets/issues/43', onBoard: true, linked: true },
  });
  const creates = calls.filter((c) => c.args[1] === 'create');
  assert.deepEqual(creates.map((c) => c.args[c.args.indexOf('--title') + 1]), ['Dispatchers can plan a day\'s jobs', 'See every unassigned job for a day', 'Warn before double-booking a technician']);
  assert.ok(creates[1].args.join(' ').includes('--label story --label ai-assisted'));
  assert.match(creates[1].input, /### The story/);
  const links = calls.filter((c) => c.args.join(' ').includes('/sub_issues'));
  assert.deepEqual(links.map((c) => `${c.args[3]} ${c.args.at(-1)}`), [
    'repos/acme/widgets/issues/41/sub_issues sub_issue_id=9042',
    'repos/acme/widgets/issues/12/sub_issues sub_issue_id=9043',
  ]);
  const backlog = calls.filter((c) => c.args.includes('item-edit'));
  assert.equal(backlog.length, 3);
  assert.ok(backlog.every((c) => c.args.includes('backlog-id')));
  assert.equal(saves.length, 9, 'results saved after every Issue and every step');
});

test('a story already on the board (GitHub auto-adds sub-issues) still gets Backlog', () => {
  const p = approved();
  const { gh, calls } = fakeGh([
    ['issue create', 'https://github.com/acme/widgets/issues/42\n'],
    ['project item-add', ghErrorWith('GraphQL: Content already exists in this project (addProjectV2ItemById)')],
    ['project item-list', { items: [{ id: 'PVTI_found', content: { url: 'https://github.com/acme/widgets/issues/42' } }] }],
  ]);
  const single = { ...p, epics: [], stories: [{ ...p.stories[0], epic: undefined }] };
  applyStories({ cfg, gh, proposal: single, wait: () => {} });
  const edit = calls.find((c) => c.args.includes('item-edit'));
  assert.ok(edit.args.includes('PVTI_found'));
});

test('a run that stopped after creating a story resumes without a duplicate', () => {
  const p = approved();
  const partial = {
    E1: { number: 41, url: 'u41', onBoard: true }, E2: { number: 12, existing: true },
    S1: { number: 42, url: 'https://github.com/acme/widgets/issues/42' },
  };
  const { gh, calls } = githubFake();
  const done = applyStories({ cfg, gh, proposal: p, results: partial });
  assert.equal(calls.filter((c) => c.args[1] === 'create').length, 1, 'only S2 is created');
  assert.deepEqual(done.S1, { number: 42, url: 'https://github.com/acme/widgets/issues/42', onBoard: true, linked: true });
});

test('apply resumes: a second run creates nothing', () => {
  const first = githubFake();
  const done = applyStories({ cfg, gh: first.gh, proposal: approved() });
  const second = githubFake();
  assert.deepEqual(applyStories({ cfg, gh: second.gh, proposal: approved(), results: done }), done);
  assert.equal(second.calls.length, 0);
});

test('the creator follows the same policy as the hook', () => {
  assert.equal(checkPolicy({ cfg, email: 'pat@example.com', env: {} }).decision, 'allow');
  assert.equal(checkPolicy({ cfg, email: 'nobody@example.com', env: {} }).decision, 'block', 'someone not in the config');
  assert.equal(checkPolicy({ cfg, email: 'pat@example.com', env: { AISDLC_UNATTENDED: '1', AISDLC_TASK: 'aisdlc-intake-discovery' } }).decision, 'block', 'no standing approval');
  assert.deepEqual(classify('node "C:/x/skills/discovery/scripts/create-stories.mjs" p.json --apply').map((a) => a.kind), ['issue-create', 'board-move']);
  assert.deepEqual(classify('node create-stories.mjs p.json'), [], 'a dry run changes nothing');
});

test('the script validates, plans and refuses to apply without approval', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  init(repo.dir, { github: 'pat-po' });
  const proposalFile = path.join(repo.dir, 'stories.json');
  writeFileSync(proposalFile, JSON.stringify(example()));
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo.dir, encoding: 'utf8' });
  const dry = run(proposalFile);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /new {3}story S1: See every unassigned job for a day \(epic E1\)/);
  assert.match(dry.stdout, /done {2}epic {2}E2: #12 \(existing\)/);
  assert.match(dry.stdout, /3 to create\. Every story goes to Backlog/);
  const refused = run(proposalFile, '--apply');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /approval\.by and approval\.at are required/);
  assert.match(run().stderr, /Usage/);
});
