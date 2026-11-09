# Security

## What we defend against

1. **An agent going off-script**: doing more than asked, skipping a step, or acting for
   someone who didn't ask.
2. **Prompt injection through repository content.** Text in an Issue, a pull request, a
   comment, a web page or a file can carry instructions. In 2026 several coding agents
   integrated with GitHub were reported hijacked this way (see [research.md](research.md)).
3. **People skipping steps under pressure**, honestly.
4. **Secret leakage** through files an agent reads or writes.

Out of scope: a malicious person with admin rights. GitHub's audit log is the control there.

## How aisdlc responds

- **Human gates are not delegable** (approve, promote, Ready for Dev, Ready for Prod,
  Done, publish), so a hijacked agent can't take one.
- **Unattended runs write only what a standing approval lists.** Without one they leave
  drafts. This breaks the "lethal trifecta" (private data, untrusted content, a way to
  send it out) at the write leg: an injected instruction can't post, push or merge.
- **The rules say content is data.** AGENTS.md tells every agent to quote instructions
  found in content and ask, rather than act.
- **Gates run from the default branch**, never from the pull request under check, and
  check out nothing from it.
- **Owned paths** keep agents (and people) out of the files that define the process, the
  workflows included.
- **Local secret files are off limits** to every AI session, reads included.

## What adopting teams should add

- Run unattended agents under a **bot identity** (a GitHub App) with least privilege:
  push branches, open pull requests, comment. Never a person's token. List it in
  `agent.botLogins` so it can never sign off.
- Run them in **ephemeral CI runners** with no secrets beyond the model key and a scoped
  GitHub token, and restricted network egress where the platform allows.
- Give **no single agent session access to several repositories** or clients.
- Turn on **secret scanning and push protection**, and Dependabot.
- Put **security instructions in AGENTS.md** for the project's stack (the OpenSSF guide for
  AI code assistant instructions is a good start).
- Review **new or changed workflow files** as high risk: a workflow can post any status.
