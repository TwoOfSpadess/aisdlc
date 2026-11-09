---
name: report
description: The operate stage. Produce the weekly status report for stakeholders as Word and PDF from the board, each Issue's history, merged pull requests, commits and deployments - health per release, progress by epic, flow, RAID and decisions, and what's next - for the operate owner to approve. Also the unattended Monday draft. Use for "weekly report", "status update", or "how did last week go".
argument-hint: "[--from YYYY-MM-DD --to YYYY-MM-DD]"
---

# Weekly status report

About two pages for stakeholders: what moved, by release and by epic, how work is flowing,
and what was decided. It summarizes; it never lists every changed item. The operate owner
reviews every report before it goes anywhere. For the unattended Monday draft, follow
`playbooks/scheduled-run.md`.

## 1. Pick the period

The previous Monday to Sunday unless named otherwise. Say the dates back. To continue
from the last report, pass `--from <its collectedAt>` and `--overlap 0`.

## 2. Collect

Once per machine: `npm ci --prefix "${CLAUDE_PLUGIN_ROOT}/skills/report/scripts"`. Then,
from the repo root, into the scratchpad:

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/report/scripts/collect.mjs" --from <date> --to <date> --out <scratch>/week.json
```

It reads only. It finds board moves from each Issue's own timeline and cross-checks merged
pull requests against the first stage branch. Say if it reports pull requests missing from
the branch or changes pushed straight to it.

## 3. Write the narrative

Read `week.json` and write `<scratch>/narrative.json` in the format at the top of
`scripts/outline.mjs`:

- **Health per active release**, from flow, never dates: Green moving; Yellow slowed by
  stuck items or open questions; Red blocked. One sentence of reason each.
- **Executive summary**: a headline sentence, three to five bullets on what moved, then
  "Decisions or help needed", each with its Issue.
- **Epic notes**: one plain sentence per epic that moved: what a user or the team can now do.
- **Open questions and risks to watch**, and **Coming next** (no dates or promises).
- Plain language. People by role or first name, never by login. No emails or secrets.

## 4. Build Word and PDF

```bash
node "${CLAUDE_PLUGIN_ROOT}/skills/report/scripts/outline.mjs" --data <scratch>/week.json --narrative <scratch>/narrative.json --out <scratch>/outline.json
node "${CLAUDE_PLUGIN_ROOT}/skills/report/scripts/build-docx.mjs" <scratch>/outline.json "<scratch>/<project> status report <from> to <to>.docx"
```

The PDF is written next to it (Word, or LibreOffice where Word isn't installed). Look at
the pages before showing them.

## 5. Review, then save

Summarize each section for the owner, make their changes, rebuild until they approve. Save
the files where `reports.destination` in `.aisdlc/config.json` says (a synced folder, for
example); if it isn't set, ask where. Record the run's `collectedAt` in
`~/.aisdlc/drafts/<repo>/reports/last-collected.txt` so the next report starts there.
