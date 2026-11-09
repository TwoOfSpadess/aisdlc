// Bootstrap, the CI gates, the guard and the audit, against a fake GitHub CLI.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applyBootstrap, planBootstrap, readBoardIds, rulesetBody } from '../plugins/aisdlc/lib/bootstrap.mjs';
import { prNumberFrom, readEvent, runAudit, runGates, runGuard } from '../plugins/aisdlc/lib/ci.mjs';
import { remoteChecks } from '../plugins/aisdlc/lib/doctor.mjs';
import { normalize } from '../plugins/aisdlc/lib/config.mjs';
import { init } from '../plugins/aisdlc/lib/scaffold.mjs';
import { STATUSES } from '../plugins/aisdlc/lib/board.mjs';
import { config, fakeGh, ghError, rawConfig, tempRepo } from './helpers.mjs';

const quiet = () => {};
const fields = [
  { id: 'F-status', name: 'Status', options: STATUSES.map((s) => ({ id: `o-${s.key}`, name: s.name })) },
  { id: 'F-prio', name: 'Priority' }, { id: 'F-size', name: 'Size' },
];

test('bootstrap plans only what is missing, and creates the board with its IDs', () => {
  const raw = rawConfig();
  delete raw.board;
  const cfg = normalize(raw);
  const { gh, calls } = fakeGh([
    ['label list', [{ name: 'bug', color: 'd73a4a', description: 'Something does not work as specified' }]],
    ['api repos/acme/widgets/branches/dev', { name: 'dev' }],
    ['api repos/acme/widgets/branches/', ghError('HTTP 404: Not Found')],
    ['api repos/acme/widgets/rulesets', []],
    ['api repos/acme/widgets/git/ref/heads/main', { object: { sha: 'abc' } }],
    ['api users/acme', { type: 'Organization' }],
    ['project create', { number: 3, id: 'PVT_x', url: 'https://github.com/orgs/acme/projects/3' }],
    ['project field-list', { fields }],
    ['api repos/acme/widgets', { default_branch: 'main', delete_branch_on_merge: true }],
  ]);
  const steps = planBootstrap({ cfg, gh, setDefaultBranch: true });
  const whats = steps.map((s) => s.what);
  assert.equal(whats.filter((w) => w.startsWith('Create label')).length, 9, 'the existing bug label is left alone');
  assert.ok(whats.includes('Create branch "test" from "main"'));
  assert.ok(!whats.some((w) => w.includes('branch "dev"')));
  assert.ok(whats.includes('Make "dev" the default branch'));
  assert.ok(whats.some((w) => w.startsWith('Turn off "Automatically delete head branches"')));
  assert.ok(whats.some((w) => w.startsWith('Create the board')));
  assert.ok(whats.some((w) => w.startsWith('Create ruleset')));
  assert.equal(calls.filter((c) => /create|edit|POST|PATCH/.test(c.args.join(' '))).length, 0, 'planning changes nothing');
  const patch = applyBootstrap(steps, quiet);
  assert.equal(patch.board.number, 3);
  assert.equal(patch.board.ownerType, 'Organization');
  assert.equal(patch.board.statusOptions['ready-for-dev'], 'o-ready-for-dev');
  assert.deepEqual(patch.board.fields, { priority: 'F-prio', size: 'F-size' });
  const ruleset = calls.find((c) => c.args.includes('repos/acme/widgets/rulesets') && c.args.includes('POST'));
  assert.deepEqual(JSON.parse(ruleset.input).conditions.ref_name.include, ['refs/heads/dev', 'refs/heads/test', 'refs/heads/main']);
  const mutation = calls.find((c) => c.args.includes('graphql'));
  assert.equal(JSON.parse(mutation.input).variables.options.length, 10);
});

