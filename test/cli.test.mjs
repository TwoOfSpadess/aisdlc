// Runs the CLI as a person would, in a throwaway repo. No GitHub calls.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parseArgs } from '../plugins/aisdlc/bin/aisdlc.mjs';
import { VERSION } from '../plugins/aisdlc/lib/version.mjs';
import { tempRepo } from './helpers.mjs';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../plugins/aisdlc/bin/aisdlc.mjs');
const run = (cwd, ...args) => {
  const res = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, GH_TOKEN: 'invalid-for-tests' } });
  return { code: res.status, out: res.stdout, err: res.stderr };
};

test('parseArgs reads flags with and without values', () => {
  assert.deepEqual(parseArgs(['init', '--github', 'pat', '--apply', 'x', '--remote']), { positional: ['init', 'x'], flags: { github: 'pat', apply: true, remote: true } });
  assert.deepEqual(parseArgs(['ci', 'audit', '--days', '3', '--name']), { positional: ['ci', 'audit'], flags: { days: '3', name: true } });
});

test('version, help and unknown commands', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  assert.equal(run(repo.dir, 'version').out.trim(), VERSION);
  assert.match(run(repo.dir).out, /init --github <login>/);
  const unknown = run(repo.dir, 'frobnicate');
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /Unknown command: frobnicate/);
});

test('commands that need a config say so', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  const res = run(repo.dir, 'doctor');
  assert.equal(res.code, 1);
  assert.match(res.err, /No \.aisdlc\/config\.json here\. Run "aisdlc init" first/);
});

test('init, then sync and doctor from the vendored copy', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  const init = run(repo.dir, 'init', '--github', 'pat-po', '--stages', 'build,review,release', '--branches', 'dev,main');
  assert.equal(init.code, 0, init.err);
  assert.match(init.out, /created\s+\.aisdlc\/config\.json/);
  assert.match(init.out, /Adopted as a greenfield repo/);
  const sync = run(repo.dir, 'sync');
  assert.match(sync.out, /already up to date or owned by the team/);
  const vendored = spawnSync(process.execPath, ['.aisdlc/bin/aisdlc.mjs', 'doctor'], { cwd: repo.dir, encoding: 'utf8' });
  assert.equal(vendored.status, 0, vendored.stdout + vendored.stderr);
  assert.doesNotMatch(vendored.stdout, /^FIX/m);
  const vendoredSync = spawnSync(process.execPath, ['.aisdlc/bin/aisdlc.mjs', 'sync'], { cwd: repo.dir, encoding: 'utf8' });
  assert.match(vendoredSync.stderr, /sync runs from the aisdlc plugin/);
});

test('doctor reports drift with a fix and a failing exit code', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  run(repo.dir, 'init', '--github', 'pat-po');
  writeFileSync(path.join(repo.dir, 'CLAUDE.md'), '# no import\n');
  const res = run(repo.dir, 'doctor');
  assert.equal(res.code, 1);
  assert.match(res.out, /FIX  CLAUDE\.md imports AGENTS\.md\n\s+Add a line "@AGENTS\.md"/);
});

test('board move checks its arguments and the board before touching GitHub', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  run(repo.dir, 'init', '--github', 'pat-po');
  assert.match(run(repo.dir, 'board', 'move', 'x', 'nowhere').err, /Usage: aisdlc board move/);
  assert.match(run(repo.dir, 'board', 'move', '12', 'in-dev').err, /No board option ID for In Dev/);
  assert.match(run(repo.dir, 'status').out, /No board in the config yet/);
  assert.match(run(repo.dir, 'ci', 'nope').err, /Usage: aisdlc ci gates\|guard\|audit/);
  assert.ok(existsSync(path.join(repo.dir, '.aisdlc/config.json')));
});

test('whoami works without GitHub, from the git email', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  run(repo.dir, 'init', '--github', 'pat-po', '--name', 'Pat');
  const res = run(repo.dir, 'whoami');
  assert.match(res.out, /git email: pat@example\.com/);
  assert.match(res.out, /Pat \(@pat-po\)\n {2}Owns: Intake \(propose\), Specify \(assist\)/);
  assert.match(res.out, /governance owner/);
});
