// The pull request gates GitHub checks, as pure functions over data the CI command
// fetches. Each returns { state: 'success' | 'pending' | 'failure', description }.
//
//   aisdlc/sign-off        a human owner of the stage signed off on the exact head commit
//   aisdlc/protected-paths owned paths were changed only by their owners
//   aisdlc/promotion       dev -> test -> main, never skipping a stage
//   aisdlc/evidence        the PR names its story, says what AI did, and shows evidence

import { isBot, loginsOf, ownersOf, personByLogin } from './config.mjs';
import { ownerOfPath } from './paths.mjs';

const ok = (description) => ({ state: 'success', description });
const pending = (description) => ({ state: 'pending', description });
const fail = (description) => ({ state: 'failure', description });
const lower = (s) => String(s ?? '').toLowerCase();

// A promotion comes from the stage branch below, in this repository: a fork's branch
// that happens to be named "dev" is not one. headRepo is undefined when unknown (tests).
export const isPromotion = (cfg, pr) => {
  const b = cfg.environments.branches;
  const i = b.indexOf(pr.base);
  const sameRepo = pr.headRepo === undefined || lower(pr.headRepo) === lower(cfg.project.repo);
  return i > 0 && b[i - 1] === pr.head && sameRepo;
};

export function signoffStage(cfg, base) {
  return base === cfg.environments.branches[0] ? 'review' : 'release';
}

// reviews: [{ user, state, commitId }] in submission order; comments: [{ user, body }].
export function evaluateSignoff({ cfg, pr, reviews = [], comments = [] }) {
  if (pr.draft) return pending('Draft pull request: sign-off starts when it is ready for review');
  const stage = signoffStage(cfg, pr.base);
  const owners = new Set(loginsOf(cfg, ownersOf(cfg, stage)).map(lower));
  const isOwner = (login) => owners.has(lower(login)) && !isBot(cfg, login);
  const latest = new Map();
  for (const r of reviews) if (isOwner(r.user) && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) latest.set(lower(r.user), r);
  const blocked = [...latest.values()].find((r) => r.state === 'CHANGES_REQUESTED');
  if (blocked) return fail(`@${blocked.user} requested changes (${stage} owner)`);
  const approved = [...latest.values()].find((r) => r.state === 'APPROVED' && r.commitId === pr.headSha && lower(r.user) !== lower(pr.author));
  if (approved) return ok(`Signed off by @${approved.user} (${stage} owner)`);
  if (cfg.solo.allowSelfSignoff) {
    const self = comments.find((c) => isOwner(c.user) && signoffSha(c.body) && pr.headSha.startsWith(signoffSha(c.body)));
    if (self) return ok(`Signed off by @${self.user} (${stage} owner, /signoff on ${pr.headSha.slice(0, 7)})`);
  }
  const who = loginsOf(cfg, ownersOf(cfg, stage)).map((o) => `@${o}`).join(', ') || 'nobody';
  const how = cfg.solo.allowSelfSignoff ? `approve, or comment "/signoff ${pr.headSha.slice(0, 7)}"` : 'approve (not the author)';
  return pending(`Waiting for a ${stage} owner (${who}) to ${how}`);
}

export function signoffSha(body) {
  const m = String(body ?? '').match(/^\s*\/signoff\s+([0-9a-f]{7,40})\b/im);
  return m ? m[1].toLowerCase() : null;
}

// files: [{ filename, previous_filename }]
export function evaluateProtectedPaths({ cfg, pr, files = [] }) {
  if (isPromotion(cfg, pr)) return ok('Promotion: already checked on the way into the first stage');
  const author = personByLogin(cfg, pr.author);
  const touched = [...new Set(files.flatMap((f) => [f.filename, f.previous_filename]).filter(Boolean))];
  const hits = touched
    .map((file) => ({ file, area: ownerOfPath(cfg, file) }))
    .filter(({ area }) => area && !(author && area.owners.includes(author.id)));
  if (hits.length === 0) return ok('No owned path changed by someone other than its owner');
  const first = hits[0];
  return fail(`${hits.length} owned file(s) changed by a non-owner, e.g. ${first.file} (${first.area.area})`);
}

export function evaluatePromotion({ cfg, pr }) {
  const b = cfg.environments.branches;
  const i = b.indexOf(pr.base);
  if (i <= 0) return ok(i === 0 ? `Into ${pr.base}: the first stage` : `Into ${pr.base}: not a stage branch`);
  if (isPromotion(cfg, pr)) return ok(`Promotion ${pr.head} -> ${pr.base}`);
  if (b[i - 1] === pr.head) return fail(`"${pr.head}" comes from another repository: promotions come only from this one`);
  return fail(`Only "${b[i - 1]}" may be merged into "${pr.base}"; this PR is from "${pr.head}"`);
}

// Every form GitHub treats as closing: "Fixes #3", "fixes: #3", "closes o/r#3", an Issue URL.
const CLOSING = /\b(close[sd]?|fix(e[sd])?|resolve[sd]?)\b\s*:?\s*(?:[\w.-]+\/[\w.-]+#|https?:\/\/\S*\/issues\/|#)\d+/i;

function section(body, title) {
  const re = new RegExp(`^##\\s+${title}\\s*$([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'im');
  const m = String(body ?? '').match(re);
  return m ? m[1].replace(/<!--[\s\S]*?-->/g, '').trim() : null;
}

export function evaluateEvidence({ cfg, pr }) {
  const body = String(pr.body ?? '');
  if (CLOSING.test(body)) return fail('Use "Refs #n", not Closes/Fixes: closing an Issue is the operate owner\'s gate');
  if (isPromotion(cfg, pr)) {
    return section(body, 'Built as written') !== null ? ok('Promotion lists what it carries') : fail('Promotion PR needs a "## Built as written" section');
  }
  if (pr.base !== cfg.environments.branches[0]) return ok('Not into a stage branch');
  if (!/\bRefs\s+#\d+/i.test(body) && !/^No story:\s*\S/im.test(body)) return fail('Name the story with "Refs #n" (or "No story: <why>")');
  const ai = section(body, 'AI involvement');
  if (!ai || !/\[x\]/i.test(ai)) return fail('Tick one box under "## AI involvement"');
  const evidence = section(body, 'Evidence');
  if (!evidence) return fail('Fill in "## Evidence": tests run, acceptance criteria covered, screenshots');
  return ok('Story, AI involvement and evidence are present');
}

export function evaluateAll(input) {
  return {
    'aisdlc/sign-off': evaluateSignoff(input),
    'aisdlc/protected-paths': evaluateProtectedPaths(input),
    'aisdlc/promotion': evaluatePromotion(input),
    'aisdlc/evidence': evaluateEvidence(input),
  };
}

// A push that landed on a protected branch without a merged PR, or rewrote history.
// Creating a branch from commits that already exist (bootstrap does) brings nothing new.
export function evaluateGuard({ cfg, branch, forced, mergedPrCount, created = false, newCommits = 1 }) {
  if (!cfg.environments.branches.includes(branch)) return null;
  if (forced) return 'was force-pushed, which rewrites its history';
  if (created && newCommits === 0) return null;
  if (mergedPrCount === 0) return 'received a direct push that did not come through a pull request';
  return null;
}
