# aisdlc (the framework itself)

This repository is the aisdlc framework: a Claude Code plugin and marketplace, a CLI, and
the templates it installs in other repositories. The specification is `docs/model.md`.

## Layout

- `plugins/aisdlc/lib/`: the logic, zero dependencies. Hooks, CLI and CI all use it.
- `plugins/aisdlc/hooks/`, `bin/`, `skills/`, `templates/`, `schema/`.
- `test/`: node:test, unit and end-to-end. `npm test`.
- `docs/`: model, enforcement, adopting, security, research, decisions.

## Rules

- Tests first for any change to `lib/`, `hooks/` or `bin/`. `npm test` and
  `npm run check:leaks` pass before a pull request.
- No runtime dependencies in `lib/`, `hooks/` or `bin/`: they run in hooks and CI with no
  install step. Node 22+.
- Never put a client's name, organization, IDs, URLs or people in this repository. Lessons
  from a client come back only once made generic. `npm run check:leaks` enforces the
  patterns it can; your judgment covers the rest.
- A behavior change updates `docs/model.md` or `docs/enforcement.md` in the same pull
  request, and `CHANGELOG.md`. A version bump changes `lib/version.mjs`, `plugin.json`,
  `marketplace.json` and `package.json` together (a test checks).
- Managed templates are overwritten in every adopting repo on `sync`: change them
  carefully, and never in a way that removes a team's own content.
