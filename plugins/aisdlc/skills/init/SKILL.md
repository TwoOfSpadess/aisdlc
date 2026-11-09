---
name: init
description: Adopt the aisdlc framework in the current repository at whatever stage it is in (new, existing code, or live in production) - name the human owner of each stage, set AI autonomy, write the config, vendor the runtime, and plan the GitHub side (labels, branches, board, ruleset). Use when asked to set up, adopt, install or onboard aisdlc, or to plug a repo into the AI development lifecycle. Also updates a repo to a new framework version (sync).
argument-hint: "[--stages build,review,...]"
---

# Adopt aisdlc in this repo

Nothing is committed, pushed or changed on GitHub without the person's approval.

## 1. Read the repo

- Confirm it is a git repo with a GitHub `origin`. Note its default branch, whether it has
  code, tags or a deploy workflow, and whether `.aisdlc/config.json` already exists.
- If it exists, this is an update: skip to section 4.
- Say back in two lines what you found and what kind of adoption it is: a new repo, an
  existing codebase, or a live product.

## 2. Settle the owners, one question at a time

1. **Who is on the team?** GitHub login, name and git commit email for each person.
2. **Who owns each stage?** intake, specify, design, build, review, verify, release, operate,
   and governance (who owns the framework's own files). One person may own all of them.
   Recommend: the product lead owns intake, specify, verify and operate; the tech lead
   owns design, build, review and release; governance goes to whoever decides how the
   team works.
3. **Which stages to adopt now?** An existing product often starts with build, review and
   release, and adds the rest later. A stage not adopted is owned by governance and runs
   manual, so every step still has a human owner.
4. **How much AI in each stage?** manual, assist, propose or delegate
   (`docs/how-we-work.md` explains each). Recommend assist everywhere, propose for intake,
   verify and operate. Delegate only once a stage has run well under propose.
5. **Branches:** three stages (`dev`, `test`, `main`) or two (`dev`, `main`)?
6. **Framework source:** this plugin's marketplace repo, or the organization's own mirror
   of it (recommended for a company: `<org>/aisdlc`).

## 3. Write it

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/aisdlc.mjs" init --github <first owner's login> --stages <adopted, comma-separated> --branches dev,test,main [--framework-repo <org>/aisdlc]
```

`init` writes the config with that person owning every stage. Then edit
`.aisdlc/config.json` to match section 2 (people, owners, autonomy, owned `paths` per
stage, for example `/docs/product/` for specify and `/docs/decisions/` for design), and run:

```bash
node "${CLAUDE_PLUGIN_ROOT}/bin/aisdlc.mjs" sync
node .aisdlc/bin/aisdlc.mjs doctor
```

Show the person the generated `docs/how-we-work.md`: it is what the hooks and checks
enforce. Fix the config until they agree with it.

## 4. Update an existing adoption

Run `sync` as above. It rewrites only managed files (the vendored runtime, the aisdlc
workflows, the CODEOWNERS block, `docs/how-we-work.md` and the rules block in AGENTS.md)
and never touches the config or the team's own files. Show the list it prints.

## 5. Plan the GitHub side

```bash
node .aisdlc/bin/aisdlc.mjs bootstrap
```

Show the numbered plan. It changes nothing. On approval, run it again with `--apply`
(add `--set-default-branch` only if they agreed to make the first stage the default
branch). It writes the board's IDs into the config; run `sync` again afterwards.

Then tell them the steps that stay manual:
- Turn on the board's **Auto-add to project** workflow for this repo, so new Issues land
  on the board.
- Add the project's own CI check (build and tests) to the ruleset's required checks.
- For the audit's board checks, add a repository secret `AISDLC_AUDIT_TOKEN` that can read
  the project.
- On a plan without rulesets, the checks only flag: the rule is never merge red.

## 6. Land it

Commit on a new branch (`chore: adopt aisdlc`) and open a pull request into the first
stage branch, filling in the template. Its owner signs off like any other change.