test('bootstrap on a plan without rulesets runs flag-only', () => {
  const cfg = config();
  const { gh } = fakeGh([
    ['label list', []],
    ['api repos/acme/widgets/branches/', { name: 'x' }],
    ['api repos/acme/widgets/rulesets', ghError('HTTP 403: Upgrade to GitHub Pro or make this repository public')],
    ['api repos/acme/widgets', { default_branch: 'dev' }],
  ]);
  const steps = planBootstrap({ cfg, gh });
  const skip = steps.find((s) => s.skip);
  assert.match(skip.what, /flag-only/);
  const lines = [];
  applyBootstrap(steps.filter((s) => s.skip || s.what.startsWith('Create label "epic"')), (l) => lines.push(l));
  assert.ok(lines.some((l) => l.startsWith('skip')));
});

test('an optional step refused by the plan is skipped; any other failure stops', () => {
  const forbidden = { what: 'r', optional: true, run: () => { throw ghError('HTTP 403 Forbidden'); } };
  assert.deepEqual(applyBootstrap([forbidden], quiet), {});
  assert.throws(() => applyBootstrap([{ what: 'x', run: () => { throw ghError('HTTP 500'); } }], quiet));
});

test('the ruleset requires code-owner review only for a team', () => {
  assert.equal(rulesetBody(config()).rules.find((r) => r.type === 'pull_request').parameters.require_code_owner_review, true);
  const solo = normalize(rawConfig({ solo: { allowSelfSignoff: true } }));
  assert.equal(rulesetBody(solo).rules.find((r) => r.type === 'pull_request').parameters.require_code_owner_review, false);
  assert.equal(readBoardIds([]).statusFieldId, undefined);
});

const SHA = 'f'.repeat(40);
const prRoutes = (extra = []) => [
  ...extra,
  ['pulls/5/reviews', [[{ user: { login: 'devi-dev' }, state: 'APPROVED', commit_id: SHA }]]],
  ['issues/5/comments', [[]]],
  ['pulls/5/files', [[{ filename: 'src/a.ts' }]]],
  ['api repos/acme/widgets/pulls/5', { base: { ref: 'dev' }, head: { ref: 'feat/x', sha: SHA }, user: { login: 'pat-po' }, draft: false, state: 'open', body: 'Refs #1\n## AI involvement\n- [x] None\n## Evidence\nnpm test passed' }],
];

test('ci gates posts four statuses on the head commit', () => {
  const { gh, calls } = fakeGh(prRoutes());
  const results = runGates({ cfg: config(), gh, event: { name: 'pull_request_target', payload: { pull_request: { number: 5 } }, repo: 'acme/widgets' }, log: quiet });
  assert.equal(results['aisdlc/sign-off'].state, 'success');
  const posts = calls.filter((c) => c.args.includes(`repos/acme/widgets/statuses/${SHA}`));
  assert.deepEqual(posts.map((c) => c.args.find((a) => a.startsWith('context=')).slice(8)),
    ['aisdlc/sign-off', 'aisdlc/protected-paths', 'aisdlc/promotion', 'aisdlc/evidence']);
});

test('ci gates finds the pull request for each trigger, and skips the rest', () => {
  assert.equal(prNumberFrom('issue_comment', { issue: { number: 5, pull_request: {} } }), 5);
  assert.equal(prNumberFrom('issue_comment', { issue: { number: 5 } }), null);
  assert.equal(prNumberFrom('workflow_run', { workflow_run: { pull_requests: [{ number: 9 }] } }), 9);
  assert.equal(prNumberFrom('workflow_run', { workflow_run: { pull_requests: [] } }), null);
  const { gh, calls } = fakeGh(prRoutes([[(j) => j === 'api repos/acme/widgets/pulls/5', { state: 'closed', base: { ref: 'dev' }, head: { ref: 'x', sha: SHA }, user: { login: 'x' } }]]));
  runGates({ cfg: config(), gh, event: { name: 'issue_comment', payload: { issue: { number: 5, pull_request: {} } }, repo: 'acme/widgets' }, log: quiet });
  assert.equal(calls.filter((c) => c.args.join(' ').includes('statuses')).length, 0);
  assert.equal(runGates({ cfg: config(), gh, event: { name: 'push', payload: {}, repo: 'a/b' }, log: quiet }), undefined);
});

