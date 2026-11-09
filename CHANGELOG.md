# Changelog

## 0.2.1

Fixes from creating stories on the live canary.

- `create-stories.mjs` records each Issue the moment it exists and each later step (board,
  sub-issue link) as it completes, so a run that stops part-way never creates a duplicate.
- An Issue GitHub has already put on the board (new boards auto-add sub-issues) is found
  and still set to Backlog, instead of failing with "Content already exists".
- Evidence quotes render as separate quotes on GitHub.
- `docs/rollout.md`: the step-by-step for standing aisdlc up in an organization that has
  never used it (a framework copy, a pilot repo, a first project), touching nothing else.

## 0.2.0

- New skill, `/aisdlc:discovery`: reads a discovery meeting transcript, works out who is a
  user or stakeholder, and proposes epics and user stories (As a / I want / so that) with
  testable acceptance criteria, open questions, the quotes they came from, and whether each
  was stated or inferred. Checks them against the backlog first.
- `create-stories.mjs` creates an approved proposal on GitHub: epics, then stories as their
  sub-issues, labeled and added to the board in Backlog. Dry run by default; resumable;
  applies the same policy as the hook, so an unattended run needs a standing approval for
  `create-issue` and `move-card`.

## 0.1.1

Fixes from the first live run on GitHub (a throwaway canary repo).

- A `/signoff` comment is now treated as the human gate it is: the hook asks its owner,
  blocks everyone else, and never lets an unattended run post one, including from a
  `--body-file`.
- Windows checkouts with CRLF line endings no longer show as drift in `doctor` or `sync`.
- The guard no longer opens an Issue when a branch is created from existing commits
  (as `bootstrap` does).
- `board move` retries while GitHub's item list catches up with an item just added.
- Sign-off messages keep the login's own capitals; the Git Bash `/signoff` path-mangling
  gotcha is documented in `docs/how-we-work.md`.

## 0.1.0

First version.

- Stage model: eight stages plus governance, each with human owners and an autonomy level;
  human gates; standing approvals for unattended runs.
- Claude Code plugin: skills for every stage plus init, join and status; a PreToolUse hook
  enforcing gates, owned paths, stage branches, unattended-run limits and secret files.
- GitHub: sign-off, protected-paths, promotion and evidence statuses; a guard on stage
  branches; a daily audit of board moves and merges; a ruleset through bootstrap.
- CLI: init, sync, bootstrap, doctor, join, whoami, status, board move, ci.
- Templates: AGENTS.md rules block, CLAUDE.md, issue forms, PR template, decision records,
  RAID guide, Claude Code settings.
