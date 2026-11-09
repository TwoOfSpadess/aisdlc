# Standup log playbook

Use only when the source is a standup or check-in.

## The log

- One pinned Issue per month ("Standup Log – <Month YYYY>"), one dated comment per standup.
  Not on the board, no `action-item` label. If this month's doesn't exist, propose creating
  it and stop for approval. Never close a log Issue.
- The latest comment is the only live checklist. Read it (or, for the first standup of a
  month, the last comment of the previous month's log).

## Before proposing the comment

- From the source, mark each carried-over item done, still open, or dropped. If it's
  unclear, list it under "unclear". Don't guess.
- Boxes ticked since the last standup count as completed; report them.
- An item carried twice must not be carried a third time: propose promoting it to an
  `action-item` Issue, or dropping it with a note.

## The comment

1. The date.
2. Carried over: open items as unchecked boxes with owner and "carried Nx". Completed items
   as plain lines under "Completed since last standup".
3. A short summary of what was discussed (and a retrospective, if one was held:
   `retrospective.md`).
4. What each person is working on, and blockers.
5. New same-day actions, as unchecked boxes with an owner.
6. The source line.

## Other rules

- An action with an owner and a deadline past today is an `action-item` Issue, not a line.
- RAID items mentioned in passing become proposed Issues, not log text.
- Board moves mentioned ("I moved X to Ready for Dev") are suggestions only. Never move a card here.
- At a new month: create and pin the new log, its first comment carrying every open line
  (keep the "carried Nx" counts), and a "Continued in #n" comment on the old log. The
  owner unpins and closes the old one.
