#!/usr/bin/env node
// aisdlc: set up, check and run a human-owned AI development lifecycle on GitHub.
// The same file runs from the plugin (all commands) and from a repo's vendored
// .aisdlc/bin copy (everything except init and sync, which need the templates).

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE, personByEmail, personByLogin, readConfig, stagesOwnedBy } from '../lib/config.mjs';
import { STATUSES, mayMove, moversFor, statusOf } from '../lib/board.mjs';
import { applyBootstrap, planBootstrap } from '../lib/bootstrap.mjs';
import { readEvent, runAudit, runGates, runGuard } from '../lib/ci.mjs';
import { localChecks, remoteChecks } from '../lib/doctor.mjs';
import { makeGh } from '../lib/gh.mjs';
import { gitEmail, repoRoot } from '../lib/git.mjs';
import { init, mergeAdditive, sync } from '../lib/scaffold.mjs';
import { STAGE_INFO } from '../lib/stages.mjs';
import { VERSION } from '../lib/version.mjs';

const HELP = `aisdlc ${VERSION}

  init --github <login> [--email e] [--name n] [--repo owner/name]
       [--stages build,review,...] [--branches dev,test,main] [--framework-repo owner/name]
                      Adopt aisdlc in this repo (you own every stage to start)
  sync                Update the managed files to this version
  bootstrap [--apply] [--set-default-branch]
                      Plan (or apply) labels, branches, board and ruleset on GitHub
  doctor [--remote]   Check the repo still matches its config
  whoami              Who this session acts as, and what they own
  join                Check your setup and see what's waiting on you
  status [--mine]     Each status on the board, and who holds the next move
  board move <issue> <status>
                      Move a card (checks you may make that move)
  ci gates|guard|audit [--days n]
                      Used by the aisdlc workflows
  version`;

// Flags that never take a value, so a word after them stays positional.
const BOOLEAN_FLAGS = new Set(['apply', 'remote', 'mine', 'set-default-branch']);

export function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) positional.push(a);
    else if (BOOLEAN_FLAGS.has(a.slice(2)) || argv[i + 1] === undefined || argv[i + 1].startsWith('--')) flags[a.slice(2)] = true;
    else flags[a.slice(2)] = argv[(i += 1)];
  }
  return { positional, flags };
}

const list = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

function rootAndConfig() {
  const root = repoRoot(process.cwd());
  if (!root) throw new Error('Run this inside a git repository.');
  const cfg = readConfig(root);
  if (!cfg) throw new Error(`No ${CONFIG_FILE} here. Run "aisdlc init" first.`);
  return { root, cfg };
}

function cmdInit(flags) {
  const { mode, results } = init(process.cwd(), {
    github: flags.github, email: flags.email, name: flags.name, repo: flags.repo,
    stages: list(flags.stages), branches: list(flags.branches), frameworkRepo: flags['framework-repo'],
  });
  report(results);
  console.log(`\nAdopted as a ${mode} repo. Next:\n  1. Review .aisdlc/config.json: add people, hand stages to their owners, set autonomy.`
    + '\n  2. Run "aisdlc sync" after any config change, then "aisdlc bootstrap" to plan the GitHub side.'
    + '\n  3. Commit on a branch and open a pull request. Nothing has been committed or pushed.');
}

function report(results) {
  for (const r of results) if (r.action !== 'unchanged' && r.action !== 'kept') console.log(`${r.action.padEnd(9)} ${r.file}`);
  const same = results.filter((r) => r.action === 'unchanged' || r.action === 'kept').length;
  if (same) console.log(`(${same} file(s) already up to date or owned by the team)`);
}

