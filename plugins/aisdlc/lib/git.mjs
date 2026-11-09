// Small, read-only git helpers. Every call takes the directory explicitly.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

export function tryGit(cwd, args) {
  try {
    return git(cwd, args);
  } catch {
    return null;
  }
}

// The repo root for a path that may not exist yet (a file about to be created).
export function repoRoot(start) {
  let dir = path.resolve(start);
  while (!existsSync(dir)) {
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  const root = tryGit(dir, ['rev-parse', '--show-toplevel']);
  return root ? path.resolve(root) : null;
}

export const gitEmail = (root) => tryGit(root, ['config', 'user.email']) ?? '';

export function isIgnored(root, rel) {
  try {
    execFileSync('git', ['check-ignore', '-q', rel], { cwd: root, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// Files changed in the working tree or the index, relative to the root. With
// `untracked`, new files too: a `git add` in the same command would stage them.
export function changedFiles(root, { untracked = false } = {}) {
  const staged = tryGit(root, ['diff', '--cached', '--name-only']) ?? '';
  const unstaged = tryGit(root, ['diff', '--name-only']) ?? '';
  const added = untracked ? (tryGit(root, ['ls-files', '--others', '--exclude-standard']) ?? '') : '';
  return [...new Set(`${staged}\n${unstaged}\n${added}`.split('\n').filter(Boolean))];
}

// "owner/name" from the origin remote, for https and ssh URLs.
export function originRepo(root) {
  const url = tryGit(root, ['remote', 'get-url', 'origin']) ?? '';
  const m = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}
