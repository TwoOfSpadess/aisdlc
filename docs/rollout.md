# Rolling aisdlc out to an organization

The exact steps to stand aisdlc up in an organization that has never used it: a copy of
the framework in the org, a blank **pilot** repo for review and discovery, and a repo for
a **project** moving in. Existing repos adopt it later, the same way as the project.

In the commands, replace `ORG` with the organization's GitHub login, `YOU` with your
GitHub login there, and `PROJECT` with the project's repo name.

**What this creates:** three new private repos (`ORG/aisdlc`, `ORG/aisdlc-pilot`,
`ORG/PROJECT`); one board per working repo (a GitHub Project owned by the org, linked
only to its repo); and labels, branches, a ruleset and settings inside each new repo.

**What it never touches:** organization settings, org-wide rulesets, teams, or any
existing repo. It shares two things with the org: Actions minutes come from the org's
allowance, and the boards appear (private) in the org's Projects tab.

## 0. Once, before you start

1. On the machine you'll work from: Node 22 or later, git, the GitHub CLI, Claude Code.
2. Sign the GitHub CLI in as your account in the org, with the scopes aisdlc needs:
   ```bash
   gh auth login --scopes repo,workflow,project
   ```
3. Set the git email you commit with there. The hook decides who you are from it:
   ```bash
   git config --global user.email YOU@example.com
   ```
   Working for several organizations from one machine, use a folder per organization
   and git's `includeIf "gitdir:<folder>/"` to set the right email for each.
4. Confirm with an org owner:
   - you may create private repos and Projects in `ORG`;
   - GitHub Actions is enabled for new repos, and `actions/checkout` and
     `actions/setup-node` are allowed;
   - which plan the org is on: Team or Enterprise enforces the ruleset; Free with
     private repos only flags (never merge red);
   - if the org locks down which Claude Code plugins can be installed, an admin allows
     the `ORG/aisdlc` marketplace. That is the only org-level change, and only then.

## A. Put the framework in the org

1. From your clone of the framework, at a release tag, pack the repo into one file:
   ```bash
   git -C PATH/TO/aisdlc bundle create aisdlc.bundle --all
   ```
   Copy the file to the machine you'll work from. (If your account in the org can read
   the framework's own repository, clone that instead of using a bundle.)
2. Create the org's copy:
   ```bash
   gh repo create ORG/aisdlc --private --description "aisdlc framework (internal copy)"
   ```
   ```bash
   git clone aisdlc.bundle aisdlc && cd aisdlc && git remote set-url origin https://github.com/ORG/aisdlc.git && git push origin main --tags
   ```
3. Install the plugin from the org's copy:
   ```bash
   claude plugin marketplace add ORG/aisdlc
   ```
   ```bash
   claude plugin install aisdlc@aisdlc
   ```
4. Give reviewers read access to `ORG/aisdlc` (repo Settings, Collaborators and teams).
   Reviewing the framework means reading it: start with the README and `docs/model.md`.

Upgrading later: push a newer release to `ORG/aisdlc`, run
`claude plugin marketplace update aisdlc`, then `sync` each repo through a pull request.

## B. The pilot repo: blank, for review and discovery

1. Create it and clone it:
   ```bash
   gh repo create ORG/aisdlc-pilot --private --add-readme --description "Pilot for reviewing the aisdlc framework"
   ```
   ```bash
   gh repo clone ORG/aisdlc-pilot && cd aisdlc-pilot
   ```
2. Open Claude Code in that folder and say:
   > Run /aisdlc:init. This is a new, empty pilot repo for reviewing the framework. I'm
   > YOU (YOU@example.com) and I own every stage for now. Use the framework repo
   > ORG/aisdlc. Branches dev, test, main. Write the config and sync, but don't commit
   > anything or change GitHub.
3. Review `.aisdlc/config.json` and the generated `docs/how-we-work.md`. If reviewers
   will try it hands-on, add them to `people` and hand them stages (for example the
   product person takes intake, specify and verify), then sync again.
4. First commit straight to `main`: the one time a change goes in directly, because the
   stage branches and checks don't exist yet.
   ```bash
   git add -A && git commit -m "chore: adopt aisdlc" && git push origin main
   ```
   The guard opens an Issue saying `main` got a direct push. That's expected for this one
   commit: close it with "initial adoption".
