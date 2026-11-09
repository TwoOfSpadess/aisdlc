// Regression tests for the bypasses the first code review found (2026-11-09).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify, writtenPaths } from '../plugins/aisdlc/lib/commands.mjs';
import { evaluateEvidence, evaluatePromotion, evaluateProtectedPaths } from '../plugins/aisdlc/lib/gates.mjs';
import { decide } from '../plugins/aisdlc/lib/policy.mjs';
import { config } from './helpers.mjs';

const cfg = config();
const kinds = (cmd) => classify(cmd).map((a) => a.kind);
const attended = { unattended: false, task: null, stage: null, draftOnly: false };
const decision = (cmd, { person = 'devi', run = attended, currentBranch = 'feat/x' } = {}) =>
  decide({ cfg, person: cfg.people[person], run, currentBranch, prBase: () => 'main', changedOwned: [] }, classify(cmd)).decision;

test('git options before the verb don\'t hide it', () => {
  assert.deepEqual(classify('git -C . push origin main')[0].branch, 'main');
  assert.deepEqual(kinds('git -c core.x=1 --no-pager push origin dev'), ['push']);
  assert.deepEqual(kinds('git --git-dir=.git commit -m x'), ['commit']);
  assert.equal(decision('git -C . push origin main'), 'block');
});

test('HEAD and @ push to the current branch', () => {
  assert.equal(classify('git push origin HEAD')[0].branch, null);
  assert.equal(classify('git push origin @')[0].branch, null);
  assert.equal(decision('git push origin HEAD', { currentBranch: 'dev' }), 'block');
  assert.equal(decision('git push origin HEAD', { currentBranch: 'feat/x' }), 'allow');
});

test('wrapped, substituted and backgrounded commands are seen', () => {
  assert.deepEqual(kinds('bash -c "gh pr merge 5"'), ['pr-merge']);
  assert.deepEqual(kinds('pwsh -Command "gh pr review 5 --approve"'), ['pr-approve']);
  assert.deepEqual(kinds('cmd /c "gh issue close 3"'), ['issue-close']);
  assert.deepEqual(kinds('echo $(gh pr merge 5)'), ['pr-merge']);
  assert.deepEqual(kinds('echo "$(gh issue close 2)"'), ['issue-close']);
  assert.deepEqual(kinds('echo `gh pr merge 5`'), ['pr-merge']);
  assert.deepEqual(kinds('git status & gh pr merge 5'), ['pr-merge']);
  assert.deepEqual(kinds('npm test 2>&1 | tail -5'), [], '2>&1 is a redirect, not a separator');
  const encoded = Buffer.from('gh pr merge 7', 'utf16le').toString('base64');
  assert.deepEqual(kinds(`powershell -EncodedCommand ${encoded}`), ['pr-merge']);
  assert.deepEqual(kinds('& "C:/Program Files/GitHub CLI/gh.exe" pr merge 5'), ['pr-merge']);
  assert.deepEqual(kinds('git commit -m "docs: explain gh pr merge"'), ['commit'], 'a message that mentions a command is not that command');
  assert.equal(decision('bash -c "gh pr merge 5"', { person: 'pat' }), 'block');
});

test('gh api forms that used to slip through', () => {
  assert.deepEqual(classify('gh api -XPUT repos/o/r/pulls/5/merge'), [{ kind: 'pr-merge', pr: 5 }]);
  assert.deepEqual(kinds('gh api graphql -F query=@mutation.graphql'), ['api-write']);
  assert.deepEqual(classify('gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc')[0], { kind: 'push', branch: 'main', api: true, delete: false });
  assert.deepEqual(kinds('gh api repos/o/r/releases -f tag_name=v1'), ['release-create']);
  assert.equal(classify('gh api repos/o/r/merges -f base=test -f head=dev')[0].branch, 'test');
  assert.equal(classify('gh api -X PUT repos/o/r/contents/a.md -f message=x -f content=y')[0].branch, null);
  assert.equal(decision('gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc'), 'block');
  assert.equal(decision('gh api -X PUT repos/o/r/contents/a.md -f message=x'), 'block');
  assert.equal(decision('gh api repos/o/r/issues/3/comments -f body=hi'), 'ask', 'an unrecognized API write asks');
  assert.equal(decision('gh api repos/o/r/issues/3/comments -f body=hi', { run: { unattended: true, task: 'aisdlc-build-daily', draftOnly: false } }), 'block');
});

test('direct API calls and unknown gh commands are writes for unattended runs', () => {
  const run = { unattended: true, task: 'aisdlc-build-daily', stage: 'build', draftOnly: false };
  assert.deepEqual(kinds('curl -X POST -H "Authorization: token $GH_TOKEN" https://api.github.com/repos/o/r/issues'), ['http-github']);
  assert.equal(decision('curl https://api.github.com/repos/o/r/pulls/1/merge -X PUT', { run }), 'block');
  assert.equal(decision('gh gist create notes.md', { run }), 'block');
  assert.deepEqual(kinds('gh search issues bug'), []);
  assert.deepEqual(kinds('gh run view 5'), []);
});

test('closing keywords in every form GitHub accepts', () => {
  const body = (refs) => `${refs}\n## AI involvement\n- [x] None\n## Evidence\nok`;
  const pr = (b) => ({ number: 1, base: 'dev', head: 'f', headSha: 'a', author: 'x', body: b });
  for (const refs of ['Fixes #3', 'Fixes: #3', 'closes o/r#3', 'Resolves https://github.com/o/r/issues/3', 'resolved #3']) {
    assert.equal(evaluateEvidence({ cfg, pr: pr(body(refs)) }).state, 'failure', refs);
  }
  assert.equal(evaluateEvidence({ cfg, pr: pr(body('Refs #3. This fixes the bug in #3\'s form')) }).state, 'success');
});

test('a fork\'s branch named like a stage is not a promotion', () => {
  const fork = { number: 1, base: 'test', head: 'dev', headRepo: 'someone/fork', headSha: 'a', author: 'devi-dev', body: '## Built as written\n- #1' };
  assert.equal(evaluatePromotion({ cfg, pr: fork }).state, 'failure');
  assert.equal(evaluateProtectedPaths({ cfg, pr: fork, files: [{ filename: 'AGENTS.md' }] }).state, 'failure');
  assert.equal(evaluatePromotion({ cfg, pr: { ...fork, headRepo: 'acme/widgets' } }).state, 'success');
});

test('redirects into owned files by any path are writes', () => {
  const owned = ['/CODEOWNERS', '/AGENTS.md'];
  assert.deepEqual(writtenPaths('cat x > /c/Users/me/repo/CODEOWNERS', owned), ['/CODEOWNERS']);
  assert.deepEqual(writtenPaths('echo x >> ../repo/AGENTS.md', owned), ['/AGENTS.md']);
  assert.deepEqual(writtenPaths('echo x > MY-AGENTS.md', owned), [], 'only the file itself');
  assert.deepEqual(writtenPaths('node -e "require(\'fs\').writeFileSync(\'AGENTS.md\', \'x\')"', owned), ['/AGENTS.md']);
});
