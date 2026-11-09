# Adopting aisdlc

## In one repo

1. Install the plugin in Claude Code (once per machine):
   ```bash
   claude plugin marketplace add <owner>/aisdlc
   claude plugin install aisdlc@aisdlc
   ```
2. In the repo, run `/aisdlc:init`. It asks who owns each stage, which stages to adopt and
   how much AI each gets, then writes `.aisdlc/config.json` and runs `sync`.
   Without Claude Code: `node <plugin>/bin/aisdlc.mjs init --github <login>`, then edit the
   config and run `sync`.
3. `node .aisdlc/bin/aisdlc.mjs bootstrap` shows the GitHub plan; `--apply` makes it.
4. Commit on a branch and open a pull request. From then on the repo offers the plugin to
   anyone who opens it in Claude Code.

## Wherever the repo is in its life

| The repo is | Start with | Notes |
| --- | --- | --- |
| New | All stages | `bootstrap --set-default-branch` makes the first stage the default branch. |
| An existing codebase | build, review, release | Existing Issues land in Backlog with no forced re-triage. Add intake and specify when the backlog moves to GitHub. |
| Live in production | build, review, release, operate | Keep `main` as production. Create `dev` (and `test`) with `bootstrap`; your deploy workflow keeps deploying from the same branches. |
| Using Jira or Linear | build, review, release | The board stages need GitHub Projects in v0.1. The PR gates work without the board. |

Stages not adopted are owned by the governance owners and run manual: add them later by
editing the config and running `sync`.

## When someone joins

1. A governance owner adds them to `people` (and to stages) in a pull request.
2. They open the repo in Claude Code, trust the folder, and accept the plugin.
3. `/aisdlc:join` (or `node .aisdlc/bin/aisdlc.mjs join`) checks their identity and shows
   what they own and what's waiting on them.

## Upgrading

`sync` from a newer plugin rewrites only managed files and the rules block in AGENTS.md.
It never touches the config or files the team owns. Review the diff in a pull request like
any change, then `doctor` confirms the repo matches.

## Across companies

Standing it up in an organization for the first time, step by step: [rollout.md](rollout.md).


- **Mirror the framework into each company's organization** (`<org>/aisdlc`) at a release
  tag, and set `framework.repo` in each repo's config to the mirror. The company can audit
  it, it keeps working if you leave, and nobody needs access to your repos. Repos in that
  organization get the plugin from the mirror. Upgrades are a pull request on the mirror.
- **Nothing client-specific goes upstream.** A lesson from one company comes back to the
  framework only after it's been made generic; `npm run check:leaks` fails the build if a
  client name, ID or email gets in.
- **One machine, many clients:** a folder per client; git `includeIf "gitdir:<folder>/"`
  so each client's repos use that client's email (the hook decides who you are from it);
  `gh auth switch` between accounts; each client's own Anthropic key and spend limit.
- **Unattended runs belong in the client's CI**, with their key, not on your laptop: cost,
  logs and secrets stay theirs.
