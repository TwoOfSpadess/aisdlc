---
name: specify
description: The specify stage. Run a refinement session with the specify owner on stories in Refining - answer open questions one at a time, check them against decisions and docs, and move the ready ones to Ready for Dev (a human gate). Use for "refine", "groom the backlog", "make these stories ready", or "what's not ready and why".
---

# Specify

The specify owner's answers in the session are the source. Their move to Ready for Dev is
the green light to build, and it is theirs alone.

## 0. Before you start

Run `node .aisdlc/bin/aisdlc.mjs whoami`. If this person doesn't own **specify**, you can
list what isn't ready and why (read-only), but the question loop and every write wait for
the owner.

## 1. Triage (read-only)

- Ask which milestone they are refining, if they haven't said.
- Table every open story in Refining in that milestone, in the board's order: ref, title,
  parent epic, open questions (unticked boxes under "Open questions" only), acceptance
  criteria, blocked by, and a one-line readiness verdict. Add Backlog stories in the
  milestone with an approval row to move them to Refining.
- For each accepted decision record, check some story builds what it decides. List any gap
  and offer a story for it.
- Recommend a batch of about three stories that aren't blocked, one line each on why.
  Wait for them to confirm.

## 2. Question loop, one story at a time

- Show the story briefly. Before asking anything, check `docs/` and `docs/decisions/`.
  Where they already answer a question, say so, name the source, and only ask to confirm.
- Ask one question at a time: why it matters, the realistic options with a one-line
  trade-off each, and your recommendation. Wait for each answer.
- Only the owner's answers are requirements. Make small build-detail calls yourself, say
  so, and write them into the story as the builder's call.
- If a question spans stories, is architectural or hard to reverse, offer to mark it
  "needs a decision record" (for the design owner) instead of settling it here.
- Layout details are a "starter set" the owner may adjust in testing; behavior is firm.
  A criterion that can't be tested until another story exists moves to that story.
- After the last question, show the full proposed description (answered questions ticked
  with **Answer:**) and a sourced comment. Don't apply yet.

## 3. Ready gate

- Table: story, criteria written, open questions empty, parent epic, result.
- For each that passes, propose together: Status Refining -> Ready for Dev, and assignee
  -> whoever will build it. A story never leaves Refining unassigned.
- Show the approval list as numbered rows. The move to Ready for Dev is a human gate: the
  hook will ask the owner to confirm each one.

## 4. Apply, after approval

Use the intake skill's apply-by-script method (`../intake/SKILL.md`, section 8), plus:
`gh issue edit` for descriptions and assignees, `node .aisdlc/bin/aisdlc.mjs board move
<n> <status>` for board moves, and the `gh api` call for blocked-by links the owner
approved. Save each description's old text before replacing it. Afterwards, re-read the
board and report what it shows. Provenance: `Source: <name>, refinement session, <date>.`
