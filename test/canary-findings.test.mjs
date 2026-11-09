// Regression tests for what the live canary run on GitHub found (2026-11-09).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { classify } from '../plugins/aisdlc/lib/commands.mjs';
import { localChecks } from '../plugins/aisdlc/lib/doctor.mjs';
import { evaluateGuard, evaluateSignoff } from '../plugins/aisdlc/lib/gates.mjs';
import { runGuard } from '../plugins/aisdlc/lib/ci.mjs';
import { decide } from '../plugins/aisdlc/lib/policy.mjs';
import { init, sync } from '../plugins/aisdlc/lib/scaffold.mjs';
import { config, fakeGh, tempRepo } from './helpers.mjs';

const HOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../plugins/aisdlc/hooks/pretooluse.mjs');
const cfg = config();

test('a Windows checkout with CRLF line endings is not drift', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  init(repo.dir, { github: 'pat-po' });
  for (const rel of ['CODEOWNERS', 'docs/how-we-work.md', 'AGENTS.md', '.aisdlc/lib/config.mjs']) {
    const file = path.join(repo.dir, rel);
    writeFileSync(file, readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
  }
  assert.deepEqual(localChecks(repo.dir).filter((c) => !c.ok), []);
  assert.deepEqual(sync(repo.dir).filter((r) => !['unchanged', 'kept'].includes(r.action)), []);
});

test('the guard ignores a branch created from existing commits, not one with new ones', () => {
  assert.equal(evaluateGuard({ cfg, branch: 'test', forced: false, mergedPrCount: 0, created: true, newCommits: 0 }), null);
  assert.match(evaluateGuard({ cfg, branch: 'test', forced: false, mergedPrCount: 0, created: true, newCommits: 2 }), /direct push/);
  const { gh, calls } = fakeGh();
  runGuard({ cfg, gh, event: { repo: 'acme/widgets', payload: { ref: 'refs/heads/dev', after: 'a'.repeat(40), created: true, commits: [] } }, log: () => {}, wait: () => {} });
  assert.equal(calls.length, 0, 'no lookups and no Issue');
});

test('a /signoff comment is a sign-off: a human gate', () => {
  const attended = { unattended: false, task: null, stage: null, draftOnly: false };
  const daily = { unattended: true, task: 'aisdlc-build-daily', stage: 'build', draftOnly: false };
  const ctx = (person, run = attended) => ({ cfg, person: cfg.people[person], run, currentBranch: 'feat/x', prBase: () => 'dev', changedOwned: [] });
  const cmd = 'gh pr comment 2 --body "/signoff bc54e63"';
  assert.ok(classify(cmd).some((a) => a.kind === 'pr-approve'));
  assert.ok(classify('gh api repos/o/r/issues/2/comments -f body="/signoff bc54e63"').some((a) => a.kind === 'pr-approve'));
  assert.ok(!classify('gh pr comment 2 --body "looks good"').some((a) => a.kind === 'pr-approve'));
  assert.equal(decide(ctx('devi'), classify(cmd)).decision, 'ask', 'the review owner confirms it');
  assert.equal(decide(ctx('pat'), classify(cmd)).decision, 'block', 'anyone else is blocked');
  assert.equal(decide(ctx('devi', daily), classify(cmd)).decision, 'block', 'a standing approval to comment never covers a sign-off');
});

test('a /signoff posted from a body file is caught by the hook', (t) => {
  const repo = tempRepo({ email: 'pat@example.com' });
  t.after(repo.cleanup);
  init(repo.dir, { github: 'pat-po', email: 'pat@example.com' });
  writeFileSync(path.join(repo.dir, 'body.md'), '/signoff abc1234\n');
  const run = (command) => spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repo.dir }), encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', AISDLC_UNATTENDED: '' },
  });
  const res = run('gh pr comment 2 --body-file body.md');
  assert.equal(JSON.parse(res.stdout).hookSpecificOutput.permissionDecision, 'ask');
  writeFileSync(path.join(repo.dir, 'plain.md'), 'Looks good\n');
  assert.equal(run('gh pr comment 2 -F plain.md').stdout, '');
});

test('sign-off messages keep the login\'s own capitals', () => {
  const sha = 'b'.repeat(40);
  const res = evaluateSignoff({ cfg, pr: { number: 1, base: 'dev', head: 'f', headSha: sha, author: 'x', draft: false } });
  assert.match(res.description, /@devi-dev/);
  const raw = config({ people: { pat: { name: 'Pat', github: 'Pat-PO', emails: [] }, devi: { name: 'Devi', github: 'Devi-Dev', emails: [] } } });
  assert.match(evaluateSignoff({ cfg: raw, pr: { number: 1, base: 'dev', head: 'f', headSha: sha, author: 'x', draft: false } }).description, /@Devi-Dev/);
});
