# Retrospective playbook

Use when the source is a release retrospective: part of a standup, or a meeting of its own.
One per release, in the first standup after it ships.

## 1. Read the inputs

- The transcript (say where the retrospective starts and ends if it's part of a standup).
- The release's retrospective Issue: the open `action-item` titled "<Release> retrospective",
  and every comment on it that starts "Retro note:".
- Decisions, Issues and pull requests since then that cite it, so nothing settled is
  proposed again.

## 2. Mark each note and each point raised

- **Agreed change**: an owner agreed to change a process. Becomes an `action-item` Issue.
- **Already settled**: name where. Propose nothing.
- **Discussed, no change**: summary only.
- **Not discussed** or **Tentative**: carried to the next release's retrospective Issue as a
  "Retro note:" comment.

## 3. The summary, under four headings

1. **What AI accelerated**
2. **What failed**
3. **What required human judgment**
4. **What process should change**: each agreed change with the Issue it becomes

Two to five plain bullets each; "Nothing raised" if empty. It goes in that day's standup
log comment.

These four headings are the lifecycle's own learning loop: when a stage's autonomy should
go up or down, the evidence is here. Propose an autonomy change as a governance item.

## 4. Then propose

- One `action-item` per agreed change, with owner, due date and a link back.
- The next release's retrospective Issue, with each carried note as a "Retro note:" comment.
- A closing comment "Recorded: …" on the current retrospective Issue; its owner closes it.
