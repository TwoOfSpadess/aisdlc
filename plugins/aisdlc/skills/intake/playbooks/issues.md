# Issues playbook

- Type labels: `epic`, `story`, `spike`, `bug`. RAID and action labels: `risk`,
  `assumption`, `problem`, `decision`, `action-item`. No per-epic labels.
- Epic membership is a native sub-issue link. Stories and spikes go under an epic. RAID and
  action Issues go under the epic they relate to, and name it in their description.
- A new story needs acceptance criteria and a parent epic. Settled details go in the
  description or criteria, with a provenance comment. Tentative points go in an "Open
  questions" checklist, never a free-text "Gaps" section the ready check can't see.
- Ready means: acceptance criteria written, Open questions empty, a parent epic.
- A question that affects one story stays in that story. Propose a `decision` Issue only
  for questions that span stories, are architectural or hard to reverse, or need a record.
- A `spike` is research whose output is findings, often feeding a decision.
- An `action-item` is a longer-lived action with an owner and a due date. Same-day actions
  are standup log lines instead.
- RAID items follow `docs/raid-and-actions.md`: an assignee and a date on each; a risk gets
  Likelihood / Impact / Plan / Threatens (releases and stories as `#n`). Never propose a
  "blocked by" link from a risk: build sessions skip blocked stories.
- A risk that happened: relabel the same Issue `problem` with a "Happened on <date>"
  comment, not a new Issue.
- A settled RAID item gets a closing comment proposed for its owner ("Decided: / Why: /
  Who and when:"), never a close.
- Milestones go on stories only, and only where the milestone and the story clearly agree.
- Where an item refines an existing Issue, propose the exact edit and a sourced comment,
  not a rewrite.
