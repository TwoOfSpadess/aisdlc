# Decision records playbook

Use when a decision was settled in the source (its owner agreed, not just discussed).

- Only decisions that span stories, are architectural or hard to reverse, or need a lasting
  record get one. Anything narrower is an Open question or a change to its one story.
- If a `decision` Issue exists, propose a comment on it naming the answer and the source.
  Otherwise propose the `decision` Issue first.
- A half-agreed point is a comment on the `decision` Issue, not a record.
- A settled decision that needs no record closes with a proposed comment "Decided: … /
  Why: … / Who and when: …". Its owner closes the Issue.
- The record is a numbered file in `docs/decisions/` (see its README and
  `0000-template.md`). Take the highest number in the folder plus one; right before
  branching, check no open pull request uses it. Draft the text in the proposal only.
- `docs/decisions/` is owned by the design stage (or whoever `docs/how-we-work.md` names).
  In anyone else's session, the record is a draft for its owner, never a commit.
- After approval, apply it as a branch and pull request with `Refs #n` for the `decision`
  Issue. Its owner signs off.
- A record that changes an earlier one says which it supersedes and why. If the source
  contradicts an accepted record, flag a conflict instead of drafting a replacement.
