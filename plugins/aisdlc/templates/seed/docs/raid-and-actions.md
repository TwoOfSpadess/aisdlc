# Risks, assumptions, problems, decisions and actions

Each is a GitHub Issue with its label: `risk`, `assumption`, `problem`, `decision` or
`action-item`. Every one has an owner (the assignee) and a date: when it is due, or when
to check it again. Link it to the epic it belongs to.

| Kind | Holds | Closed when |
| --- | --- | --- |
| Risk | Likelihood, Impact, Plan, Threatens (#n of releases and stories) | It can no longer happen. If it happens, relabel it `problem` with a "Happened on <date>" comment. |
| Assumption | What we believe; how and by when it will be checked | Checked: a comment says whether it held, and what follows. |
| Problem | What is wrong now, and the plan | Resolved. |
| Decision | The question, the options, who decides | Decided: a comment "Decided: … / Why: … / Who and when: …", and a record in `docs/decisions/` if it needs one. |
| Action item | One owned action with a due date | Done. Same-day actions are checklist lines in the standup log instead. |

## Review rhythm

Walk the open items weekly, closest due date first. An item past its date gets a new
date and a one-line reason, or is closed.

## Standup log

One pinned Issue per month ("Standup Log – <Month YYYY>") with one dated comment per
standup: items carried over (and how many times), what was discussed, what each person
is on, blockers, and new same-day actions. An item carried twice becomes an
`action-item` Issue or is dropped with a note.
