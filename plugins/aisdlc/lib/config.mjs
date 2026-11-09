// Reads and checks .aisdlc/config.json: who owns each stage, how much the AI may do
// there, and which paths each owner guards. Zero dependencies, so hooks and CI run it as-is.
//
// The one invariant everything rests on: every stage has at least one human owner.
// A stage a repo has not adopted is owned by the governance owners and runs manual.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const CONFIG_FILE = '.aisdlc/config.json';
export const STAGES = Object.freeze(['intake', 'specify', 'design', 'build', 'review', 'verify', 'release', 'operate']);
export const AUTONOMY = Object.freeze(['manual', 'assist', 'propose', 'delegate']);
// What an unattended run may do when a standing approval lists it. Human gates are never here.
export const DELEGABLE = Object.freeze(['comment', 'create-issue', 'open-pr', 'push-branch', 'move-card', 'merge-dev']);
export const GOVERNANCE_PATHS = Object.freeze([
  '/.aisdlc/', '/AGENTS.md', '/CLAUDE.md', '/.claude/', '/CODEOWNERS', '/docs/how-we-work.md',
  '/.github/workflows/aisdlc-gates.yml', '/.github/workflows/aisdlc-guard.yml',
  '/.github/workflows/aisdlc-audit.yml', '/.github/workflows/aisdlc-review-relay.yml',
]);
export const DEFAULT_SECRET_FILES = Object.freeze(['.env', '.env.*', '.dev.vars', '.dev.vars.*']);
export const DEFAULT_FRAMEWORK = Object.freeze({ repo: 'TwoOfSpadess/aisdlc', marketplace: 'aisdlc', plugin: 'aisdlc' });

export class ConfigError extends Error {
  constructor(errors) {
    super(`Invalid ${CONFIG_FILE}:\n- ${errors.join('\n- ')}`);
    this.errors = errors;
  }
}

export function readConfig(root) {
  const file = path.join(root, CONFIG_FILE);
  if (!existsSync(file)) return null;
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new ConfigError([`not valid JSON (${err.message})`]);
  }
  return normalize(raw);
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStrList = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s.length > 0);

export function validate(raw) {
  if (!isObj(raw)) return ['the file must hold a JSON object'];
  const errors = [];
  if (raw.version !== 1) errors.push('"version" must be 1');
  if (!isObj(raw.project) || !/^[\w.-]+\/[\w.-]+$/.test(raw.project.repo ?? '')) {
    errors.push('"project.repo" must be "owner/name"');
  }
  errors.push(...validatePeople(raw.people));
  const ids = isObj(raw.people) ? new Set(Object.keys(raw.people)) : new Set();
  errors.push(...validateOwners('governance', raw.governance, ids, true));
  errors.push(...validateStages(raw.stages, ids));
  errors.push(...validateEnvironments(raw.environments));
  errors.push(...validateApprovals(raw.standingApprovals, raw.stages));
  return errors;
}

function validatePeople(people) {
  if (!isObj(people) || Object.keys(people).length === 0) return ['"people" must name at least one person'];
  const errors = [];
  for (const [id, p] of Object.entries(people)) {
    if (!isObj(p) || typeof p.github !== 'string' || !p.github) errors.push(`people.${id}.github is required`);
    if (isObj(p) && p.emails !== undefined && !isStrList(p.emails)) errors.push(`people.${id}.emails must be a list of emails`);
  }
  return errors;
}

function validateOwners(where, block, ids, required) {
  if (block === undefined && !required) return [];
  if (!isObj(block) || !isStrList(block.owners) || block.owners.length === 0) {
    return [`${where}.owners must list at least one person: every step needs a human owner`];
  }
  const unknown = block.owners.filter((o) => !ids.has(o));
  const errors = unknown.map((o) => `${where}.owners names "${o}", who is not in "people"`);
  if (block.paths !== undefined && !isStrList(block.paths)) errors.push(`${where}.paths must be a list of paths`);
  return errors;
}

function validateStages(stages, ids) {
  if (stages === undefined) return [];
  if (!isObj(stages)) return ['"stages" must be an object keyed by stage'];
  const errors = [];
  for (const [key, s] of Object.entries(stages)) {
    if (!STAGES.includes(key)) {
      errors.push(`stages.${key} is not a stage (${STAGES.join(', ')})`);
      continue;
    }
    if (!isObj(s) || s.enabled === false) continue;
    errors.push(...validateOwners(`stages.${key}`, s, ids, true));
    if (s.autonomy !== undefined && !AUTONOMY.includes(s.autonomy)) {
      errors.push(`stages.${key}.autonomy must be one of ${AUTONOMY.join(', ')}`);
    }
  }
  return errors;
}