test('readEvent reads the GitHub event file', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'aisdlc-event-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'e.json'), '{"pull_request":{"number":2}}');
  const event = readEvent({ GITHUB_EVENT_NAME: 'pull_request_target', GITHUB_EVENT_PATH: path.join(dir, 'e.json'), GITHUB_REPOSITORY: 'a/b' });
  assert.equal(event.payload.pull_request.number, 2);
});

test('guard opens an Issue for a direct push, and stays quiet for a merged PR', () => {
  const direct = fakeGh([['commits/', []]]);
  runGuard({ cfg: config(), gh: direct.gh, event: { repo: 'acme/widgets', payload: { ref: 'refs/heads/main', after: SHA, forced: false, sender: { login: 'devi-dev' } } }, log: quiet, wait: quiet });
  const issue = direct.calls.find((c) => c.args[0] === 'issue' && c.args[1] === 'create');
  assert.match(issue.args.join(' '), /'main' received a direct push/);
  const merged = fakeGh([['commits/', [{ base: { ref: 'main' }, merged_at: '2026-11-01' }]]]);
  runGuard({ cfg: config(), gh: merged.gh, event: { repo: 'acme/widgets', payload: { ref: 'refs/heads/main', after: SHA, forced: false } }, log: quiet, wait: quiet });
  assert.equal(merged.calls.filter((c) => c.args[0] === 'issue').length, 0);
});

test('audit reports moves and merges to one Issue', () => {
  const moveData = { repository: { i1: { timelineItems: { nodes: [
    { createdAt: '2026-11-05T00:00:00Z', previousStatus: 'Refining', status: 'Ready for Dev', actor: { login: 'devi-dev' }, project: { number: 1 } },
    { createdAt: '2026-11-05T00:00:00Z', previousStatus: 'Refining', status: 'Ready for Dev', actor: { login: 'devi-dev' }, project: { number: 2 } },
  ] } } } };
  const { gh, calls } = fakeGh(prRoutes([
    ['issue list --repo acme/widgets --state all', [{ number: 1 }]],
    ['api graphql', { data: moveData }],
    ['pr list', [{ number: 5, baseRefName: 'dev' }, { number: 6, baseRefName: 'gh-pages' }]],
    ['issue list --repo acme/widgets --state open', [{ number: 42 }]],
  ]));
  const lines = [];
  runAudit({ cfg: config(), gh, days: 7, now: new Date('2026-11-09T00:00:00Z'), log: (l) => lines.push(l) });
  assert.match(lines[0], /1 board move\(s\) and 0 merge\(s\)/);
  const comment = calls.find((c) => c.args[0] === 'issue' && c.args[1] === 'comment');
  assert.equal(comment.args[2], '42', 'adds to the open findings Issue');
  const quietRun = fakeGh([['issue list', []], ['pr list', []]]);
  runAudit({ cfg: config(), gh: quietRun.gh, log: (l) => lines.push(l) });
  assert.match(lines.at(-1), /nothing found/);
});

test('doctor --remote compares GitHub with the config', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  init(repo.dir, { github: 'pat-po' });
  const { gh } = fakeGh([
    ['label list', [{ name: 'epic' }, { name: 'story' }, { name: 'bug' }, { name: 'decision' }]],
    ['branches/', { name: 'x' }],
    ['rulesets', ghError('HTTP 403 Forbidden')],
  ]);
  const results = remoteChecks(repo.dir, gh);
  assert.ok(results.find((r) => r.label === 'Labels exist').ok);
  assert.equal(results.find((r) => r.label === 'Board is set up').ok, false);
  assert.match(results.at(-1).label, /flag-only/);
});
