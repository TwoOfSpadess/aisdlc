# Design decisions

The framework's own decisions, newest last. Each says what was chosen and why.

## 1. Vendor the runtime and workflows into each repo, not reusable workflows

**Chosen:** `sync` copies the CLI, its library and the aisdlc workflow files into each
adopting repo (`.aisdlc/` and `.github/workflows/aisdlc-*.yml`).
**Why:** a private reusable workflow can't be called from another organization, and a
company shouldn't depend on access to someone else's repository for its merge gates.
Vendored files are versioned with the repo, reviewed in its pull requests, and keep
working if the framework's home changes. `doctor` catches drift; `sync` upgrades.

## 2. JSON config with a hand-written validator, zero dependencies

**Chosen:** `.aisdlc/config.json`, checked by `lib/config.mjs`; a JSON Schema for editors.
**Why:** the hook runs before every tool call and in CI with no install step. YAML would
need a parser dependency. The validator's messages say what to fix in plain words.

## 3. Sign-off is a commit status, not only GitHub's approval

**Chosen:** `aisdlc/sign-off` passes on an owner's approval of the exact head commit, or,
when working solo, the owner's `/signoff <sha>` comment.
**Why:** one person may own every stage, and GitHub won't let anyone approve their own
pull request. The comment is still a recorded act by a named human tied to one commit,
and the audit re-checks it. Teams can turn self-sign-off off (`solo.allowSelfSignoff`).

## 4. Gates run from the default branch; reviews reach them through a relay

**Chosen:** `pull_request_target`, `issue_comment` and `workflow_run` triggers, checking
out only `.aisdlc/` from the default branch. A `pull_request_review` workflow does nothing
but trigger the gates through `workflow_run`.
**Why:** a `pull_request_review` run uses the pull request's own copy of its workflow, so
it could be edited to post a false status. Running from the default branch means a pull
request can't change the rules it is checked against.

## 5. The hook fails open

**Chosen:** an unexpected error in the hook allows the call.
**Why:** a broken seatbelt must not stop all work. GitHub's checks are the binding layer,
and the audit is the backstop. Tests cover the hook's decisions end to end.

## 6. Identity from git's email locally, GitHub login in CI

**Chosen:** a local session acts as the person whose `user.email` is in the config.
**Why:** it's the only identity a hook can read without a network call, and it's per repo,
so a consultant's machine with many clients resolves correctly with `includeIf`. It guards
against mistakes and agents, not impersonation; GitHub uses the authenticated login.
