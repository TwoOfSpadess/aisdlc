// Shared fixtures: a two-person config and a fake GitHub CLI that records calls.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { normalize } from '../plugins/aisdlc/lib/config.mjs';
import { GhError, makeGh } from '../plugins/aisdlc/lib/gh.mjs';

export const PO = { name: 'Pat', github: 'pat-po', emails: ['pat@example.com'] };
export const DEV = { name: 'Devi', github: 'devi-dev', emails: ['devi@example.com'] };

export function rawConfig(overrides = {}) {
  return {
    version: 1,
    project: { name: 'Widgets', repo: 'acme/widgets' },
    people: { pat: PO, devi: DEV },
    governance: { owners: ['pat'] },
    stages: {
      intake: { owners: ['pat'], autonomy: 'propose' },
      specify: { owners: ['pat'], paths: ['/docs/product/'] },
      design: { owners: ['devi'], paths: ['/docs/decisions/'] },
      build: { owners: ['devi'], autonomy: 'delegate' },
      review: { owners: ['devi'] },
      verify: { owners: ['pat'], autonomy: 'propose' },
      release: { owners: ['devi'] },
      operate: { owners: ['pat'] },
    },
    environments: { branches: ['dev', 'test', 'main'] },
    agent: { botLogins: ['acme-agent[bot]'] },
    board: {
      owner: 'acme', number: 1, projectId: 'P1', statusFieldId: 'F1',
      statusOptions: { backlog: 'backlog-id', 'ready-for-dev': 'o-rfd', 'in-dev': 'o-indev', 'ready-for-prod': 'o-rfp', done: 'o-done', refining: 'o-ref' },
    },
    standingApprovals: [{ task: 'aisdlc-build-daily', stage: 'build', may: ['comment', 'open-pr', 'push-branch', 'move-card'] }],
    ...overrides,
  };
}

export const config = (overrides) => normalize(rawConfig(overrides));

// routes: [[predicate(argsString, args), response | (args, input) => response]]
export function fakeGh(routes = []) {
  const calls = [];
  const run = (args, input) => {
    calls.push({ args, input });
    const joined = args.join(' ');
    const route = routes.find(([match]) => (typeof match === 'string' ? joined.includes(match) : match(joined, args)));
    if (!route) return '';
    const res = typeof route[1] === 'function' ? route[1](args, input) : route[1];
    if (res instanceof GhError) throw res;
    return typeof res === 'string' ? res : JSON.stringify(res);
  };
  return { gh: makeGh(run), calls };
}

export const ghError = (stderr) => new GhError(['api'], stderr, 1);

export function tempRepo({ email = 'pat@example.com', origin = 'https://github.com/acme/widgets.git' } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'aisdlc-test-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'dev');
  git('config', 'user.email', email);
  git('config', 'user.name', 'Test');
  git('config', 'commit.gpgsign', 'false');
  if (origin) git('remote', 'add', 'origin', origin);
  return { dir, git, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
