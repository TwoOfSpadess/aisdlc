---
name: build
description: The build stage. Build stories from the board that are in Ready for Dev or Changes Requested and assigned to the current person, in dependency order - card to In Dev first, tests first, one pull request per story with evidence, flag problems back to Refining instead of improvising. Also the playbook for an unattended scheduled build pass. Use for "build the next story", "work the board", "pick up #n", or a daily build run.
argument-hint: "[issue number]"
---

# Build

The person this session works for is accountable for every line it writes. Build what the
story says, prove it with tests, and leave the review owner a pull request they can sign
off on quickly.

## 0. Before you start

- `node .aisdlc/bin/aisdlc.mjs whoami`. Build only items assigned to this person. If they
  don't own **build**, say who does.
- `git status`: if there are uncommitted changes, ask before touching them (unattended:
  commit them as a WIP commit on their own branch; never discard, reset or stash them).
- Compare the board with reality (what is merged to the first stage branch, what is live
  on test) and correct anything wrong after approval, saying so.

## 1. Pick the work

`node .aisdlc/bin/aisdlc.mjs status --mine`. Changes Requested first, then Ready for Dev,
earlier milestones first, in dependency order: read blocked-by links
(`gh api repos/<repo>/issues/<n>/dependencies/blocked_by`) and "Depends on" lines. Skip
an item blocked by anything outside this pass, or one its owners asked to hold, and say so.
If a story needed a plan (`../plan/SKILL.md`), check the design owner approved it.

## 2. For each item

1. **Card first.** `node .aisdlc/bin/aisdlc.mjs board move <n> in-dev` before reading its
   code, branching or editing.
2. **Branch** from the first stage branch: `feat/<n>-short-name` (or `fix/`).
3. **Tests first.** Write the tests for the acceptance criteria, watch them fail, then
   write the code. Follow the project's patterns (AGENTS.md "Build and test").
4. **Owned paths.** If the story needs a change to a path you don't own, don't make it:
   flag it (step 6).
5. **Run the project's checks locally** (tests, types, build) until green.
6. **Flag, don't improvise.** If the story looks infeasible, contradictory or out of date,
   stop that item: comment on the Issue (`<Name>: @<owner>, problem / options /
   recommendation / what it affects`), move it to Refining, keep the assignee, carry on.
7. **Pull request** into the first stage branch, using the template: `Refs #n` (never
   Closes), the AI involvement box ticked, and evidence: tests run and which criteria they
   cover. Commits carry a `Co-Authored-By:` trailer for the model.
8. **Merge only when every check is green**, including `aisdlc/sign-off`, which needs the
   review owner. Never merge red. Squash story PRs.
9. Comment on the Issue: "built as written in PR #m", and any calls you made. The card
   stays In Dev until it's live on test.

Every Issue comment starts with the person's name and ends with
`Source: <name>'s Claude Code session, <date> (no transcript).`

## 3. Finish

List what is merged but not yet on test (`git log --oneline origin/<test>..origin/<first>`)
and ask whether to hand it to the release owner for promotion. Never promote here.
Leave a handoff comment on each Issue you touched.

## Unattended runs

A scheduled build pass is named `aisdlc-build-<anything>`. It may write to GitHub only
what its standing approval in `.aisdlc/config.json` lists (for example comment, open-pr,
push-branch, move-card); the hook blocks the rest, and every human gate. Without a
standing approval it leaves drafts. Stop after about three stories or when context runs
low, leaving unfinished work as a WIP commit on its branch with a note on the card. End
with a short report: what was built (PR links), cards moved, what was skipped or flagged
and why, and what waits on whom.
