// Runs the real hook as Claude Code does: JSON on stdin, decision by exit code and stdout.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { init } from '../plugins/aisdlc/lib/scaffold.mjs';
import { hookDecision } from '../plugins/aisdlc/hooks/pretooluse.mjs';
import { tempRepo } from './helpers.mjs';

const HOOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../plugins/aisdlc/hooks/pretooluse.mjs');

function runHook(input, env = {}) {
  const res = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', AISDLC_UNATTENDED: '', ...env },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

function adopted(t, email) {
  const repo = tempRepo({ email });
  t.after(repo.cleanup);
  init(repo.dir, { github: 'pat-po', email: 'pat@example.com' });
  return repo;
}

test('the owner may edit governance files; anyone else is blocked with how to flag it', (t) => {
  const owner = adopted(t, 'pat@example.com');
  const input = (dir) => ({ tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'AGENTS.md') }, cwd: dir });
  assert.equal(runHook(input(owner.dir)).code, 0);
  const other = adopted(t, 'someone@example.com');
  const res = runHook(input(other.dir));
  assert.equal(res.code, 2);
  assert.match(res.stderr, /Blocked by aisdlc: AGENTS\.md belongs to the governance owners/);
});

test('a human gate asks its owner, through the hook\'s JSON answer', (t) => {
  const repo = adopted(t, 'pat@example.com');
  const res = runHook({ tool_name: 'Bash', tool_input: { command: 'gh pr review 4 --approve' }, cwd: repo.dir });
  assert.equal(res.code, 0);
  const out = JSON.parse(res.stdout);
  assert.equal(out.hookSpecificOutput.permissionDecision, 'ask');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /human gate you own/);
});

test('an unattended run can\'t take a gate even for its owner', (t) => {
  const repo = adopted(t, 'pat@example.com');
  const res = runHook({ tool_name: 'Bash', tool_input: { command: 'gh issue close 4' }, cwd: repo.dir }, { AISDLC_UNATTENDED: '1' });
  assert.equal(res.code, 2);
  assert.match(res.stderr, /Unattended runs never do it/);
});

test('secret files are blocked for reads and writes; examples are fine', (t) => {
  const repo = adopted(t, 'pat@example.com');
  const read = (name) => runHook({ tool_name: 'Read', tool_input: { file_path: path.join(repo.dir, name) }, cwd: repo.dir }).code;
  assert.equal(read('.env'), 2);
  assert.equal(read('.dev.vars.production'), 2);
  assert.equal(read('.env.example'), 0);
  assert.equal(read('README.md'), 0);
  assert.equal(runHook({ tool_name: 'Bash', tool_input: { command: 'cat .env' }, cwd: repo.dir }).code, 2);
});

test('a commit is blocked while someone else\'s owned file is changed', (t) => {
  const repo = adopted(t, 'someone@example.com');
  writeFileSync(path.join(repo.dir, 'AGENTS.md'), 'changed');
  const res = runHook({ tool_name: 'Bash', tool_input: { command: 'git add -A && git commit -m x' }, cwd: repo.dir });
  assert.equal(res.code, 2);
  assert.match(res.stderr, /files you don't own are changed: .*AGENTS\.md/);
});

test('ignored files and ordinary edits are allowed', (t) => {
  const repo = adopted(t, 'someone@example.com');
  writeFileSync(path.join(repo.dir, '.gitignore'), '.claude/settings.local.json\n');
  const edit = (rel) => runHook({ tool_name: 'Write', tool_input: { file_path: path.join(repo.dir, rel) }, cwd: repo.dir }).code;
  assert.equal(edit('src/new-file.ts'), 0);
  assert.equal(edit('.claude/settings.local.json'), 0);
  assert.equal(edit('.claude/settings.json'), 2);
});

test('a repo without aisdlc, a path outside the repo, and bad input are left alone', (t) => {
  const plain = tempRepo();
  t.after(plain.cleanup);
  assert.equal(runHook({ tool_name: 'Bash', tool_input: { command: 'gh issue close 1' }, cwd: plain.dir }).code, 0);
  const outside = mkdtempSync(path.join(tmpdir(), 'aisdlc-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  assert.equal(runHook({ tool_name: 'Edit', tool_input: { file_path: path.join(outside, 'x') }, cwd: outside }).code, 0);
  const res = spawnSync(process.execPath, [HOOK], { input: 'not json', encoding: 'utf8' });
  assert.equal(res.status, 0);
  assert.equal(hookDecision({ tool_name: 'Glob', tool_input: {} }), null);
});
