// Owned paths: the files that define a step belong to that step's owners, and the
// framework's own files belong to the governance owners. CODEOWNERS is generated from
// this, so the hooks, the CI check and GitHub's code-owner review all read one list.

import { loginsOf } from './config.mjs';

export const CODEOWNERS_BEGIN = '# >>> aisdlc: generated from .aisdlc/config.json by `aisdlc sync`. Do not edit by hand.';
export const CODEOWNERS_END = '# <<< aisdlc';

export const normPath = (p) => String(p).replace(/\\/g, '/').replace(/^\.\//, '');

// Patterns are anchored at the repo root. A trailing "/" covers a whole directory.
export function matches(relPath, pattern) {
  const p = normPath(relPath).replace(/^\//, '').toLowerCase();
  const q = normPath(pattern).replace(/^\//, '').toLowerCase();
  if (!q) return false;
  return q.endsWith('/') ? p.startsWith(q) || p === q.slice(0, -1) : p === q;
}

// Every owned area, governance first, so a later, more specific entry wins (as in CODEOWNERS).
export function ownedAreas(cfg) {
  const areas = cfg.governance.paths.map((pattern) => ({ pattern, area: 'governance', owners: cfg.governance.owners }));
  for (const stage of Object.values(cfg.stages)) {
    for (const pattern of stage.paths) areas.push({ pattern, area: stage.key, owners: stage.owners });
  }
  return areas;
}

export function ownerOfPath(cfg, relPath) {
  let found = null;
  for (const area of ownedAreas(cfg)) if (matches(relPath, area.pattern)) found = area;
  return found;
}

export function renderCodeownersBlock(cfg) {
  const lines = ownedAreas(cfg).map(({ pattern, area, owners }) => {
    const handles = loginsOf(cfg, owners).map((l) => `@${l}`).join(' ');
    const p = pattern.startsWith('/') ? pattern : `/${pattern}`;
    return `${p.padEnd(44)} ${handles}   # ${area}`;
  });
  return [CODEOWNERS_BEGIN, ...lines, CODEOWNERS_END].join('\n');
}

// Replaces only the generated block, so a repo's own CODEOWNERS lines survive.
export function mergeCodeowners(existing, cfg) {
  const block = renderCodeownersBlock(cfg);
  if (!existing || !existing.trim()) return `${block}\n`;
  const start = existing.indexOf(CODEOWNERS_BEGIN);
  const end = existing.indexOf(CODEOWNERS_END);
  if (start === -1 || end === -1 || end < start) return `${existing.replace(/\s*$/, '')}\n\n${block}\n`;
  return existing.slice(0, start) + block + existing.slice(end + CODEOWNERS_END.length);
}

// Parses CODEOWNERS lines into { pattern, owners } (handles without "@").
export function parseCodeowners(text) {
  return String(text ?? '').split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter(Boolean)
    .map((line) => {
      const [pattern, ...owners] = line.split(/\s+/);
      return { pattern, owners: owners.map((o) => o.replace(/^@/, '')) };
    })
    .filter((r) => r.owners.length);
}

export function isSecretFile(relPath, patterns) {
  const base = normPath(relPath).split('/').pop().toLowerCase();
  if (/\.example$/.test(base)) return false;
  return patterns.some((pat) => {
    const p = pat.toLowerCase();
    return p.endsWith('.*') ? base === p.slice(0, -2) || base.startsWith(p.slice(0, -1)) : base === p;
  });
}
