// `aisdlc init` and `aisdlc sync`: put the framework into a repo, and keep it current.
//
// Three kinds of file, and sync treats each differently:
//   managed  - the framework's: vendored runtime, aisdlc workflows, generated CODEOWNERS
//              block, docs/how-we-work.md and the rules block in AGENTS.md. Overwritten.
//   seeded   - starting points the team then owns (issue forms, PR template, decision
//              template, CLAUDE.md, AGENTS.md outside the rules block). Created if absent.
//   merged   - .claude/settings.json and .gitignore: entries added, nothing removed.
// .aisdlc/config.json is the team's and is only ever written by init and bootstrap.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_FILE, STAGES, readConfig } from './config.mjs';
import { gitEmail, originRepo, repoRoot, tryGit } from './git.mjs';
import { mergeCodeowners } from './paths.mjs';
import { renderHowWeWork } from './render.mjs';
import { VERSION } from './version.mjs';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const TEMPLATES = path.join(PLUGIN_ROOT, 'templates');
export const RULES_BEGIN = '<!-- aisdlc:rules:begin (managed by `aisdlc sync`; edit outside this block) -->';
export const RULES_END = '<!-- aisdlc:rules:end -->';
const DEFAULT_AUTONOMY = { intake: 'propose', verify: 'propose', operate: 'propose' };

export function hasTemplates() {
  return existsSync(TEMPLATES);
}

// Line endings don't count as a change: a Windows checkout (core.autocrlf) has CRLF.
export const sameText = (a, b) => a !== null && b !== null && a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

function writeIfChanged(file, content) {
  const before = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (sameText(before, content)) return 'unchanged';
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return before === null ? 'created' : 'updated';
}

function listFiles(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full, base) : [path.relative(base, full).replace(/\\/g, '/')];
  });
}

export function fill(text, cfg) {
  const [first] = cfg.environments.branches;
  const values = {
    'project.name': cfg.project.name,
    'project.repo': cfg.project.repo,
    'branches.first': first,
    'branches.list': cfg.environments.branches.join(' -> '),
    'branches.json': JSON.stringify(cfg.environments.branches),
    'framework.repo': cfg.framework.repo,
    'framework.marketplace': cfg.framework.marketplace,
    'framework.plugin': cfg.framework.plugin,
    version: VERSION,
  };
  return text.replace(/\{\{([\w.]+)\}\}/g, (m, key) => values[key] ?? m);
}

// Adds what `add` has and `base` lacks. Lists are unioned; nothing is removed or replaced.
export function mergeAdditive(base, add) {
  if (Array.isArray(base) && Array.isArray(add)) return [...base, ...add.filter((x) => !base.includes(x))];
  if (base && add && typeof base === 'object' && typeof add === 'object' && !Array.isArray(base)) {
    const out = { ...base };
    for (const [k, v] of Object.entries(add)) out[k] = k in base ? mergeAdditive(base[k], v) : v;
    return out;
  }
  return base;
}

export function upsertBlock(existing, block, begin, end) {
  if (!existing) return null;
  const start = existing.indexOf(begin);
  const stop = existing.indexOf(end);
  if (start === -1 || stop === -1 || stop < start) return `${existing.replace(/\s*$/, '')}\n\n${block}\n`;
  return existing.slice(0, start) + block + existing.slice(stop + end.length);
}

function vendorRuntime(root) {
  const results = [];
  for (const dir of ['bin', 'lib', 'schema']) {
    for (const rel of listFiles(path.join(PLUGIN_ROOT, dir))) {
      const content = readFileSync(path.join(PLUGIN_ROOT, dir, rel), 'utf8');
      results.push([`.aisdlc/${dir}/${rel}`, writeIfChanged(path.join(root, '.aisdlc', dir, rel), content)]);
    }
  }
  results.push(['.aisdlc/VERSION', writeIfChanged(path.join(root, '.aisdlc', 'VERSION'), `${VERSION}\n`)]);
  return results;
}

function copyTemplates(root, cfg, sub, overwrite) {
  return listFiles(path.join(TEMPLATES, sub)).map((rel) => {
    const target = path.join(root, rel);
    if (!overwrite && existsSync(target)) return [rel, 'kept'];
    return [rel, writeIfChanged(target, fill(readFileSync(path.join(TEMPLATES, sub, rel), 'utf8'), cfg))];
  });
}

function syncInstructions(root, cfg) {
  const rules = `${RULES_BEGIN}\n${fill(readFileSync(path.join(TEMPLATES, 'agents-rules.md'), 'utf8'), cfg).trim()}\n${RULES_END}`;
  const agentsFile = path.join(root, 'AGENTS.md');
  const agents = existsSync(agentsFile)
    ? upsertBlock(readFileSync(agentsFile, 'utf8'), rules, RULES_BEGIN, RULES_END)
    : fill(readFileSync(path.join(TEMPLATES, 'AGENTS.md'), 'utf8'), cfg).replace('{{rules}}', rules);
  const results = [['AGENTS.md', writeIfChanged(agentsFile, agents)]];
  const claudeFile = path.join(root, 'CLAUDE.md');
  if (!existsSync(claudeFile)) {
    results.push(['CLAUDE.md', writeIfChanged(claudeFile, fill(readFileSync(path.join(TEMPLATES, 'CLAUDE.md'), 'utf8'), cfg))]);
  } else {
    const text = readFileSync(claudeFile, 'utf8');
    results.push(['CLAUDE.md', /^@AGENTS\.md\s*$/m.test(text) ? 'kept' : writeIfChanged(claudeFile, `@AGENTS.md\n\n${text}`)]);
  }
  return results;
}

