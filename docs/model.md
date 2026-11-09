# The model

aisdlc is a way to run AI-assisted software delivery on GitHub where every step has a
human owner. This page is the specification; the code in `plugins/aisdlc/lib/` implements
it, and `test/` checks it.

## Principles

1. **Every stage has a human owner.** One person may own several stages, or all of them.
   A stage nobody adopted is owned by the governance owners and runs manual. There is no
   step without a name against it.
2. **The owner sets the autonomy.** How much the AI does is a per-stage choice, written in
   config, changed by pull request.
3. **Some steps are human gates.** The owner takes them personally, never an unattended run.
4. **State lives in GitHub.** The board, Issues, pull requests and their comments hold
   everything a person needs to pick up any stage. Nothing lives only in a local file.
5. **Enforcement is layered.** GitHub binds everyone; Claude Code hooks are the seatbelt;
   a daily audit catches what slipped through. See [enforcement.md](enforcement.md).
6. **Evidence at every boundary.** A gate is signed on evidence (tests mapped to
   acceptance criteria, screenshots, what the AI did), not on trust.

## Stages

| Stage | Purpose | What the AI may do | The human gate |
| --- | --- | --- | --- |
| Intake | Requests, meetings and documents become Issues | Propose new Issues and updates from a source; turn a discovery meeting into epics and user stories with the quotes they came from | Approves the proposal |
| Specify | A story's acceptance criteria get settled | Find gaps and conflicts, draft criteria | **Ready for Dev** |
| Design | Large or risky work is planned before it's built | Draft a plan or decision record | Approves the plan; owns decisions |
| Build | A story becomes a tested pull request | Tests first, code, one PR per story with evidence | Accountable for the code |
| Review | A PR may enter the first stage branch | Prepare a review packet; never approve | **Sign-off** on the exact head commit |
| Verify | The story works on the test stage | Run the test pass, draft pass or fail | **Ready for Prod** |
| Release | Tested work is promoted, and can be rolled back | Draft promotions, notes, rollback plan | **Sign-off and merge** of each promotion; publishing |
| Operate | It works in production; we learn | Draft reports, retrospectives, metrics | **Done** (closing the Issue) |

**Governance** owns the framework itself: `.aisdlc/config.json`, the rules in AGENTS.md,
the aisdlc workflows, CODEOWNERS. Changing who owns what is a governance decision.

## Autonomy levels

| Level | Meaning |
| --- | --- |
| manual | No AI in this stage. |
| assist | The AI drafts in the owner's own session; the owner applies each change. |
| propose | The AI may run unattended, but only leaves drafts for the owner to approve. |
| delegate | The AI applies the writes a standing approval lists, and the owner audits after. |

A standing approval names one unattended task, its stage (which must be at delegate) and
the writes it may make, from a fixed list: `comment`, `create-issue`, `open-pr`,
`push-branch`, `move-card`, `merge-dev`. No standing approval can include a human gate.

The retrospective's four questions (what AI accelerated, what failed, what needed human
judgment, what should change) are the evidence for raising or lowering a stage's autonomy.

## Human gates

Never delegated, never taken by an unattended run, and in the owner's own session
confirmed by the owner each time:

- approving a pull request (an approving review or a `/signoff` comment), and merging a
  promotion past the first stage branch;
- moving a card to Ready for Dev, Ready for Prod or Done (closing the Issue);
- publishing a release;
- changing an owned path you don't own (you flag it instead).

## The board

| Status | Who moves a card here |
| --- | --- |
| Backlog | Anyone on the team |
| Refining | Specify, design or build owners (build flags a problem back here) |
| Ready for Dev | Specify owners (gate) |
| In Dev | Whoever builds it, before any other work on it |
| Ready for Test | Build or release owners, once it's live on test |
| In Test, Changes Requested | Verify owners |
| Ready for Prod | Verify owners (gate) |
| In Prod | Release owners, once it's live |
| Done | Operate owners, by closing the Issue (gate) |

The assignee is whoever holds the next move: "assigned to me" means "waiting on me".

## Branches and sign-off

Feature branch -> first stage (`dev`) -> `test` -> `main`, each step a pull request (two
stages are allowed: `dev` -> `main`). A pull request into the first stage needs a sign-off
from a review owner; a promotion needs one from a release owner.

A sign-off is an approving review on the exact head commit by an owner who isn't the
author. Working solo, where the owner is always the author, the owner signs off with a
comment `/signoff <head commit, at least 7 characters>`. Either way it is a recorded act
by a named human, tied to one commit: a new push cancels it.

## Owned paths

Each stage can own paths (for example specify owns `/docs/product/`, design owns
`/docs/decisions/`); governance always owns the framework's files. Only owners change them.
CODEOWNERS is generated from the same list, so GitHub's code-owner review, the
`aisdlc/protected-paths` check and the hook all read one source.

## Identity

A local AI session acts as the person whose git `user.email` is in the config. Someone
not in the config acts as nobody: ordinary work is allowed, but owned paths and gates are
closed. In CI, people are matched by GitHub login. Bots (logins ending `[bot]` or listed
in `agent.botLogins`) never sign off and never own anything.

## Plug in at any point

- **A repo at any stage of its life**: `init` adopts a new repo, an existing codebase or a
  live product, and only the stages you choose. See [adopting.md](adopting.md).
- **A person at any stage**: `join` checks their identity and shows what they own and
  what's waiting on them; `docs/how-we-work.md` is generated from the config.
- **Any coding agent**: the rules are in AGENTS.md, which Claude Code, Copilot, Cursor,
  Codex and others read, and the gates GitHub enforces apply to every tool.
