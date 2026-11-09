# {{project.name}}

<!-- What this project is, in two or three sentences. Your team owns this file, except
the aisdlc rules block below, which `aisdlc sync` keeps current. Any coding agent that
reads AGENTS.md (Claude Code, Copilot, Cursor, Codex and others) gets the same rules. -->

## Build and test

<!-- The commands an agent runs before it opens a pull request, for example:
- `npm ci`, then `npm test`, `npm run typecheck` and `npm run build`
-->

## Security

- Validate input at every boundary. Never build SQL, shell commands or HTML from untrusted input.
- No secrets in code, logs, fixtures or pull requests. Use the project's secret store.
- Name any new dependency in the pull request, and why it is worth having.
- AI-written code gets the same review as anyone's: the build stage's owner is accountable for it.

{{rules}}