function syncMerged(root, cfg) {
  const settingsFile = path.join(root, '.claude', 'settings.json');
  const add = JSON.parse(fill(readFileSync(path.join(TEMPLATES, 'settings.json'), 'utf8'), cfg));
  const current = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {};
  const settings = `${JSON.stringify(mergeAdditive(current, add), null, 2)}\n`;
  const ignoreFile = path.join(root, '.gitignore');
  const ignore = existsSync(ignoreFile) ? readFileSync(ignoreFile, 'utf8') : '';
  const wanted = ['transcripts/', '.aisdlc/local/'].filter((l) => !ignore.split(/\r?\n/).includes(l));
  const nextIgnore = wanted.length ? `${ignore.replace(/\s*$/, '')}${ignore.trim() ? '\n\n' : ''}# aisdlc\n${wanted.join('\n')}\n` : ignore;
  return [
    ['.claude/settings.json', writeIfChanged(settingsFile, settings)],
    ['.gitignore', writeIfChanged(ignoreFile, nextIgnore)],
  ];
}

export function sync(dir) {
  if (!hasTemplates()) throw new Error('sync runs from the aisdlc plugin, not from the vendored copy: node "<plugin>/bin/aisdlc.mjs" sync');
  const root = repoRoot(dir);
  if (!root) throw new Error(`${dir} is not inside a git repository`);
  const cfg = readConfig(root);
  if (!cfg) throw new Error(`No ${CONFIG_FILE}. Run "aisdlc init" first.`);
  const owners = path.join(root, 'CODEOWNERS');
  return [
    ...vendorRuntime(root),
    ...copyTemplates(root, cfg, 'managed', true),
    ...copyTemplates(root, cfg, 'seed', false),
    ['CODEOWNERS', writeIfChanged(owners, mergeCodeowners(existsSync(owners) ? readFileSync(owners, 'utf8') : '', cfg))],
    ['docs/how-we-work.md', writeIfChanged(path.join(root, 'docs', 'how-we-work.md'), renderHowWeWork(cfg, VERSION))],
    ...syncInstructions(root, cfg),
    ...syncMerged(root, cfg),
  ].map(([file, action]) => ({ file, action }));
}

// Where the repo is in its life, so init can say what it's adopting into.
export function adoptionMode(root) {
  const commits = Number(tryGit(root, ['rev-list', '--count', 'HEAD']) ?? 0);
  const tracked = (tryGit(root, ['ls-files']) ?? '').split('\n').filter(Boolean);
  const tags = (tryGit(root, ['tag', '--list']) ?? '').split('\n').filter(Boolean);
  if (commits === 0 || tracked.length <= 3) return 'greenfield';
  if (tags.length > 0 || tracked.some((f) => /^\.github\/workflows\/.*deploy/i.test(f))) return 'live';
  return 'brownfield';
}

export function initialConfig({ repo, github, email, name, stages = STAGES, branches = ['dev', 'test', 'main'], frameworkRepo }) {
  const id = github.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  return {
    $schema: './schema/config.schema.json',
    version: 1,
    project: { name: repo.split('/')[1], repo },
    ...(frameworkRepo ? { framework: { repo: frameworkRepo } } : {}),
    people: { [id]: { name: name ?? github, github, emails: email ? [email] : [] } },
    governance: { owners: [id], paths: [] },
    stages: Object.fromEntries(STAGES.map((s) => [s, stages.includes(s)
      ? { owners: [id], autonomy: DEFAULT_AUTONOMY[s] ?? 'assist', paths: [] }
      : { enabled: false }])),
    environments: { branches, urls: {} },
    agent: { botLogins: [] },
    standingApprovals: [],
  };
}

export function init(dir, opts) {
  const root = repoRoot(dir);
  if (!root) throw new Error(`${dir} is not inside a git repository. Run "git init" first.`);
  if (existsSync(path.join(root, CONFIG_FILE))) throw new Error(`${CONFIG_FILE} already exists. Use "aisdlc sync" to update.`);
  const repo = opts.repo ?? originRepo(root);
  if (!repo) throw new Error('No GitHub origin remote found. Pass --repo owner/name.');
  if (!opts.github) throw new Error('Pass --github <your GitHub login> (the first owner of every stage).');
  const mode = adoptionMode(root);
  const raw = initialConfig({ ...opts, repo, email: opts.email ?? gitEmail(root) });
  writeIfChanged(path.join(root, CONFIG_FILE), `${JSON.stringify(raw, null, 2)}\n`);
  return { root, mode, results: [{ file: CONFIG_FILE, action: 'created' }, ...sync(root)] };
}
