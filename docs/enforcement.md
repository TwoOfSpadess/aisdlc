# Enforcement

Three layers. Each catches what the one before can't.

| Layer | What it is | Binds | Can be bypassed by |
| --- | --- | --- | --- |
| 1. GitHub | Rulesets, required statuses, code-owner review | Everyone, every tool | Repo admins (logged), anyone who can change workflows (see below) |
| 2. Claude Code hooks | The aisdlc plugin's PreToolUse hook | Claude Code sessions | A determined command the text match misses; a session without the plugin |
| 3. Audit | A daily job that re-checks board moves and merges | Detects, after the fact | Nothing it can see; it can't see what it isn't given a token for |

## What each rule uses

| Rule | GitHub (Team or Enterprise) | GitHub (Free, private repo) | Hook | Audit |
| --- | --- | --- | --- | --- |
| Changes reach stage branches only by PR | Ruleset: PR required, no force push or deletion | `aisdlc guard` opens an Issue | Blocks pushes to stage branches and force pushes | |
| Promotion order | `aisdlc/promotion` required | Flags red | | |
| Sign-off by a stage owner | `aisdlc/sign-off` required | Flags red | Asks the owner before `gh pr review --approve`; blocks others | Re-checks every merge |
| Owned paths | Code-owner review (teams) + `aisdlc/protected-paths` required | Flags red | Blocks edits and commits by non-owners | |
| Evidence in the PR | `aisdlc/evidence` required | Flags red | | |
| Board gates (Ready for Dev, Ready for Prod, Done) | | | Asks the owner; blocks others and unattended runs | Re-checks who moved each card |
| Unattended runs only do what's approved | | | Blocks GitHub writes outside the standing approval, including direct API calls | Bot moves without approval |
| GitHub API writes the hook can't classify | | | Asks the person; blocks unattended runs | |
| Local secret files | | | Blocks reads and writes | |

On a plan without rulesets, the checks still run and turn a pull request red, but GitHub
can't stop a merge. The rule then is simply: **never merge red**, and the guard and audit
make a breach visible.

## Honest limits

- **Anyone who can change a workflow can fake a status.** Commit statuses are posted by
  GitHub Actions, and any workflow with write access can post any status. aisdlc's gates
  run only from the default branch (`pull_request_target`, `issue_comment`,
  `workflow_run`), so a pull request can't change the rules it is checked against, and
  the aisdlc workflows are governance-owned paths. On Team or Enterprise, code-owner
  review makes GitHub itself require the governance owner's approval for any change to
  them. The audit recomputes every merge's sign-off from the reviews, so a faked status
  is found the next day. Treat any new or changed workflow file as high-risk in review.
- **The hook is a text match.** It stops ordinary commands, not a determined attempt to
  get around it. It fails open on unexpected errors, so a broken hook never blocks work;
  GitHub is the binding layer.
- **Identity comes from git's email locally.** Someone can set any email. The hook guards
  against mistakes and agents going off-script, not against a person impersonating
  another; GitHub's checks use the authenticated login.
- **Board moves can't be blocked, only detected.** GitHub has no rule for who may change a
  project field. The hook asks or blocks in Claude Code; the audit catches the rest. The
  audit needs a token that can read the project (`AISDLC_AUDIT_TOKEN`).
- **Solo self-sign-off is a recorded act, not a second pair of eyes.** It's there so one
  person can own every step and still leave an auditable trail. Add a second reviewer for
  anything high-risk.

## Organization-wide Claude Code policy

For a company, managed settings can require the aisdlc marketplace and plugin on every
machine and restrict where plugins come from (`extraKnownMarketplaces`, `enabledPlugins`,
`strictKnownMarketplaces`, `allowManagedHooksOnly`). See Claude Code's "Manage plugins for
your organization". A repository's own `.claude/settings.json` (which `sync` writes) offers
the plugin to anyone who opens the repo and trusts the folder.
