# Changelog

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