function cmdBootstrap(flags) {
  const { root, cfg } = rootAndConfig();
  const steps = planBootstrap({ cfg, gh: makeGh(), setDefaultBranch: Boolean(flags['set-default-branch']) });
  if (steps.length === 0) return console.log('GitHub already matches. Nothing to do.');
  if (!flags.apply) {
    console.log('Planned (nothing changed yet):');
    steps.forEach((s, i) => console.log(`  ${i + 1}. ${s.what}`));
    return console.log('\nRun again with --apply to make these changes.');
  }
  const patch = applyBootstrap(steps, (line) => console.log(line));
  if (Object.keys(patch).length) {
    const file = path.join(root, CONFIG_FILE);
    const next = mergeAdditive(JSON.parse(readFileSync(file, 'utf8')), patch);
    writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`Wrote the board IDs to ${CONFIG_FILE}. Run "aisdlc sync", then commit.`);
  }
  return undefined;
}

function cmdDoctor(flags) {
  const { root } = rootAndConfig();
  const results = [...localChecks(root), ...(flags.remote ? remoteChecks(root, makeGh()) : [])];
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FIX '} ${r.label}${r.fix ? `\n       ${r.fix}` : ''}`);
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}

function identity(root, cfg) {
  const email = gitEmail(root);
  let login = null;
  try {
    login = makeGh().text(['api', 'user', '--jq', '.login']).trim();
  } catch {
    login = null;
  }
  return { email, login, byEmail: personByEmail(cfg, email), byLogin: personByLogin(cfg, login) };
}

function describePerson(cfg, person) {
  const owned = stagesOwnedBy(cfg, person.id);
  const gates = STATUSES.filter((s) => s.gate && mayMove(cfg, person.id, s.key)).map((s) => s.name);
  console.log(`${person.name} (@${person.github})`);
  console.log(`  Owns: ${owned.map((s) => `${STAGE_INFO[s].title} (${cfg.stages[s].autonomy})`).join(', ') || 'no stages'}`);
  console.log(`  Gates you hold on the board: ${gates.join(', ') || 'none'}`);
  if (cfg.governance.owners.includes(person.id)) console.log('  You are a governance owner: you own the config and the framework files.');
}

function cmdWhoami() {
  const { root, cfg } = rootAndConfig();
  const id = identity(root, cfg);
  console.log(`git email: ${id.email || '(not set)'}   GitHub login: ${id.login ?? '(gh not signed in)'}`);
  const person = id.byEmail ?? id.byLogin;
  if (!person) return console.log('Not in .aisdlc/config.json: AI sessions here act as nobody, so owned paths and gates are closed to them.');
  return describePerson(cfg, person);
}

function cmdJoin() {
  const { root, cfg } = rootAndConfig();
  const id = identity(root, cfg);
  const problems = [];
  if (!id.login) problems.push('Sign in to GitHub: gh auth login');
  else if (!id.byLogin) problems.push(`@${id.login} isn't in "people" in ${CONFIG_FILE}. Ask a governance owner to add you.`);
  if (id.byLogin && !id.byEmail) {
    problems.push(`Your git email here (${id.email || 'not set'}) isn't one of yours in the config. Fix one of them, for example:\n`
      + `     git config user.email ${id.byLogin.emails[0] ?? '<the email in the config>'}\n`
      + '     (or set it for every repo of this client with includeIf "gitdir:<client folder>/" in your global git config)');
  }
  console.log(problems.length ? `To finish joining:\n${problems.map((p) => `  - ${p}`).join('\n')}\n` : 'Your identity checks out.\n');
  if (id.byLogin) describePerson(cfg, id.byLogin);
  console.log('\nOpen the repo in Claude Code and trust the folder: it offers the aisdlc plugin. How we work: docs/how-we-work.md');
  if (cfg.board?.number && id.byLogin) cmdStatus({ mine: true }, { root, cfg, login: id.login });
}

function boardItems(cfg, gh) {
  const data = gh.json(['project', 'item-list', String(cfg.board.number), '--owner', cfg.board.owner, '--limit', '1000', '--format', 'json']);
  return (data?.items ?? []).filter((i) => i.content?.number && (!i.content.repository || i.content.repository.toLowerCase() === cfg.project.repo.toLowerCase()));
}

