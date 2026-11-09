# Changelog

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
