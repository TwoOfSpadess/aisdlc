#!/usr/bin/env node
// Fails if anything that looks client-specific is in the framework: GitHub Project IDs,
// real email addresses, hosted app URLs, or any term in a local deny-list.
//
// The deny-list holds client names and must never be committed (that would leak them):
// put one term per line in .leak-denylist (git-ignored) or point AISDLC_LEAK_DENYLIST at
// a file. PROVENANCE.md is exempt from the deny-list, since it names the origin project.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const PATTERNS = [
  [/\bPVT_[A-Za-z0-9_-]{6,}/, 'a GitHub Project node ID'],
  [/\bPVTSSF_[A-Za-z0-9_-]{6,}/, 'a GitHub Project field ID'],
  [/[\w.+-]+@(?!example\.com\b|users\.noreply\.github\.com\b|anthropic\.com\b)[\w-]+\.[\w.-]+/, 'an email address'],
  [/https?:\/\/[\w.-]+\.(workers\.dev|vercel\.app|netlify\.app|herokuapp\.com|sharepoint\.com)\b/, 'a hosted app URL'],
];
const ALLOWED_EMAIL_CONTEXT = /(@AGENTS\.md|@\{\{|"@[\w-]+"|@[\w-]+\/[\w-]+)/;
const TEXT = /\.(mjs|js|json|md|yml|yaml|txt)$/;

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n').filter((f) => f && TEXT.test(f) && !f.endsWith('package-lock.json'));
const denyFile = process.env.AISDLC_LEAK_DENYLIST ?? '.leak-denylist';
const deny = existsSync(denyFile)
  ? readFileSync(denyFile, 'utf8').split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean)
  : [];

const findings = [];
for (const file of files) {
  readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, i) => {
    for (const [re, what] of PATTERNS) {
      const m = line.match(re);
      if (m && !(what === 'an email address' && ALLOWED_EMAIL_CONTEXT.test(m[0]))) findings.push(`${file}:${i + 1}: ${what} (${m[0]})`);
    }
    if (file !== 'PROVENANCE.md') {
      for (const term of deny) if (line.toLowerCase().includes(term)) findings.push(`${file}:${i + 1}: deny-listed term "${term}"`);
    }
  });
}

if (findings.length) {
  console.error(`Possible client-specific content:\n${findings.join('\n')}`);
  process.exit(1);
}
console.log(`No leaks found in ${files.length} files${deny.length ? ` (deny-list: ${deny.length} terms)` : ' (no deny-list)'}.`);
