---
name: verify
description: The verify stage. Run the verify owner's acceptance test pass on the test stage - find items in Ready for Test assigned to them, test each against its acceptance criteria in the browser while they watch, keep screenshots and server responses as evidence, then propose pass or fail comments, board moves and new bugs. Also runs unattended as a scheduled pass that leaves drafts. Use for "test what's ready", "retest #n", or reviewing a scheduled run's drafts.
argument-hint: "[release milestone]"
---

# Verify

One test pass, then one proposal. Nothing is written to GitHub before the verify owner
approves. Pass (Ready for Prod) is a human gate: the owner confirms each one.

For the unattended daily pass, follow `playbooks/scheduled-run.md` instead.

## 0. Before you start

`node .aisdlc/bin/aisdlc.mjs whoami`. Only the **verify** owner's session runs this pass.
The test site is `environments.urls` in `.aisdlc/config.json` for the test stage.

## 1. Find the items

`node .aisdlc/bin/aisdlc.mjs status --mine`, keeping Ready for Test (and the release they
named). For each, read the description and the last few comments: the builder's latest
comment says what changed and how to check it; an earlier tester's says what failed. Show
a table before testing.

## 2. Open the test site

Open it in the built-in browser. If it shows a sign-in page, the person signs in
themselves: never enter their email, password or passphrase.

## 3. Test each item

- Strictly against the acceptance criteria, one at a time. Use the builder's "how to check"
  steps, then fill the gaps.
- Retest a failed item where it failed. If it fails there, repeat on fresh data before
  calling it a fail.
- Behavior outside a story's criteria never fails the story: propose it as a `bug`.
- Narrate in a line or two as you go; the person is watching the browser.
- Leave their data as you found it, or list what you changed.
- Evidence for each result that matters: a screenshot saved as
  `evidence/<issue>-<short-name>.png` in the scratchpad, the server's response for anything
  generated, and exact quotes with the time.

## 4. Propose the results

| Result | Status | Assignee | Comment |
| --- | --- | --- | --- |
| Pass | Ready for Test -> Ready for Prod | -> release owner | What passed, briefly |
| Fail | Ready for Test -> Changes Requested | -> builder | Which criterion failed, quotes, where and when |

Then proposed bugs (what you saw, related story). A judgment call gets its own question
with options and your recommendation, one at a time.

## 5. Write after approval

Comments in the owner's voice, ending `Source: <name>'s Claude Code test session on test,
<date> (no transcript).` Post with `gh issue comment <n> --body-file <file>`, move cards with
`node .aisdlc/bin/aisdlc.mjs board move <n> ready-for-prod` (the hook asks the owner to
confirm the gate) or `changes-requested`, and reassign. `gh` can't attach images: offer to
upload screenshots through the person's own browser session, or post text only.

## 6. Finish

List test data left behind, and offer a handoff comment.

`node "${CLAUDE_SKILL_DIR}/scripts/run-cost.mjs"` totals a run's tokens if they want the cost.
