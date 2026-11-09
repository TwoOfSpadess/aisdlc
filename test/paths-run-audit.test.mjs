import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkMerges, checkMoves, renderFindings } from '../plugins/aisdlc/lib/audit.mjs';
import { mayMove, moversFor, statusOf } from '../plugins/aisdlc/lib/board.mjs';
import { isSecretFile, matches, mergeCodeowners, ownerOfPath, parseCodeowners, renderCodeownersBlock } from '../plugins/aisdlc/lib/paths.mjs';
import { detectRun, scheduledTaskName, stageFromTask } from '../plugins/aisdlc/lib/run.mjs';
import { config } from './helpers.mjs';

const cfg = config();

test('path patterns are root-anchored; a trailing slash covers a directory', () => {
  assert.ok(matches('docs/decisions/0001.md', '/docs/decisions/'));
  assert.ok(matches('docs/decisions', '/docs/decisions/'));
  assert.ok(matches('AGENTS.md', '/AGENTS.md'));
  assert.ok(!matches('sub/AGENTS.md', '/AGENTS.md'));
  assert.ok(matches('.\\CLAUDE.md', 'CLAUDE.md'));
  assert.ok(!matches('x', ''));
});

test('the most specific owned area wins', () => {
  assert.equal(ownerOfPath(cfg, '.aisdlc/config.json').area, 'governance');
  assert.equal(ownerOfPath(cfg, 'docs/product/vision.md').area, 'specify');
  assert.equal(ownerOfPath(cfg, 'src/index.ts'), null);
});

test('CODEOWNERS: the generated block replaces only itself', () => {
  const block = renderCodeownersBlock(cfg);
  assert.match(block, /\/docs\/decisions\/\s+@devi-dev\s+# design/);
  const first = mergeCodeowners('/src/payments/ @acme/payments\n', cfg);
  assert.ok(first.startsWith('/src/payments/ @acme/payments'));
  assert.equal(mergeCodeowners(first, cfg), first, 'idempotent');
  assert.equal(mergeCodeowners('', cfg), `${block}\n`);
  const rules = parseCodeowners(first);
  assert.ok(rules.some((r) => r.pattern === '/AGENTS.md' && r.owners.includes('pat-po')));
});

test('secret files, but not their examples', () => {
  const patterns = cfg.secretFiles;
  assert.ok(isSecretFile('.env', patterns));
  assert.ok(isSecretFile('app/.env.production', patterns));
  assert.ok(isSecretFile('.dev.vars', patterns));
  assert.ok(!isSecretFile('.env.example', patterns));
  assert.ok(!isSecretFile('.dev.vars.example', patterns));
  assert.ok(!isSecretFile('environment.ts', patterns));
});

test('board: statuses by key or name, and who may move there', () => {
  assert.equal(statusOf('Ready for Dev').key, 'ready-for-dev');
  assert.equal(statusOf('ready_for_dev').key, 'ready-for-dev');
  assert.equal(statusOf('nope'), null);
  assert.equal(moversFor(cfg, 'in-dev'), 'anyone');
  assert.deepEqual([...moversFor(cfg, 'ready-for-prod')], ['pat']);
  assert.equal(moversFor(cfg, 'nope').size, 0);
  assert.ok(mayMove(cfg, 'devi', 'in-dev'));
  assert.ok(!mayMove(cfg, 'stranger', 'in-dev'));
});

const transcript = (text) => `${JSON.stringify({ type: 'user', message: { content: [{ type: 'text', text }] } }).replace('"type":"user"', '"type":"user"')}\n`;

test('runs: scheduled tasks and CI are unattended', () => {
  assert.equal(scheduledTaskName(transcript('<scheduled-task name="aisdlc-build-daily">go')), 'aisdlc-build-daily');
  assert.equal(scheduledTaskName(transcript('hello')), null);
  assert.equal(scheduledTaskName('not json "type":"user"'), null);
  assert.equal(stageFromTask('aisdlc-verify-nightly'), 'verify');
  assert.equal(stageFromTask('aisdlc-deploy-x'), null);
  assert.deepEqual(detectRun({ env: {}, transcriptHead: transcript('<scheduled-task name="draft-only-test">') }),
    { unattended: true, task: 'draft-only-test', stage: null, draftOnly: true });
  assert.deepEqual(detectRun({ env: { GITHUB_ACTIONS: 'true', AISDLC_TASK: 'aisdlc-build-ci' }, transcriptHead: '' }),
    { unattended: true, task: 'aisdlc-build-ci', stage: 'build', draftOnly: false });
  assert.equal(detectRun({ env: { AISDLC_UNATTENDED: '1' } }).draftOnly, true, 'an unnamed unattended run leaves drafts');
  assert.equal(detectRun({ env: {}, transcriptHead: '' }).unattended, false);
});

test('audit: moves by non-owners and bots are findings', () => {
  const moves = [
    { issue: 1, actor: 'pat-po', from: 'Refining', to: 'Ready for Dev', at: '2026-11-01T00:00:00Z' },
    { issue: 2, actor: 'devi-dev', from: 'Refining', to: 'Ready for Dev', at: '2026-11-01T00:00:00Z' },
    { issue: 3, actor: 'acme-agent[bot]', from: 'Ready for Dev', to: 'In Dev', at: '2026-11-01T00:00:00Z' },
    { issue: 4, actor: 'acme-agent[bot]', from: 'In Prod', to: 'Done', at: '2026-11-01T00:00:00Z' },
    { issue: 5, actor: 'stranger', from: 'Backlog', to: 'In Dev', at: '2026-11-01T00:00:00Z' },
    { issue: 6, actor: 'pat-po', from: 'X', to: 'Some Custom Status', at: '2026-11-01T00:00:00Z' },
  ];
  assert.deepEqual(checkMoves(cfg, moves).map((f) => f.issue), [2, 4, 5]);
});

test('audit: merges are re-checked for a valid sign-off', () => {
  const sha = 'a'.repeat(40);
  const merged = [
    { number: 7, base: 'dev', head: 'f', headSha: sha, author: 'x', draft: false, reviews: [{ user: 'devi-dev', state: 'APPROVED', commitId: sha }], comments: [] },
    { number: 8, base: 'dev', head: 'f', headSha: sha, author: 'x', draft: false, reviews: [], comments: [] },
  ];
  const findings = checkMerges(cfg, merged);
  assert.deepEqual(findings.map((f) => f.pr), [8]);
  const text = renderFindings({ moves: checkMoves(cfg, [{ issue: 2, actor: 'devi-dev', to: 'Done', at: '2026-11-01' }]), merges: findings, since: '2026-11-01' });
  assert.match(text, /PR #8 into dev/);
  assert.match(text, /#2: @devi-dev moved \? -> Done/);
});
