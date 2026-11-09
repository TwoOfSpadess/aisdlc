import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalize } from '../plugins/aisdlc/lib/config.mjs';
import { evaluateAll, evaluateEvidence, evaluateGuard, evaluatePromotion, evaluateProtectedPaths, evaluateSignoff, signoffSha } from '../plugins/aisdlc/lib/gates.mjs';
import { config, rawConfig } from './helpers.mjs';

const cfg = config();
const SHA = 'abcdef1234567890abcdef1234567890abcdef12';
const pr = (over = {}) => ({ number: 1, base: 'dev', head: 'feat/x', headSha: SHA, author: 'devi-dev', draft: false, body: '', ...over });

test('sign-off: an owner\'s approval on the exact head commit passes', () => {
  const reviews = [{ user: 'devi-dev', state: 'APPROVED', commitId: SHA }];
  assert.equal(evaluateSignoff({ cfg, pr: pr({ author: 'someone' }), reviews }).state, 'success');
});

test('sign-off: stale, author, non-owner and bot approvals do not count', () => {
  const stale = [{ user: 'devi-dev', state: 'APPROVED', commitId: 'old' }];
  assert.equal(evaluateSignoff({ cfg, pr: pr({ author: 'x' }), reviews: stale }).state, 'pending');
  const own = [{ user: 'devi-dev', state: 'APPROVED', commitId: SHA }];
  assert.equal(evaluateSignoff({ cfg, pr: pr(), reviews: own }).state, 'pending', 'the author can\'t sign off their own PR');
  const notOwner = [{ user: 'pat-po', state: 'APPROVED', commitId: SHA }];
  assert.equal(evaluateSignoff({ cfg, pr: pr({ author: 'x' }), reviews: notOwner }).state, 'pending');
});

test('sign-off: a later change request from an owner fails it', () => {
  const reviews = [{ user: 'devi-dev', state: 'APPROVED', commitId: SHA }, { user: 'devi-dev', state: 'CHANGES_REQUESTED', commitId: SHA }];
  assert.equal(evaluateSignoff({ cfg, pr: pr({ author: 'x' }), reviews }).state, 'failure');
});

test('sign-off: a promotion needs a release owner', () => {
  const res = evaluateSignoff({ cfg, pr: pr({ base: 'main', head: 'test' }) });
  assert.match(res.description, /release owner/);
});

test('solo: /signoff with the head commit passes; another commit or a non-owner does not', () => {
  const raw = rawConfig({ solo: { allowSelfSignoff: true } });
  const solo = normalize(raw);
  const ok = evaluateSignoff({ cfg: solo, pr: pr(), comments: [{ user: 'devi-dev', body: `/signoff ${SHA.slice(0, 7)}` }] });
  assert.equal(ok.state, 'success');
  assert.match(ok.description, /\/signoff on abcdef1/);
  const stale = evaluateSignoff({ cfg: solo, pr: pr(), comments: [{ user: 'devi-dev', body: '/signoff 1234567' }] });
  assert.equal(stale.state, 'pending');
  const other = evaluateSignoff({ cfg: solo, pr: pr(), comments: [{ user: 'pat-po', body: `/signoff ${SHA.slice(0, 7)}` }] });
  assert.equal(other.state, 'pending');
  assert.equal(evaluateSignoff({ cfg, pr: pr(), comments: [{ user: 'devi-dev', body: `/signoff ${SHA}` }] }).state, 'pending', 'off for a team');
  assert.equal(signoffSha('looks good\n/signoff ABCDEF1'), 'abcdef1');
  assert.equal(signoffSha('/signoff later'), null);
});

test('sign-off: a draft waits', () => {
  assert.equal(evaluateSignoff({ cfg, pr: pr({ draft: true }) }).state, 'pending');
});

