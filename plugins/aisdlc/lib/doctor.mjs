// `aisdlc doctor`: checks a repo still matches its config. Local checks need nothing;
// --remote also asks GitHub. Each finding says how to fix it.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { STAGES, readConfig } from './config.mjs';
import { STATUSES } from './board.mjs';
import { RULESET_NAME } from './bootstrap.mjs';
import { mergeCodeowners } from './paths.mjs';
import { renderHowWeWork } from './render.mjs';
import { VERSION } from './version.mjs';

const WORKFLOWS = ['aisdlc-gates.yml', 'aisdlc-guard.yml', 'aisdlc-audit.yml', 'aisdlc-review-relay.yml'];

function check(ok, label, fix) {
  return { ok: Boolean(ok), label, fix: ok ? '' : fix };
}

// Read with LF line endings, so a Windows checkout (core.autocrlf) isn't reported as drift.
const read = (root, rel) => (existsSync(path.join(root, rel)) ? readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n') : null);

export function localChecks(root) {
  let cfg;
  try {
    cfg = readConfig(root);
  } catch (err) {
    return [check(false, 'Config is valid', err.message)];
  }
  if (!cfg) return [check(false, 'Repo uses aisdlc', 'Run "aisdlc init"')];
  const sync = 'Run "aisdlc sync" from the plugin';
  const version = (read(root, '.aisdlc/VERSION') ?? '').trim();
  const settings = read(root, '.claude/settings.json') ?? '';
  return [
    check(true, 'Config is valid', ''),
    check(STAGES.every((s) => cfg.stages[s].owners.length > 0), 'Every stage has a human owner', 'Name an owner for each stage'),
    check(version === VERSION, `Vendored runtime is ${VERSION}`, `It is "${version || 'missing'}". ${sync}`),
    ...WORKFLOWS.map((w) => check(read(root, `.github/workflows/${w}`), `Workflow ${w} present`, sync)),
    check(read(root, 'CODEOWNERS') === mergeCodeowners(read(root, 'CODEOWNERS') ?? '', cfg), 'CODEOWNERS matches the owned paths', sync),
    check(read(root, 'docs/how-we-work.md') === renderHowWeWork(cfg, VERSION), 'docs/how-we-work.md matches the config', sync),
    check((read(root, 'AGENTS.md') ?? '').includes('aisdlc:rules:begin'), 'AGENTS.md carries the rules block', sync),
    check(/^@AGENTS\.md\s*$/m.test(read(root, 'CLAUDE.md') ?? ''), 'CLAUDE.md imports AGENTS.md', 'Add a line "@AGENTS.md" to CLAUDE.md'),
    check(settings.includes(`${cfg.framework.plugin}@${cfg.framework.marketplace}`), 'Claude Code settings enable the plugin', sync),
  ];
}

export function remoteChecks(root, gh) {
  const cfg = readConfig(root);
  const repo = cfg.project.repo;
  const results = [];
  const labels = (gh.json(['label', 'list', '--repo', repo, '--json', 'name', '--limit', '500']) ?? []).map((l) => l.name);
  results.push(check(['epic', 'story', 'bug', 'decision'].every((l) => labels.includes(l)), 'Labels exist', 'Run "aisdlc bootstrap --apply"'));
  for (const b of cfg.environments.branches) {
    results.push(check(gh.tryJson(['api', `repos/${repo}/branches/${b}`]), `Branch "${b}" exists`, 'Run "aisdlc bootstrap --apply"'));
  }
  if (!cfg.board?.number) {
    results.push(check(false, 'Board is set up', 'Run "aisdlc bootstrap --apply"'));
  } else {
    const fields = gh.json(['project', 'field-list', String(cfg.board.number), '--owner', cfg.board.owner, '--format', 'json']).fields;
    const status = fields.find((f) => f.id === cfg.board.statusFieldId);
    const missing = STATUSES.filter((s) => status?.options?.find((o) => o.name === s.name)?.id !== cfg.board.statusOptions[s.key]);
    results.push(check(missing.length === 0, 'Board statuses match the config', `Fix in the board settings or config: ${missing.map((s) => s.name).join(', ')}`));
  }
  let rulesets = null;
  try {
    rulesets = gh.json(['api', `repos/${repo}/rulesets`]) ?? [];
  } catch {
    rulesets = null;
  }
  results.push(rulesets === null
    ? { ok: true, label: 'Rulesets not available on this plan: flag-only mode (never merge red)', fix: '' }
    : check(rulesets.some((r) => r.name === RULESET_NAME), `Ruleset "${RULESET_NAME}" exists`, 'Run "aisdlc bootstrap --apply"'));
  return results;
}
