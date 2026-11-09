---
name: plan
description: The design stage. Before a large, risky or architectural story is built, draft a short technical plan (or a decision record) with options and trade-offs for the design owner to approve. Use for "plan this story", "how should we build #n", "write an ADR", or when a story is sized L/XL, touches security, data or architecture, or the build skill flags it as needing a plan.
argument-hint: "<issue number>"
---

# Plan

A plan agrees how something will be built before code is written, so the build can follow
it instead of improvising. It is short: one screen, not a spec.

## 0. Before you start

Run `node .aisdlc/bin/aisdlc.mjs whoami`. The design owner approves plans and owns
`docs/decisions/`. In anyone else's session, the plan is a draft for them.

## 1. When a plan is needed

Recommend one when a story is sized L or XL, changes data shape or a public interface,
touches authentication, money or personal data, adds a dependency or a service, or the
team hasn't built anything like it. Otherwise say no plan is needed and why.

## 2. Read first

The story and its acceptance criteria, its epic, `docs/decisions/`, and the code it will
touch (find the existing patterns and follow them). List what you don't know.

## 3. Draft the plan as a comment on the story

```
<Name>: plan for #<n> (draft, for @<design owner>)

Approach: two or three sentences.
Changes: the files or modules, and what changes in each.
Data: schema or migration changes, and how the release before it still works.
Risks: what could break, and how the tests will catch it.
Tests: which acceptance criterion each test covers.
Options considered: each with one line on why not.
Open questions: checkboxes.

Source: <name>'s session, <date>.
```

If a choice spans stories or is hard to reverse, draft a decision record instead
(`../intake/playbooks/decision-records.md`) and link it from the comment.

## 4. Approval

Show the draft and wait. Post it only after the person approves, then ask the design owner
to approve it on the Issue (a comment "Plan approved" is enough). The build skill looks
for that comment before building a story that needed a plan.
