import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify, mentionsSecretFile, segments, words, writtenPaths } from '../plugins/aisdlc/lib/commands.mjs';

const kinds = (cmd) => classify(cmd).map((a) => a.kind);

test('segments split on shell operators but not inside quotes', () => {
  assert.deepEqual(segments('a && b | c; d || e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(segments('gh issue comment 1 --body "a; b && c"'), ['gh issue comment 1 --body "a; b && c"']);
  assert.deepEqual(words(`gh pr create --title "two words" -b 'x y'`), ['gh', 'pr', 'create', '--title', 'two words', '-b', 'x y']);
});

test('pull request gates are recognized', () => {
  assert.deepEqual(classify('gh pr merge 12 --squash'), [{ kind: 'pr-merge', pr: 12 }]);
  assert.deepEqual(classify('gh pr merge https://github.com/a/b/pull/7'), [{ kind: 'pr-merge', pr: 7 }]);
  assert.deepEqual(classify('gh pr review 5 --approve'), [{ kind: 'pr-approve', pr: 5 }]);
  assert.deepEqual(kinds('gh pr review 5 -c -b ok'), ['comment']);
  assert.deepEqual(kinds('gh pr review 5 --request-changes'), ['gh-write']);
  assert.deepEqual(kinds('gh pr create --fill && gh pr comment 3 -b hi'), ['pr-create', 'comment']);
  assert.deepEqual(kinds('gh pr view 3'), []);
});

test('issue actions are recognized', () => {
  assert.deepEqual(kinds('gh issue close 4'), ['issue-close']);
  assert.deepEqual(kinds('gh issue delete 4 --yes'), ['issue-delete']);
  assert.deepEqual(kinds('gh issue transfer 4 x/y'), ['issue-delete']);
  assert.deepEqual(kinds('gh issue reopen 4'), ['issue-reopen']);
  assert.deepEqual(kinds('gh issue edit 4 --add-label bug'), ['issue-edit']);
  assert.deepEqual(kinds('gh issue create -t x'), ['issue-create']);
  assert.deepEqual(kinds('gh issue list --state open'), []);
});

test('board moves are recognized from gh and from the aisdlc CLI', () => {
  assert.deepEqual(classify('gh project item-edit --project-id P --id I --field-id F --single-select-option-id o-rfd'), [{ kind: 'board-move', optionId: 'o-rfd' }]);
  assert.deepEqual(classify('node .aisdlc/bin/aisdlc.mjs board move 12 ready for dev'), [{ kind: 'board-move', issue: 12, status: 'ready for dev' }]);
  assert.deepEqual(classify('node "C:/x/bin/aisdlc.mjs" board move #3 "In Dev"'), [{ kind: 'board-move', issue: 3, status: 'In Dev' }]);
  assert.deepEqual(kinds('gh project item-list 1 --owner acme'), []);
  assert.deepEqual(kinds('gh project item-add 1 --owner acme --url u'), ['board-write']);
});

test('gh api writes are recognized, including gates through the API', () => {
  assert.deepEqual(classify('gh api -X PUT repos/a/b/pulls/9/merge'), [{ kind: 'pr-merge', pr: 9 }]);
  assert.deepEqual(kinds('gh api repos/a/b/pulls/9/reviews -f event=APPROVE'), ['pr-approve']);
  assert.deepEqual(kinds('gh api -X PATCH repos/a/b/issues/9 -f state=closed'), ['issue-close']);
  assert.deepEqual(kinds(`gh api graphql -f query='mutation { updateProjectV2ItemFieldValue(input: {}) { clientMutationId } }'`), ['board-move']);
  assert.deepEqual(kinds(`gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'`), ['pr-merge']);
  assert.deepEqual(kinds(`gh api graphql -f query='mutation { addLabelsToLabelable(input: {}) { clientMutationId } }'`), ['api-write']);
  assert.deepEqual(kinds(`gh api graphql -f query='query { viewer { login } }'`), []);
  assert.deepEqual(kinds('gh api repos/a/b/issues -f title=x'), ['api-write']);
  assert.deepEqual(kinds('gh api repos/a/b/issues --paginate'), []);
  assert.deepEqual(kinds('gh api -X GET repos/a/b/issues -f state=open'), []);
  assert.deepEqual(classify('gh api -X DELETE repos/a/b/git/refs/heads/test'), [{ kind: 'push', branch: 'test', api: true, delete: true }]);
});

test('admin and release commands are recognized', () => {
  assert.deepEqual(kinds('gh release create v1'), ['release-create']);
  assert.deepEqual(kinds('gh label delete bug && gh secret set X && gh repo edit --visibility public'), ['admin', 'admin', 'admin']);
  assert.deepEqual(kinds('gh workflow run deploy.yml; gh run rerun 5'), ['admin', 'admin']);
});

test('git push targets, force and deletion are parsed', () => {
  assert.deepEqual(classify('git push origin feat/x'), [{ kind: 'push', branch: 'feat/x', force: false, delete: false }]);
  assert.deepEqual(classify('git push -u origin HEAD:refs/heads/main'), [{ kind: 'push', branch: 'main', force: false, delete: false }]);
  assert.deepEqual(classify('git push --force-with-lease origin feat/x')[0].force, true);
  assert.deepEqual(classify('git push origin +feat/x')[0].force, true);
  assert.deepEqual(classify('git push origin --delete test')[0], { kind: 'push', branch: 'test', force: false, delete: true });
  assert.deepEqual(classify('git push')[0], { kind: 'push', branch: null, force: false, delete: false });
  assert.deepEqual(classify('git push --all origin')[0].branch, '*');
  assert.deepEqual(kinds('git commit -m "x" && git status'), ['commit']);
  assert.deepEqual(kinds('C:/Program Files/Git/cmd/git.exe push origin dev'), ['push']);
});

test('writes to owned paths are spotted, reads are not', () => {
  const owned = ['/AGENTS.md', '/docs/decisions/'];
  assert.deepEqual(writtenPaths('echo x > AGENTS.md', owned), ['/AGENTS.md']);
  assert.deepEqual(writtenPaths("sed -i 's/a/b/' docs/decisions/0001.md", owned), ['/docs/decisions/']);
  assert.deepEqual(writtenPaths('Set-Content -Path AGENTS.md -Value x', owned), ['/AGENTS.md']);
  assert.deepEqual(writtenPaths('cat AGENTS.md', owned), []);
  assert.deepEqual(writtenPaths('echo x > notes.md', owned), []);
});

test('secret files are spotted in commands', () => {
  const isSecret = (w) => /^\.env$|^\.dev\.vars$/.test(w.split('/').pop());
  assert.ok(mentionsSecretFile('cat .env', isSecret));
  assert.ok(mentionsSecretFile('type config/.dev.vars|more', isSecret));
  assert.ok(!mentionsSecretFile('cat .env.example', isSecret));
});
