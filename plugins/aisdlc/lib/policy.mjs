// Decides whether an AI session may take an action: allow, ask the human, or block.
//
//   - Human gates (approve a PR, promote past the first branch, Ready for Dev, Ready for
//     Prod, close as Done, publish a release) are never done by an unattended run, never
//     by a session whose person does not own the gate, and only after the owner confirms.
//   - Owned paths are changed only in their owners' sessions.
//   - An unattended run writes to GitHub only what a standing approval lists for it.
//   - Local secret files are never read or written by any AI session.

import { ownersOf, standingApproval, STAGES } from './config.mjs';
import { mayMove, moversFor, statusByOptionId, statusOf } from './board.mjs';
import { ownerOfPath } from './paths.mjs';

const ALLOW = { decision: 'allow', reason: '' };
const block = (reason) => ({ decision: 'block', reason });
const ask = (reason) => ({ decision: 'ask', reason });

function names(cfg, ids) {
  const list = [...ids].map((id) => cfg.people[id]).filter(Boolean).map((p) => `${p.name} (@${p.github})`);
  return list.length ? list.join(', ') : 'nobody';
}

function gate(ctx, label, ownerIds) {
  const { cfg, person, run } = ctx;
  const owners = new Set(ownerIds);
  if (run.unattended) return block(`${label} is a human gate. Unattended runs never do it; leave a draft for ${names(cfg, owners)}.`);
  if (!person || !owners.has(person.id)) {
    return block(`${label} is a human gate owned by ${names(cfg, owners)}. Ask them; this session can't do it.`);
  }
  return ask(`${label} is a human gate you own. Confirm only if you want it done now.`);
}

// An unattended run may do `kind` only if its task holds a standing approval for it.
function delegated(ctx, kind) {
  const { cfg, run } = ctx;
  if (!run.unattended) return ALLOW;
  const approval = run.draftOnly ? null : standingApproval(cfg, run.task);
  if (approval && approval.may.includes(kind) && cfg.stages[approval.stage].autonomy === 'delegate') return ALLOW;
  return block(`This unattended run (${run.task ?? 'unnamed'}) has no standing approval for "${kind}". Save it as a draft for the stage owner instead.`);
}

const stageOwners = (cfg, ...stages) => stages.flatMap((s) => ownersOf(cfg, s));

function onBoardMove(ctx, action) {
  const { cfg, person } = ctx;
  const status = action.optionId ? statusByOptionId(cfg, action.optionId) : statusOf(action.status);
  if (!status) return gate(ctx, 'A board move to a status this repo cannot identify', stageOwners(cfg, ...STAGES));
  const movers = moversFor(cfg, status.key);
  if (status.gate) return gate(ctx, `Moving a card to ${status.name}`, [...movers]);
  if (!ctx.run.unattended && !mayMove(cfg, person?.id, status.key)) {
    const who = movers === 'anyone' ? 'people listed in .aisdlc/config.json' : names(cfg, movers);
    return block(`Only ${who} move cards to ${status.name}.`);
  }
  return delegated(ctx, 'move-card');
}

function onMerge(ctx, action) {
  const { cfg } = ctx;
  const [first] = cfg.environments.branches;
  const base = action.pr ? ctx.prBase?.(action.pr) : null;
  if (base && base === first) {
    if (!ctx.run.unattended) return ALLOW; // GitHub's sign-off check still has to be green.
    return delegated(ctx, 'merge-dev');
  }
  const where = base ? `into ${base}` : '(target branch unknown)';
  return gate(ctx, `Merging a promotion pull request ${where}`, ownersOf(cfg, 'release'));
}

function onPush(ctx, action) {
  const { cfg } = ctx;
  if (action.api && !action.branch) {
    return block('This GitHub API call writes to a branch without naming it (so, the default branch). Push a feature branch and open a pull request.');
  }
  const target = action.branch ?? ctx.currentBranch;
  if (action.force) return block('Force-pushing rewrites history. Push a new commit instead.');
  if (target === '*') return block('Pushing every branch at once is not allowed here. Push one branch.');
  if (cfg.environments.branches.includes(target)) {
    return block(`Changes reach "${target}" only through a pull request. Push a feature branch and open one.`);
  }
  return delegated(ctx, 'push-branch');
}

