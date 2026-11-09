// `aisdlc bootstrap`: sets up the GitHub side of a repo. It plans first and changes
// nothing without --apply. Safe to run again: it only plans what is missing.
//
// Labels, stage branches, the board (statuses, Priority, Size), and a ruleset that
// makes the aisdlc checks required. On a plan without rulesets (Free, private repo)
// the ruleset step is skipped and the checks only flag: never merge red.

import { FIELDS, LABELS, STATUSES } from './board.mjs';
import { GhError } from './gh.mjs';

export const RULESET_NAME = 'aisdlc stage branches';
export const REQUIRED_CHECKS = ['aisdlc/sign-off', 'aisdlc/protected-paths', 'aisdlc/promotion', 'aisdlc/evidence'];

function labelSteps(cfg, gh) {
  const repo = cfg.project.repo;
  const existing = gh.json(['label', 'list', '--repo', repo, '--json', 'name,color,description', '--limit', '500']) ?? [];
  return LABELS.flatMap((l) => {
    const cur = existing.find((e) => e.name.toLowerCase() === l.name);
    if (cur && cur.color.toLowerCase() === l.color.toLowerCase() && cur.description === l.description) return [];
    return [{
      what: `${cur ? 'Update' : 'Create'} label "${l.name}"`,
      run: () => gh.text(['label', 'create', l.name, '--repo', repo, '--color', l.color, '--description', l.description, '--force']),
    }];
  });
}

function branchSteps(cfg, gh, info, setDefaultBranch) {
  const repo = cfg.project.repo;
  const [first] = cfg.environments.branches;
  const steps = cfg.environments.branches
    .filter((b) => !gh.tryJson(['api', `repos/${repo}/branches/${b}`]))
    .map((b) => ({
      what: `Create branch "${b}" from "${info.default_branch}"`,
      run: () => {
        const sha = gh.json(['api', `repos/${repo}/git/ref/heads/${info.default_branch}`]).object.sha;
        gh.text(['api', `repos/${repo}/git/refs`, '-f', `ref=refs/heads/${b}`, '-f', `sha=${sha}`]);
      },
    }));
  if (setDefaultBranch && info.default_branch !== first) {
    steps.push({ what: `Make "${first}" the default branch`, run: () => gh.text(['repo', 'edit', repo, '--default-branch', first]) });
  }
  if (info.delete_branch_on_merge) {
    steps.push({
      what: 'Turn off "Automatically delete head branches" (it deletes a stage branch on every promotion; aisdlc deletes story branches itself)',
      run: () => gh.text(['api', '-X', 'PATCH', `repos/${repo}`, '-F', 'delete_branch_on_merge=false']),
    });
  }
  return steps;
}

const STATUS_MUTATION = `mutation($field: ID!, $options: [ProjectV2SingleSelectFieldOptionInput!]) {
  updateProjectV2Field(input: { fieldId: $field, singleSelectOptions: $options }) { clientMutationId } }`;

export function readBoardIds(fields) {
  const byName = (n) => fields.find((f) => f.name === n);
  const status = byName('Status');
  const statusOptions = {};
  for (const s of STATUSES) {
    const opt = status?.options?.find((o) => o.name === s.name);
    if (opt) statusOptions[s.key] = opt.id;
  }
  const extra = Object.fromEntries(FIELDS.map((f) => [f.name.toLowerCase(), byName(f.name)?.id]).filter(([, id]) => id));
  return { statusFieldId: status?.id, statusOptions, fields: extra };
}

function boardSteps(cfg, gh) {
  if (cfg.board?.projectId) return [];
  const owner = cfg.project.repo.split('/')[0];
  return [{
    what: `Create the board "${cfg.project.name}" for ${owner}, link it to the repo, and set its statuses, Priority and Size`,
    run: () => {
      const ownerType = gh.json(['api', `users/${owner}`]).type;
      const project = gh.json(['project', 'create', '--owner', owner, '--title', cfg.project.name, '--format', 'json']);
      gh.text(['project', 'link', String(project.number), '--owner', owner, '--repo', cfg.project.repo]);
      const list = () => gh.json(['project', 'field-list', String(project.number), '--owner', owner, '--format', 'json']).fields;
      const statusField = list().find((f) => f.name === 'Status');
      gh.graphql(STATUS_MUTATION, {
        field: statusField.id,
        options: STATUSES.map((s) => ({ name: s.name, color: s.color, description: s.description })),
      });
      for (const f of FIELDS) {
        gh.text(['project', 'field-create', String(project.number), '--owner', owner, '--name', f.name,
          '--data-type', 'SINGLE_SELECT', '--single-select-options', f.options.join(',')]);
      }
      return { board: { owner, ownerType, number: project.number, projectId: project.id, url: project.url, ...readBoardIds(list()) } };
    },
  }];
}

export function rulesetBody(cfg) {
  return {
    name: RULESET_NAME,
    target: 'branch',
    enforcement: 'active',
    conditions: { ref_name: { include: cfg.environments.branches.map((b) => `refs/heads/${b}`), exclude: [] } },
    bypass_actors: [],
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      {
        type: 'pull_request',
        parameters: {
          required_approving_review_count: 0,
          dismiss_stale_reviews_on_push: true,
          // Code-owner review is GitHub's own enforcement of owned paths. Working solo,
          // the owner is the author and can't approve, so the protected-paths check does it.
          require_code_owner_review: !cfg.solo.allowSelfSignoff,
          require_last_push_approval: false,
          required_review_thread_resolution: false,
        },
      },
      {
        type: 'required_status_checks',
        parameters: { strict_required_status_checks_policy: false, required_status_checks: REQUIRED_CHECKS.map((context) => ({ context })) },
      },
    ],
  };
}

function rulesetSteps(cfg, gh) {
  const repo = cfg.project.repo;
  let existing;
  try {
    existing = gh.json(['api', `repos/${repo}/rulesets`]) ?? [];
  } catch (err) {
    if (err instanceof GhError && err.forbidden) return [{ what: 'Rulesets are not available on this plan: running flag-only (never merge red)', skip: true }];
    throw err;
  }
  if (existing.some((r) => r.name === RULESET_NAME)) return [];
  return [{
    what: `Create ruleset "${RULESET_NAME}": PRs only, no force-push or deletion, required checks ${REQUIRED_CHECKS.join(', ')}`,
    optional: true,
    run: () => gh.text(['api', '-X', 'POST', `repos/${repo}/rulesets`, '--input', '-'], JSON.stringify(rulesetBody(cfg))),
  }];
}

export function planBootstrap({ cfg, gh, setDefaultBranch = false }) {
  const info = gh.json(['api', `repos/${cfg.project.repo}`]);
  return [
    ...labelSteps(cfg, gh),
    ...branchSteps(cfg, gh, info, setDefaultBranch),
    ...boardSteps(cfg, gh),
    ...rulesetSteps(cfg, gh),
  ];
}

// Runs the steps in order. Returns the config patch the steps produced (board IDs).
export function applyBootstrap(steps, log = () => {}) {
  let patch = {};
  for (const step of steps) {
    if (step.skip) {
      log(`skip  ${step.what}`);
      continue;
    }
    try {
      const out = step.run();
      if (out && typeof out === 'object') patch = { ...patch, ...out };
      log(`done  ${step.what}`);
    } catch (err) {
      if (step.optional && err instanceof GhError && err.forbidden) {
        log(`skip  ${step.what} (not available on this plan: flag-only)`);
        continue;
      }
      throw err;
    }
  }
  return patch;
}
