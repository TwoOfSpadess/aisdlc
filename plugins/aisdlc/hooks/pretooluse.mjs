#!/usr/bin/env node
// PreToolUse hook: applies the repo's aisdlc policy to file edits and shell commands.
//
// It does nothing in a repo without .aisdlc/config.json, so the plugin is safe to
// install for every project. It loads wherever the session started, because it finds
// the repo from the file or the working directory of each call.
//
// Exit 2 blocks the call and shows Claude why. An "ask" decision prompts the person in
// every permission mode. Anything unexpected exits 0 and leaves the decision to the
// normal permission flow: GitHub's checks are the binding layer, this is the seatbelt.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { personByEmail, readConfig } from '../lib/config.mjs';
import { classify, mentionsSecretFile, writtenPaths } from '../lib/commands.mjs';
import { changedFiles, gitEmail, isIgnored, repoRoot, tryGit } from '../lib/git.mjs';
import { isSecretFile, ownedAreas, ownerOfPath } from '../lib/paths.mjs';
import { decide } from '../lib/policy.mjs';
import { detectRun, readHead } from '../lib/run.mjs';

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

function prBase(root) {
  return (pr) => {
    try {
      return execFileSync('gh', ['pr', 'view', String(pr), '--json', 'baseRefName', '--jq', '.baseRefName'], {
        cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000,
      }).trim() || null;
    } catch {
      return null;
    }
  };
}

function fileActions(cfg, root, tool, file) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  if (rel.startsWith('..')) return [];
  if (isSecretFile(rel, cfg.secretFiles)) return [{ kind: 'secret-file' }];
  if (!FILE_TOOLS.has(tool) || isIgnored(root, rel)) return [];
  return [{ kind: 'write-path', path: rel }];
}

// A comment posted from a file is a sign-off if the file says "/signoff".
function signoffInBodyFile(action, cwd) {
  if (action.kind !== 'comment' || !action.bodyFile || action.bodyFile === '-') return false;
  try {
    return /\/signoff\b/i.test(readFileSync(path.resolve(cwd, action.bodyFile), 'utf8'));
  } catch {
    return false;
  }
}

function shellActions(cfg, command, cwd) {
  const actions = classify(command);
  if (actions.some((a) => signoffInBodyFile(a, cwd))) actions.push({ kind: 'pr-approve', pr: null, via: 'a /signoff comment' });
  if (mentionsSecretFile(command, (w) => isSecretFile(w, cfg.secretFiles))) actions.push({ kind: 'secret-file' });
  for (const pattern of writtenPaths(command, ownedAreas(cfg).map((a) => a.pattern))) {
    actions.push({ kind: 'write-path', path: pattern.replace(/^\//, '') });
  }
  return actions;
}

export function hookDecision(input, { env = process.env } = {}) {
  const { tool_name: tool, tool_input: args = {}, cwd = process.cwd(), transcript_path: transcript } = input;
  const file = args.file_path ?? args.notebook_path;
  const isShell = SHELL_TOOLS.has(tool);
  if (!isShell && !file) return null;
  const root = repoRoot(isShell ? cwd : path.dirname(path.resolve(cwd, file)));
  if (!root) return null;
  const cfg = readConfig(root);
  if (!cfg) return null;

  const actions = isShell ? shellActions(cfg, args.command ?? '', cwd) : fileActions(cfg, root, tool, path.resolve(cwd, file));
  if (actions.length === 0) return null;
  const ctx = {
    cfg,
    person: personByEmail(cfg, gitEmail(root)),
    run: detectRun({ env, transcriptHead: readHead(transcript) }),
    currentBranch: tryGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    prBase: prBase(root),
    changedOwned: actions.some((a) => a.kind === 'commit')
      ? changedFiles(root, { untracked: /\bgit\s+add\b/.test(args.command ?? '') })
        .map((f) => ({ file: f, ...ownerOfPath(cfg, f) })).filter((c) => c.area)
      : [],
  };
  return decide(ctx, actions);
}

function main() {
  let raw = '';
  process.stdin.on('data', (chunk) => { raw += chunk; });
  process.stdin.on('end', () => {
    let result = null;
    try {
      result = hookDecision(JSON.parse(raw));
    } catch {
      result = null; // Unreadable input or an unexpected error: no decision.
    }
    if (result?.decision === 'block') {
      process.stderr.write(`Blocked by aisdlc: ${result.reason}\n`);
      process.exit(2);
    }
    if (result?.decision === 'ask') {
      const out = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: `aisdlc: ${result.reason}` } };
      // Exit only once the text is written: on Windows a pipe write can still be pending.
      process.stdout.write(JSON.stringify(out), () => process.exit(0));
      return;
    }
    process.exit(0);
  });
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('hooks/pretooluse.mjs')) main();
