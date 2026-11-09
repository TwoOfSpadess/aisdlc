---
name: review-prep
description: The review stage. Prepare a review packet for a pull request so its review owner can sign off quickly and safely - check results, an acceptance-criteria-to-test map, the risky parts of the diff, security notes, and what the AI wrote. Never approves or merges. Use for "review PR #n", "is this ready to merge", or "prepare the review".
argument-hint: "<pull request number>"
---

# Review prep

Sign-off is the review owner's own act, on the exact head commit. This skill makes that
decision fast and well-informed; it never makes it.

## 1. Gather

- `gh pr view <n> --json title,body,baseRefName,headRefOid,files,author` and `gh pr diff <n>`.
- `gh pr checks <n>`, including the four `aisdlc/*` statuses.
- The story it names (`Refs #n`): acceptance criteria and recent comments.
- The approved plan, if the story had one.

## 2. Check

- **Criteria coverage:** for each acceptance criterion, the test that covers it, or "not
  covered". A criterion with nothing to see by design counts as passed; say so.
- **Scope:** anything in the diff the story didn't ask for.
- **Owned paths:** any file `docs/how-we-work.md` gives to someone else.
- **Security:** input validation at boundaries; queries, shell commands and HTML built from
  input; secrets or personal data in code, logs or tests; new dependencies and why;
  permission or auth changes; and new or changed workflow files (a workflow can post a
  fake check status, so treat workflow changes as high risk).
- **AI-written code:** look hardest at error handling, edge cases, invented APIs or
  options, tests that assert nothing, and duplicated code.
- **Evidence:** does the description show tests run and their result?

## 3. The packet

A short report: a verdict (ready to sign off / needs changes / needs a human look at X),
the criteria table, findings ranked most serious first (file and line, why it matters,
the fix), and what you couldn't check. Show it to the person.

## 4. After

- If they want it posted, post it as a review comment (`gh pr review <n> --comment
  --body-file <file>`). Never `--approve`: the hook stops it outside the owner's own
  confirmation, and an approval should be their own click or `/signoff`.
- Working solo, the owner signs off with a comment `/signoff <first 7 characters of the
  head commit>`. A new push cancels it.
