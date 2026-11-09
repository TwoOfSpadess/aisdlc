---
name: release
description: The release stage. Prepare promotions through the stage branches (dev to test, test to main) with what each carries and what is held back, a rollback plan, and release notes for a milestone - for the release owner to sign off and merge. Never merges a promotion itself. Use for "promote to test", "ship to production", "release notes", or "what's ready to go".
argument-hint: "[test|production|notes <milestone>]"
---

# Release

Every promotion is a pull request from one stage branch to the next, and the release
owner's sign-off and merge are human gates. This skill prepares them.

## 0. Before you start

`node .aisdlc/bin/aisdlc.mjs whoami`. If this person doesn't own **release**, prepare the
promotion as a draft and say who signs it off.

## 1. What would go up

`git fetch` then `git log --oneline origin/<to>..origin/<from>`, and the board. For a
promotion to production, only stories in Ready for Prod go up; anything else on the test
branch must be called out, because a promotion carries the whole branch.

## 2. The promotion pull request

`gh pr create --base <to> --head <from>` with a body:

```
## Built as written
- #12 Story title (PR #m)

## Held back
- #13 Story title: why (link to the flag comment)

## Rollback
How to undo this release: the previous version or tag, the command, and any data step.
```

Never "Closes": stories stay open until checked in production. Then tell the release owner
the PR is ready for their sign-off. Merging is theirs (the hook asks them to confirm).
Promotions are merged with a merge commit, never squashed, so the stage branches keep a
shared history.

## 3. After it is live

- Test stage: move each story to Ready for Test and assign the verify owner, with a "how
  to check" comment on each.
- Production: tag `release-YYYY-MM-DD-<short sha>`, move each story to In Prod and assign
  the operate owner, who checks it in production and closes it.

## 4. Release notes

For a milestone, use the report skill's scripts (install once:
`npm ci --prefix "${CLAUDE_PLUGIN_ROOT}/skills/report/scripts"`):

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/report/scripts/release.mjs" --milestone "<title>" --out <scratch>/release.json
```

Write `<scratch>/release-narrative.json` (format at the top of `release-outline.mjs`): a
two-to-four sentence summary for a non-technical reader, one plain sentence per delivered
item, and known limitations with their Issues. Then:

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/report/scripts/release-outline.mjs" --data <scratch>/release.json --narrative <scratch>/release-narrative.json --out <scratch>/release-outline.json --md <scratch>/release-notes.md
node "${CLAUDE_PLUGIN_ROOT}/skills/report/scripts/build-docx.mjs" <scratch>/release-outline.json "<scratch>/<project> release notes <milestone>.docx"
```

It's a draft (say DRAFT in the title) until every item is delivered and a production tag
exists. Publishing (`gh release create <tag> --verify-tag --notes-file ...`) is a human
gate: show exactly what will be published and let the owner confirm.
