# Scheduled Monday report

The weekly report, drafted unattended every Monday as a scheduled task named
`draft-only-weekly-report`. It only reads GitHub. The report is saved only after the
operate owner approves it.

1. Work out the period: the previous Monday to Sunday. If
   `~/.aisdlc/drafts/<repo>/reports/last-collected.txt` is later than that Monday, start
   from it with `--overlap 0`.
2. Follow sections 2 to 4 of `../SKILL.md`, using
   `~/.aisdlc/drafts/<repo>/reports/<from> to <to>/` as the working folder. Never ask a
   question: judgment calls go in your summary.
3. Stop there. Don't copy anything to the reports destination.
4. End with the period, the health rating for each release, anything you weren't sure of,
   and the path to the Word file. Send a one-line version as a push notification if that
   tool is available.

The owner reviews the draft in a normal session (`../SKILL.md`, section 5).