test('protected paths: owners may change their paths; others turn it red', () => {
  const files = [{ filename: 'AGENTS.md' }, { filename: 'src/a.ts' }];
  assert.equal(evaluateProtectedPaths({ cfg, pr: pr({ author: 'pat-po' }), files }).state, 'success');
  const red = evaluateProtectedPaths({ cfg, pr: pr(), files });
  assert.equal(red.state, 'failure');
  assert.match(red.description, /AGENTS\.md \(governance\)/);
  const renamed = [{ filename: 'notes.md', previous_filename: 'docs/decisions/0001.md' }];
  assert.equal(evaluateProtectedPaths({ cfg, pr: pr({ author: 'pat-po' }), files: renamed }).state, 'failure', 'a rename out of an owned path counts');
  assert.equal(evaluateProtectedPaths({ cfg, pr: pr({ base: 'test', head: 'dev' }), files }).state, 'success', 'promotions pass');
});

test('promotion order', () => {
  assert.equal(evaluatePromotion({ cfg, pr: pr() }).state, 'success');
  assert.equal(evaluatePromotion({ cfg, pr: pr({ base: 'test', head: 'dev' }) }).state, 'success');
  assert.equal(evaluatePromotion({ cfg, pr: pr({ base: 'main', head: 'dev' }) }).state, 'failure');
  assert.equal(evaluatePromotion({ cfg, pr: pr({ base: 'release-x' }) }).state, 'success');
});

const GOOD = 'Refs #12\n\n## AI involvement\n\n- [ ] None\n- [x] AI-assisted\n\n## Evidence\n\nnpm test: 40 passed, covers criteria 1-3.\n\n## Sign-off\n';

test('evidence: story, AI involvement and evidence are required into the first stage', () => {
  assert.equal(evaluateEvidence({ cfg, pr: pr({ body: GOOD }) }).state, 'success');
  assert.match(evaluateEvidence({ cfg, pr: pr({ body: GOOD.replace('Refs', 'Closes') }) }).description, /Use "Refs #n"/);
  assert.match(evaluateEvidence({ cfg, pr: pr({ body: GOOD.replace('Refs #12', '') }) }).description, /Name the story/);
  assert.equal(evaluateEvidence({ cfg, pr: pr({ body: GOOD.replace('Refs #12', 'No story: dependency bump') }) }).state, 'success');
  assert.match(evaluateEvidence({ cfg, pr: pr({ body: GOOD.replace('[x]', '[ ]') }) }).description, /Tick one box/);
  const empty = GOOD.replace('npm test: 40 passed, covers criteria 1-3.', '<!-- fill me -->');
  assert.match(evaluateEvidence({ cfg, pr: pr({ body: empty }) }).description, /Fill in "## Evidence"/);
});

test('evidence: a promotion lists what it carries', () => {
  assert.equal(evaluateEvidence({ cfg, pr: pr({ base: 'test', head: 'dev', body: '## Built as written\n- #12' }) }).state, 'success');
  assert.equal(evaluateEvidence({ cfg, pr: pr({ base: 'test', head: 'dev', body: 'stuff' }) }).state, 'failure');
  assert.equal(evaluateEvidence({ cfg, pr: pr({ base: 'gh-pages', head: 'x', body: '' }) }).state, 'success');
});

test('evaluateAll returns all four statuses', () => {
  assert.deepEqual(Object.keys(evaluateAll({ cfg, pr: pr({ body: GOOD }) })), ['aisdlc/sign-off', 'aisdlc/protected-paths', 'aisdlc/promotion', 'aisdlc/evidence']);
});

test('guard: direct and forced pushes to stage branches are problems', () => {
  assert.equal(evaluateGuard({ cfg, branch: 'main', forced: false, mergedPrCount: 1 }), null);
  assert.match(evaluateGuard({ cfg, branch: 'main', forced: false, mergedPrCount: 0 }), /direct push/);
  assert.match(evaluateGuard({ cfg, branch: 'dev', forced: true, mergedPrCount: 1 }), /force-pushed/);
  assert.equal(evaluateGuard({ cfg, branch: 'feat/x', forced: true, mergedPrCount: 0 }), null);
});