function cmdStatus(flags, known) {
  const { cfg } = known ?? rootAndConfig();
  if (!cfg.board?.number) return console.log('No board in the config yet. Run "aisdlc bootstrap --apply".');
  const items = boardItems(cfg, makeGh());
  const login = known?.login ?? (flags.mine ? makeGh().text(['api', 'user', '--jq', '.login']).trim() : null);
  for (const s of STATUSES.filter((x) => x.key !== 'done')) {
    const here = items.filter((i) => i.status === s.name && (!flags.mine || (i.assignees ?? []).some((a) => a.toLowerCase() === login.toLowerCase())));
    if (!here.length) continue;
    const movers = moversFor(cfg, s.key);
    console.log(`\n${s.name} (${here.length})${s.gate ? '  [human gate]' : ''}`);
    for (const i of here) console.log(`  #${i.content.number} ${i.content.title}  -> ${(i.assignees ?? []).map((a) => `@${a}`).join(', ') || 'unassigned'}`);
    if (movers !== 'anyone') console.log(`  moved here by: ${[...movers].map((m) => cfg.people[m]?.name).join(', ')}`);
  }
  return undefined;
}

function cmdBoardMove([issueArg, ...statusWords]) {
  const { root, cfg } = rootAndConfig();
  const status = statusOf(statusWords.join(' '));
  const issue = Number(String(issueArg ?? '').replace('#', ''));
  if (!issue || !status) throw new Error(`Usage: aisdlc board move <issue> <status>. Statuses: ${STATUSES.map((s) => s.key).join(', ')}`);
  if (!cfg.board?.statusOptions?.[status.key]) throw new Error(`No board option ID for ${status.name} in the config. Run "aisdlc bootstrap --apply".`);
  const person = personByEmail(cfg, gitEmail(root));
  if (!mayMove(cfg, person?.id, status.key)) throw new Error(`You can't move cards to ${status.name} here. See docs/how-we-work.md.`);
  const gh = makeGh();
  // GitHub's item list can lag a few seconds behind an item just added to the board.
  let item = null;
  for (let attempt = 1; attempt <= 4 && !item; attempt += 1) {
    item = boardItems(cfg, gh).find((i) => i.content.number === issue) ?? null;
    if (!item && attempt < 4) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
  }
  if (!item) throw new Error(`#${issue} isn't on the board. Add it (gh project item-add), or turn on the board's auto-add workflow.`);
  gh.text(['project', 'item-edit', '--project-id', cfg.board.projectId, '--id', item.id,
    '--field-id', cfg.board.statusFieldId, '--single-select-option-id', cfg.board.statusOptions[status.key]]);
  console.log(`#${issue}: ${item.status ?? 'no status'} -> ${status.name}`);
}

function cmdCi([which], flags) {
  const { cfg } = rootAndConfig();
  const gh = makeGh();
  if (which === 'gates') return runGates({ cfg, gh, event: readEvent() });
  if (which === 'guard') return runGuard({ cfg, gh, event: readEvent() });
  if (which === 'audit') return runAudit({ cfg, gh, days: Number(flags.days ?? 7) });
  throw new Error('Usage: aisdlc ci gates|guard|audit');
}

export function main(argv) {
  const { positional: [cmd, ...rest], flags } = parseArgs(argv);
  switch (cmd) {
    case 'init': return cmdInit(flags);
    case 'sync': return report(sync(process.cwd()));
    case 'bootstrap': return cmdBootstrap(flags);
    case 'doctor': return cmdDoctor(flags);
    case 'whoami': return cmdWhoami();
    case 'join': return cmdJoin();
    case 'status': return cmdStatus(flags);
    case 'board': if (rest[0] === 'move') return cmdBoardMove(rest.slice(1)); break;
    case 'ci': return cmdCi(rest, flags);
    case 'version': return console.log(VERSION);
    case undefined: case 'help': return console.log(HELP);
    default: break;
  }
  console.error(`Unknown command: ${[cmd, ...rest].join(' ')}\n\n${HELP}`);
  process.exitCode = 2;
  return undefined;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('bin/aisdlc.mjs')) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`aisdlc: ${err.message}`);
    process.exitCode = 1;
  }
}