function onWritePath(ctx, relPath) {
  const { cfg, person, run } = ctx;
  const area = ownerOfPath(cfg, relPath);
  if (!area) return ALLOW;
  const label = area.area === 'governance' ? 'the governance owners' : `the ${area.area} owners`;
  if (run.unattended) return block(`${relPath} belongs to ${label}. Unattended runs don't change it; draft the change instead.`);
  if (person && area.owners.includes(person.id)) return ALLOW;
  return block(`${relPath} belongs to ${label} (${names(cfg, area.owners)}). Don't change it another way: comment on the related Issue with the change you want and why, tagging them.`);
}

function onCommit(ctx) {
  const { cfg, person } = ctx;
  const foreign = (ctx.changedOwned ?? []).filter((c) => !(person && c.owners.includes(person.id)));
  if (foreign.length) {
    return block(`Can't commit while files you don't own are changed: ${foreign.map((c) => c.file).join(', ')}. Take them out of the commit and flag the change to their owners.`);
  }
  if (!ctx.run.unattended) return ALLOW;
  const viaBranch = delegated(ctx, 'push-branch');
  return viaBranch.decision === 'allow' ? viaBranch : delegated(ctx, 'open-pr');
}

function onIssueEdit(ctx) {
  const { cfg, person, run } = ctx;
  if (run.unattended) return delegated(ctx, 'create-issue');
  const owners = stageOwners(cfg, 'intake', 'specify');
  if (person && owners.includes(person.id)) return ALLOW;
  return ask(`Changing an Issue's description, labels, milestone or parent is for ${names(cfg, new Set(owners))}. Confirm only if they asked for this change.`);
}

export function evaluate(ctx, action) {
  const { cfg } = ctx;
  switch (action.kind) {
    case 'secret-file': return block('Local secret files are off limits to AI sessions. Ask a person to change them by hand.');
    case 'write-path': return onWritePath(ctx, action.path);
    case 'commit': return onCommit(ctx);
    case 'push': return onPush(ctx, action);
    case 'pr-approve': return gate(ctx, 'Approving a pull request', stageOwners(cfg, 'review', 'release'));
    case 'pr-merge': return onMerge(ctx, action);
    case 'issue-close': return gate(ctx, 'Closing an Issue (Done)', ownersOf(cfg, 'operate'));
    case 'issue-reopen': return gate(ctx, 'Reopening an Issue', stageOwners(cfg, 'operate', 'verify'));
    case 'issue-delete': return block('Issues are never deleted or transferred. Comment on it instead.');
    case 'release-create': return gate(ctx, 'Publishing a release', ownersOf(cfg, 'release'));
    case 'board-move': return onBoardMove(ctx, action);
    case 'pr-create': return delegated(ctx, 'open-pr');
    case 'comment': return delegated(ctx, 'comment');
    case 'issue-create': return delegated(ctx, 'create-issue');
    case 'issue-edit': return onIssueEdit(ctx);
    case 'board-write': case 'gh-write': case 'admin':
      return ctx.run.unattended ? block(`This unattended run can't make that GitHub change (${action.what ?? action.kind}). Save it as a draft.`) : ALLOW;
    case 'api-write': case 'http-github':
      return ctx.run.unattended
        ? block(`This unattended run can't make that GitHub change (${action.what}). Save it as a draft.`)
        : ask(`${action.what} that aisdlc can't check. Confirm only if you asked for exactly this.`);
    default: return ALLOW;
  }
}

// Combines every action's result: any block wins, then any ask, else allow.
export function decide(ctx, actions) {
  const results = actions.map((a) => evaluate(ctx, a));
  const blocked = results.find((r) => r.decision === 'block');
  if (blocked) return blocked;
  const asks = [...new Set(results.filter((r) => r.decision === 'ask').map((r) => r.reason))];
  return asks.length ? ask(asks.join(' ')) : ALLOW;
}
