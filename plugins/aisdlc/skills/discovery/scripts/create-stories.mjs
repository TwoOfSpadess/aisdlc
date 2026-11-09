#!/usr/bin/env node
// Creates the epics and user stories in an approved discovery proposal as GitHub Issues.
//
//   node create-stories.mjs <proposal.json>            show what would be created
//   node create-stories.mjs <proposal.json> --apply    create it (needs "approval" in the file)
//
// Run it from inside the adopting repo. Results go to <proposal>.results.json after every
// Issue, so a run that stops part-way can simply be run again.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { readConfig } from '../../../lib/config.mjs';
import { makeGh } from '../../../lib/gh.mjs';
import { gitEmail, repoRoot } from '../../../lib/git.mjs';
import { applyStories, checkPolicy, planStories, validateProposal } from '../../../lib/stories.mjs';

function fail(message) {
  console.error(`create-stories: ${message}`);
  process.exit(1);
}

const [file, ...rest] = process.argv.slice(2);
const apply = rest.includes('--apply');
if (!file) fail('Usage: node create-stories.mjs <proposal.json> [--apply]');
const root = repoRoot(process.cwd());
if (!root) fail('Run this inside the repository the stories belong to.');
const cfg = readConfig(root);
if (!cfg) fail('This repository has no .aisdlc/config.json. Run aisdlc init first.');

const proposal = JSON.parse(readFileSync(file, 'utf8'));
const errors = validateProposal(proposal, { forApply: apply });
if (errors.length) fail(`the proposal needs fixing:\n- ${errors.join('\n- ')}`);

const resultsFile = file.replace(/\.json$/i, '') + '.results.json';
const results = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')) : {};
const plan = planStories(proposal, results);

if (!apply) {
  console.log(`Would create in ${cfg.project.repo} (nothing changed yet):`);
  for (const step of plan) console.log(`  ${step.done ? 'done ' : 'new  '} ${step.kind.padEnd(5)} ${step.key}: ${step.title}${step.epic ? ` (epic ${step.epic})` : ''}`);
  console.log(`\n${plan.filter((s) => !s.done).length} to create. Every story goes to Backlog. Add --apply once the intake owner approves.`);
  process.exit(0);
}

const verdict = checkPolicy({ cfg, email: gitEmail(root) });
if (verdict.decision === 'block') fail(verdict.reason);

const done = applyStories({
  cfg, gh: makeGh(), proposal, results,
  save: (r) => writeFileSync(resultsFile, `${JSON.stringify(r, null, 2)}\n`),
  log: (line) => console.log(line),
});
console.log(`\nCreated ${Object.keys(done).length - Object.keys(results).length} Issue(s). Results: ${resultsFile}`);
console.log('Next: the specify owner refines these in Backlog (/aisdlc:specify).');
