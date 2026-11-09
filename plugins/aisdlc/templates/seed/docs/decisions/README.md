# Decision records

Lasting decisions: ones that span several stories, are architectural or hard to
reverse, or need a record of why. A question that affects one story stays on that story.

- One file per decision, numbered: `0001-short-title.md`. Take the highest number in this
  folder plus one, and check no open pull request already uses it.
- Copy `0000-template.md`. Status is Proposed until its owner accepts it.
- Never change what an accepted record decides. Write a new record that supersedes it,
  and say so in both. Fixing a stale link is fine.
- Records change only through a pull request. Who owns this folder is in
  `docs/how-we-work.md`, "Owned paths".