5. Plan the GitHub side (this only shows what it would do), read it, then apply:
   ```bash
   node .aisdlc/bin/aisdlc.mjs bootstrap
   ```
   ```bash
   node .aisdlc/bin/aisdlc.mjs bootstrap --apply --set-default-branch
   ```
   It creates the labels, `dev` and `test`, makes `dev` the default, creates the board
   and, on Team or Enterprise, the ruleset, and writes the board's IDs into the config.
6. Land the board IDs through a pull request, to see the whole loop once: ask Claude to
   commit the config change on a branch and open a pull request into `dev` with the
   template. The four `aisdlc/*` checks appear. Sign off by approving (if someone else
   owns review) or with a comment `/signoff ` and the head commit's first 7 characters.
   Then merge.
7. In the board's Settings, Workflows, turn on "Auto-add to project" for this repo.
8. Try discovery: put a discovery meeting transcript (a Teams or Zoom `.vtt`, or text) in
   `transcripts/`, which is git-ignored, and say `/aisdlc:discovery transcripts/FILE`.
   It proposes epics and stories with the quotes they came from; nothing is created until
   you approve, and then they land in Backlog.

## C. The project repo

1. Check the history for secrets before it leaves your machine:
   ```bash
   git -C PATH/TO/PROJECT log --all --name-only --format= | sort -u | grep -iE "\.env|secret|\.pem|\.key|credential"
   ```
   If anything real shows up, remove it from history first, or bring only the code: copy
   the files into a fresh repo with one first commit.
2. Create an empty repo (no README, so the history pushes cleanly) and push the project's
   current branch to it as `main`:
   ```bash
   gh repo create ORG/PROJECT --private
   ```
   ```bash
   cd PATH/TO/PROJECT && git remote add company https://github.com/ORG/PROJECT.git && git push company HEAD:main && git push company --tags
   ```
3. Work from a fresh clone of the org's repo, so nothing points back at the old copy:
   ```bash
   gh repo clone ORG/PROJECT && cd PROJECT
   ```
4. In Claude Code, in that folder:
   > Run /aisdlc:init. This is an existing codebase that has never been used in
   > production. Adopt all stages; I own them for now. Framework repo ORG/aisdlc.
   > Branches dev, test, main. Keep my existing files and tell me what you merged.
   > Don't commit anything or change GitHub yet.

   It keeps the project's own AGENTS.md, CLAUDE.md, CODEOWNERS, PR template and Claude
   settings, adding only its block or entries. Fill in AGENTS.md's "Build and test"
   section with the real commands: the build skill runs them.
5. Repeat pilot steps 4 to 7: first commit straight to `main` (close the guard's Issue),
   `bootstrap`, `bootstrap --apply --set-default-branch`, the board IDs through a pull
   request, and auto-add.
6. If the project has its own CI, add its check to the ruleset (repo Settings, Rules,
   "aisdlc stage branches", required status checks). Otherwise a pull request can merge
   with a failing build.
7. Fill the backlog: `/aisdlc:discovery` on a discovery transcript, or `/aisdlc:intake`
   on existing notes. Then `/aisdlc:specify` to get the first stories to Ready for Dev,
   and `/aisdlc:build`.
8. Once there's a test site, add its URL under `environments.urls.test` in
   `.aisdlc/config.json`, through a pull request; the verify skill tests there. aisdlc
   doesn't deploy: the project's own deploy workflow does.

## Check each repo

```bash
node .aisdlc/bin/aisdlc.mjs doctor --remote
```

Every line should say `ok`, and `node .aisdlc/bin/aisdlc.mjs status` shows the board.

## Notes

- Do the pilot first. On Team or Enterprise it is the first run of the ruleset step in
  that org; if the step fails, `bootstrap` says so and nothing outside the repo changes.
- Optional: the audit's board check needs a repository secret `AISDLC_AUDIT_TOKEN` with
  read access to the project. Without it, merges are still audited.
- In Git Bash on Windows, `gh` turns a comment starting with `/` into a file path: post
  `/signoff` on GitHub, or set `MSYS_NO_PATHCONV=1`.
