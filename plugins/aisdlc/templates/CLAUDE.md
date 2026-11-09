@AGENTS.md

# Claude Code

- The aisdlc plugin has a skill for each stage: `/aisdlc:intake` (and `/aisdlc:discovery`,
  which turns a discovery meeting into epics and user stories), `/aisdlc:specify`,
  `/aisdlc:plan`, `/aisdlc:build`, `/aisdlc:review-prep`, `/aisdlc:verify`,
  `/aisdlc:release` and `/aisdlc:report`, plus `/aisdlc:status` and `/aisdlc:join`.
- Its hooks stop this session doing what its person may not do here, and ask before
  any human gate. If one blocks you, don't look for a way around it: say what it said.