function validateEnvironments(env) {
  if (env === undefined) return [];
  const branches = env?.branches;
  if (!isStrList(branches) || branches.length < 2 || branches.length > 3 || new Set(branches).size !== branches.length) {
    return ['environments.branches must be 2 or 3 distinct branch names, lowest stage first (for example dev, test, main)'];
  }
  return [];
}

function validateApprovals(list, stages) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ['"standingApprovals" must be a list'];
  const errors = [];
  list.forEach((a, i) => {
    const at = `standingApprovals[${i}]`;
    if (!isObj(a) || typeof a.task !== 'string' || !a.task) errors.push(`${at}.task is required`);
    if (!STAGES.includes(a?.stage)) errors.push(`${at}.stage must be a stage`);
    else if (stages?.[a.stage]?.autonomy !== 'delegate') errors.push(`${at}: stage "${a.stage}" must have autonomy "delegate" to hold a standing approval`);
    const bad = (Array.isArray(a?.may) ? a.may : [null]).filter((m) => !DELEGABLE.includes(m));
    if (bad.length) errors.push(`${at}.may may only list ${DELEGABLE.join(', ')}`);
  });
  return errors;
}

export function normalize(raw) {
  const errors = validate(raw);
  if (errors.length) throw new ConfigError(errors);
  const people = Object.fromEntries(Object.entries(raw.people).map(([id, p]) => [id, {
    id,
    name: p.name ?? id,
    github: p.github,
    emails: (p.emails ?? []).map((e) => e.toLowerCase()),
  }]));
  const governance = {
    owners: [...raw.governance.owners],
    paths: unique([...GOVERNANCE_PATHS, ...(raw.governance.paths ?? [])]),
  };
  return deepFreeze({
    version: 1,
    project: { name: raw.project.name ?? raw.project.repo.split('/')[1], repo: raw.project.repo },
    framework: { ...DEFAULT_FRAMEWORK, ...(raw.framework ?? {}) },
    people,
    governance,
    stages: Object.fromEntries(STAGES.map((key) => [key, normalizeStage(key, raw.stages?.[key], governance)])),
    environments: {
      branches: [...(raw.environments?.branches ?? ['dev', 'test', 'main'])],
      urls: { ...(raw.environments?.urls ?? {}) },
    },
    solo: { allowSelfSignoff: raw.solo?.allowSelfSignoff ?? Object.keys(people).length === 1 },
    agent: { botLogins: [...(raw.agent?.botLogins ?? [])] },
    board: raw.board ? { ...raw.board, statusOptions: { ...(raw.board.statusOptions ?? {}) } } : null,
    standingApprovals: (raw.standingApprovals ?? []).map((a) => ({ task: a.task, stage: a.stage, may: [...a.may] })),
    secretFiles: unique([...DEFAULT_SECRET_FILES, ...(raw.secretFiles ?? [])]),
    reports: { ...(raw.reports ?? {}) },
  });
}

function normalizeStage(key, s, governance) {
  if (!s || s.enabled === false) {
    return { key, enabled: false, owners: [...governance.owners], autonomy: 'manual', paths: [] };
  }
  return { key, enabled: true, owners: [...s.owners], autonomy: s.autonomy ?? 'assist', paths: [...(s.paths ?? [])] };
}

const unique = (list) => [...new Set(list)];

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

// ---- Lookups -------------------------------------------------------------------------

export const ownersOf = (cfg, stage) => cfg.stages[stage]?.owners ?? [];
export const loginsOf = (cfg, ids) => ids.map((id) => cfg.people[id]?.github).filter(Boolean);
export const stagesOwnedBy = (cfg, personId) => STAGES.filter((s) => cfg.stages[s].owners.includes(personId));

export function personByEmail(cfg, email) {
  const e = (email ?? '').trim().toLowerCase();
  return e ? Object.values(cfg.people).find((p) => p.emails.includes(e)) ?? null : null;
}

export function personByLogin(cfg, login) {
  const l = (login ?? '').replace(/^@/, '').toLowerCase();
  return l ? Object.values(cfg.people).find((p) => p.github.toLowerCase() === l) ?? null : null;
}

export function isBot(cfg, login) {
  const l = (login ?? '').toLowerCase();
  return l.endsWith('[bot]') || cfg.agent.botLogins.some((b) => b.toLowerCase() === l);
}

export const standingApproval = (cfg, task) => cfg.standingApprovals.find((a) => a.task === task) ?? null;
