import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, evaluate } from '../plugins/aisdlc/lib/policy.mjs';
import { config } from './helpers.mjs';

const cfg = config();
const attended = { unattended: false, task: null, stage: null, draftOnly: false };
const daily = { unattended: true, task: 'aisdlc-build-daily', stage: 'build', draftOnly: false };
const ctx = (personId, run = attended, extra = {}) => ({
  cfg, person: personId ? cfg.people[personId] : null, run, currentBranch: 'feat/x', prBase: () => 'dev', changedOwned: [], ...extra,
});
const d = (c, action) => evaluate(c, action).decision;

test('a human gate asks its owner, blocks everyone else, and is never unattended', () => {
  const approve = { kind: 'pr-approve', pr: 5 };
  assert.equal(d(ctx('devi'), approve), 'ask');
  assert.equal(d(ctx('pat'), approve), 'block');
  assert.equal(d(ctx(null), approve), 'block');
  assert.equal(d(ctx('devi', daily), approve), 'block');
  assert.match(evaluate(ctx('pat'), approve).reason, /owned by Devi \(@devi-dev\)/);
});

test('closing as Done and publishing a release are gates', () => {
  assert.equal(d(ctx('pat'), { kind: 'issue-close' }), 'ask');
  assert.equal(d(ctx('devi'), { kind: 'issue-close' }), 'block');
  assert.equal(d(ctx('devi'), { kind: 'release-create' }), 'ask');
  assert.equal(d(ctx('pat'), { kind: 'issue-delete' }), 'block');
  assert.equal(d(ctx('pat'), { kind: 'issue-reopen' }), 'ask');
});

test('merging into the first stage is allowed; a promotion is the release owner\'s gate', () => {
  assert.equal(d(ctx('devi'), { kind: 'pr-merge', pr: 1 }), 'allow');
  assert.equal(d(ctx('devi', daily), { kind: 'pr-merge', pr: 1 }), 'block', 'no merge-dev in the standing approval');
  const promotion = ctx('devi', attended, { prBase: () => 'main' });
  assert.equal(d(promotion, { kind: 'pr-merge', pr: 2 }), 'ask');
  assert.equal(d(ctx('pat', attended, { prBase: () => 'main' }), { kind: 'pr-merge', pr: 2 }), 'block');
  assert.equal(d(ctx('devi', attended, { prBase: () => null }), { kind: 'pr-merge', pr: null }), 'ask', 'unknown base is treated as a promotion');
});

test('board moves follow the status owners, and gates ask', () => {
  assert.equal(d(ctx('pat'), { kind: 'board-move', optionId: 'o-rfd' }), 'ask');
  assert.equal(d(ctx('devi'), { kind: 'board-move', optionId: 'o-rfd' }), 'block');
  assert.equal(d(ctx('devi'), { kind: 'board-move', status: 'in dev' }), 'allow');
  assert.equal(d(ctx(null), { kind: 'board-move', status: 'In Dev' }), 'block', 'someone not in the config');
  assert.equal(d(ctx('pat'), { kind: 'board-move', status: 'Changes Requested' }), 'allow');
  assert.equal(d(ctx('devi'), { kind: 'board-move', status: 'Changes Requested' }), 'block');
  assert.equal(d(ctx('devi', daily), { kind: 'board-move', status: 'in-dev' }), 'allow', 'standing approval has move-card');
  assert.equal(d(ctx('devi', daily), { kind: 'board-move', status: 'done' }), 'block');
  assert.equal(d(ctx('devi'), { kind: 'board-move', optionId: null }), 'ask', 'an unknown target is treated as a gate');
});

test('stage branches change only through pull requests, and history is never rewritten', () => {
  assert.equal(d(ctx('devi'), { kind: 'push', branch: 'feat/x', force: false }), 'allow');
  assert.equal(d(ctx('devi'), { kind: 'push', branch: 'dev', force: false }), 'block');
  assert.equal(d(ctx('devi', attended, { currentBranch: 'main' }), { kind: 'push', branch: null, force: false }), 'block');
  assert.equal(d(ctx('devi'), { kind: 'push', branch: 'feat/x', force: true }), 'block');
  assert.equal(d(ctx('devi'), { kind: 'push', branch: '*', force: false }), 'block');
  assert.equal(d(ctx('devi', daily), { kind: 'push', branch: 'feat/x', force: false }), 'allow');
});

test('owned paths change only in their owners\' sessions, never unattended', () => {
  assert.equal(d(ctx('pat'), { kind: 'write-path', path: 'AGENTS.md' }), 'allow');
  assert.equal(d(ctx('devi'), { kind: 'write-path', path: 'AGENTS.md' }), 'block');
  assert.equal(d(ctx('devi'), { kind: 'write-path', path: 'docs/decisions/0001-x.md' }), 'allow');
  assert.equal(d(ctx('pat'), { kind: 'write-path', path: 'docs/decisions/0001-x.md' }), 'block');
  assert.equal(d(ctx('devi'), { kind: 'write-path', path: 'src/app.ts' }), 'allow');
  assert.equal(d(ctx('pat', daily), { kind: 'write-path', path: '.aisdlc/config.json' }), 'block');
  assert.match(evaluate(ctx('devi'), { kind: 'write-path', path: 'AGENTS.md' }).reason, /comment on the related Issue/);
});

test('a commit is blocked while someone else\'s owned files are changed', () => {
  const changed = [{ file: 'AGENTS.md', area: 'governance', owners: ['pat'] }];
  assert.equal(d(ctx('devi', attended, { changedOwned: changed }), { kind: 'commit' }), 'block');
  assert.equal(d(ctx('pat', attended, { changedOwned: changed }), { kind: 'commit' }), 'allow');
  assert.equal(d(ctx('devi', daily), { kind: 'commit' }), 'allow');
  assert.equal(d(ctx('devi', { ...daily, task: 'aisdlc-verify-daily' }), { kind: 'commit' }), 'block');
});

test('an unattended run writes only what its standing approval lists', () => {
  assert.equal(d(ctx('devi', daily), { kind: 'comment' }), 'allow');
  assert.equal(d(ctx('devi', daily), { kind: 'pr-create' }), 'allow');
  assert.equal(d(ctx('devi', daily), { kind: 'issue-create' }), 'block');
  assert.equal(d(ctx('devi', daily), { kind: 'gh-write', what: 'gh api POST x' }), 'block');
  const draftOnly = { ...daily, task: 'draft-only-test-pass', draftOnly: true };
  assert.equal(d(ctx('pat', draftOnly), { kind: 'comment' }), 'block');
  assert.equal(d(ctx('devi', { ...daily, task: null }), { kind: 'comment' }), 'block');
});

test('Issue structure belongs to intake and specify owners', () => {
  assert.equal(d(ctx('pat'), { kind: 'issue-edit' }), 'allow');
  assert.equal(d(ctx('devi'), { kind: 'issue-edit' }), 'ask');
  assert.equal(d(ctx('devi', daily), { kind: 'issue-edit' }), 'block');
});

test('secret files are blocked for everyone', () => {
  assert.equal(d(ctx('pat'), { kind: 'secret-file' }), 'block');
});

test('decide: any block wins, then asks are combined, else allow', () => {
  assert.equal(decide(ctx('devi'), []).decision, 'allow');
  assert.equal(decide(ctx('devi'), [{ kind: 'comment' }, { kind: 'pr-approve' }]).decision, 'ask');
  assert.equal(decide(ctx('devi'), [{ kind: 'pr-approve' }, { kind: 'push', branch: 'main' }]).decision, 'block');
});
