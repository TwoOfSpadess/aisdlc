---
name: join
description: Get a person plugged into an aisdlc repository at any stage of its development - check their GitHub login and git email map to someone in the config, explain the stages they own and the gates they hold, and show what is waiting on them. Use when someone is new to the repo, asks "what's my role here", "how do I get started", or after they were added to the team.
---

# Join this repo

1. Run `node .aisdlc/bin/aisdlc.mjs join` and show what it prints.
2. If it lists anything to fix, walk through each one. For a git email that doesn't match,
   offer both fixes: set it for this repo, or for every repo of this client with an
   `includeIf "gitdir:<client folder>/"` section in their global git config. Never edit
   their global git config without asking.
3. If they aren't in the config yet, don't add them yourself (it's a governance-owned
   file). Draft the change for a governance owner: their login, name, email and the stages
   they should own.
4. Summarize in plain words: the stages they own, the autonomy in each, the human gates
   they hold, and the cards assigned to them ("assigned to me" means "waiting on me").
5. Point them at `docs/how-we-work.md` and the skill for each stage they own.
