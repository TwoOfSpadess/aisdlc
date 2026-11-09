# aisdlc

A governed AI software factory on GitHub. Every stage of delivery has a human owner (one
person may own several, or all of them), the owner sets how much the AI does in their
stage, and the steps that matter are human gates that GitHub and Claude Code enforce.

It plugs into a repository at any point in its life (new, mid-build or live) and plugs
people in at any stage: everything they need to pick up work is in GitHub.

## What you get

- **A Claude Code plugin** with a skill per stage (`/aisdlc:intake`, `discovery` (a
  discovery meeting transcript in, epics and user stories with evidence on the board out), `specify`, `plan`,
  `build`, `review-prep`, `verify`, `release`, `report`) plus `init`, `join` and `status`,
  and a hook that stops an AI session doing what its person may not do here.
- **GitHub gates**: `aisdlc/sign-off`, `aisdlc/protected-paths`, `aisdlc/promotion` and
  `aisdlc/evidence` on every pull request, a guard on stage branches, and a daily audit.
- **One config file**, `.aisdlc/config.json`: people, the owner and autonomy of each stage,
  owned paths, branches, standing approvals. `docs/how-we-work.md` and CODEOWNERS are
  generated from it.
- **A CLI**, zero dependencies: `init`, `sync`, `bootstrap`, `doctor`, `join`, `whoami`,
  `status`, `board move`.

## Five minutes

```bash
claude plugin marketplace add TwoOfSpadess/aisdlc
claude plugin install aisdlc@aisdlc
```

Then, in the repository you want to adopt it in, start Claude Code and run `/aisdlc:init`.
It asks who owns what, writes the config, and plans the GitHub side without changing
anything until you say so.

## Read next

- [The model](docs/model.md): stages, owners, autonomy, gates, the board.
- [Enforcement](docs/enforcement.md): what binds, on which GitHub plan, and the honest limits.
- [Adopting](docs/adopting.md): new repos, existing ones, live ones, new people, other companies.
- [Rolling out to an organization](docs/rollout.md): the exact steps for an org that has
  never used it, with a pilot repo and a first project, touching nothing else in the org.
- [Security](docs/security.md) and [research](docs/research.md) behind the design.
- [Design decisions](docs/decisions.md).

## Developing the framework

```bash
npm test             # unit and end-to-end tests (Node 22+, git)
npm run coverage
npm run check:leaks  # no client names, IDs or emails in the framework
npm run validate     # claude plugin validate
```

Version: see [CHANGELOG.md](CHANGELOG.md). Origin: [PROVENANCE.md](PROVENANCE.md).
