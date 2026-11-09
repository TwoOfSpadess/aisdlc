import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { readConfig } from '../plugins/aisdlc/lib/config.mjs';
import { localChecks } from '../plugins/aisdlc/lib/doctor.mjs';
import { adoptionMode, fill, init, mergeAdditive, sync, upsertBlock } from '../plugins/aisdlc/lib/scaffold.mjs';
import { VERSION } from '../plugins/aisdlc/lib/version.mjs';
import { tempRepo } from './helpers.mjs';

const read = (dir, rel) => readFileSync(path.join(dir, rel), 'utf8');

test('init adopts a greenfield repo: config, vendored runtime, workflows, docs', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  const { mode, results } = init(repo.dir, { github: 'pat-po', name: 'Pat' });
  assert.equal(mode, 'greenfield');
  const cfg = readConfig(repo.dir);
  assert.equal(cfg.project.repo, 'acme/widgets');
  assert.deepEqual(cfg.people['pat-po'].emails, ['pat@example.com'], 'email taken from git');
  assert.ok(Object.values(cfg.stages).every((s) => s.owners[0] === 'pat-po'), 'one person owns every stage to start');
  assert.equal(cfg.solo.allowSelfSignoff, true);
  for (const f of ['.aisdlc/bin/aisdlc.mjs', '.aisdlc/lib/policy.mjs', '.aisdlc/VERSION', '.github/workflows/aisdlc-gates.yml',
    '.github/ISSUE_TEMPLATE/2-story.yml', '.github/pull_request_template.md', 'docs/how-we-work.md', 'docs/decisions/0000-template.md']) {
    assert.ok(existsSync(path.join(repo.dir, f)), `${f} exists`);
  }
  assert.match(read(repo.dir, '.github/workflows/aisdlc-guard.yml'), /branches: \["dev","test","main"\]/);
  assert.match(read(repo.dir, '.github/workflows/aisdlc-gates.yml'), /\$\{\{ github\.token \}\}/, 'GitHub expressions survive templating');
  assert.match(read(repo.dir, 'AGENTS.md'), /aisdlc:rules:begin[\s\S]*Building from the board[\s\S]*aisdlc:rules:end/);
  assert.match(read(repo.dir, 'CLAUDE.md'), /^@AGENTS\.md/);
  assert.match(read(repo.dir, 'CODEOWNERS'), /\/\.aisdlc\/\s+@pat-po/);
  assert.match(read(repo.dir, '.gitignore'), /transcripts\//);
  const settings = JSON.parse(read(repo.dir, '.claude/settings.json'));
  assert.equal(settings.enabledPlugins['aisdlc@aisdlc'], true);
  assert.equal(settings.extraKnownMarketplaces.aisdlc.source.repo, 'TwoOfSpadess/aisdlc');
  assert.ok(results.length > 20);
  assert.ok(localChecks(repo.dir).every((c) => c.ok), JSON.stringify(localChecks(repo.dir).filter((c) => !c.ok)));
});

test('sync is idempotent', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  init(repo.dir, { github: 'pat-po' });
  const again = sync(repo.dir);
  assert.deepEqual(again.filter((r) => !['unchanged', 'kept'].includes(r.action)), []);
});

test('sync into a brownfield repo keeps the team\'s own files and merges settings', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  writeFileSync(path.join(repo.dir, 'AGENTS.md'), '# Ours\n\nOur own notes.\n');
  writeFileSync(path.join(repo.dir, 'CLAUDE.md'), '# Claude notes\n');
  writeFileSync(path.join(repo.dir, 'CODEOWNERS'), '/src/payments/ @acme/payments\n');
  writeFileSync(path.join(repo.dir, '.gitignore'), 'node_modules/\n');
  mkdirSync(path.join(repo.dir, '.claude'));
  writeFileSync(path.join(repo.dir, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Bash(npm test)'] }, model: 'x' }));
  mkdirSync(path.join(repo.dir, '.github'));
  writeFileSync(path.join(repo.dir, '.github/pull_request_template.md'), 'Our template\n');
  for (let i = 0; i < 5; i += 1) writeFileSync(path.join(repo.dir, `f${i}.ts`), 'x');
  repo.git('add', '.');
  repo.git('commit', '-q', '-m', 'existing');
  const { mode } = init(repo.dir, { github: 'pat-po', branches: ['dev', 'main'], stages: ['build', 'review', 'release'] });
  assert.equal(mode, 'brownfield');
  assert.match(read(repo.dir, 'AGENTS.md'), /^# Ours\n\nOur own notes\.\n\n<!-- aisdlc:rules:begin/);
  assert.match(read(repo.dir, 'CLAUDE.md'), /^@AGENTS\.md\n\n# Claude notes/);
  assert.match(read(repo.dir, 'CODEOWNERS'), /^\/src\/payments\/ @acme\/payments\n\n# >>> aisdlc/);
  assert.equal(read(repo.dir, '.github/pull_request_template.md'), 'Our template\n', 'seeded files are never overwritten');
  assert.match(read(repo.dir, '.gitignore'), /^node_modules\/\n\n# aisdlc\ntranscripts\//);
  const settings = JSON.parse(read(repo.dir, '.claude/settings.json'));
  assert.equal(settings.model, 'x');
  assert.ok(settings.permissions.allow.includes('Bash(npm test)') && settings.permissions.allow.includes('Bash(gh pr view *)'));
  const cfg = readConfig(repo.dir);
  assert.equal(cfg.stages.intake.enabled, false);
  assert.equal(cfg.stages.intake.autonomy, 'manual');
  assert.deepEqual(cfg.environments.branches, ['dev', 'main']);
  assert.match(read(repo.dir, 'docs/how-we-work.md'), /manual \(stage not adopted\)/);
  assert.match(read(repo.dir, '.github/workflows/aisdlc-guard.yml'), /\["dev","main"\]/);
});

test('init refuses twice, and without a repo or login', (t) => {
  const repo = tempRepo({ origin: null });
  t.after(repo.cleanup);
  assert.throws(() => init(repo.dir, { github: 'x' }), /Pass --repo/);
  assert.throws(() => init(repo.dir, { repo: 'a/b' }), /Pass --github/);
  init(repo.dir, { github: 'x', repo: 'a/b' });
  assert.throws(() => init(repo.dir, { github: 'x', repo: 'a/b' }), /already exists/);
});

test('doctor finds drift', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  init(repo.dir, { github: 'pat-po' });
  writeFileSync(path.join(repo.dir, 'docs/how-we-work.md'), 'edited by hand');
  writeFileSync(path.join(repo.dir, '.aisdlc/VERSION'), '0.0.1\n');
  const failing = localChecks(repo.dir).filter((c) => !c.ok).map((c) => c.label);
  assert.deepEqual(failing, [`Vendored runtime is ${VERSION}`, 'docs/how-we-work.md matches the config']);
});

test('adoption mode recognizes a live repo by its tags', (t) => {
  const repo = tempRepo();
  t.after(repo.cleanup);
  for (let i = 0; i < 5; i += 1) writeFileSync(path.join(repo.dir, `f${i}`), 'x');
  repo.git('add', '.');
  repo.git('commit', '-q', '-m', 'x');
  repo.git('tag', 'v1');
  assert.equal(adoptionMode(repo.dir), 'live');
});

test('helpers: fill, mergeAdditive, upsertBlock', () => {
  const cfg = { project: { name: 'N', repo: 'o/n' }, environments: { branches: ['a', 'b'] }, framework: { repo: 'f/r', marketplace: 'm', plugin: 'p' } };
  assert.equal(fill('{{project.name}} {{branches.list}} {{unknown}} ${{ github.x }}', cfg), 'N a -> b {{unknown}} ${{ github.x }}');
  assert.deepEqual(mergeAdditive({ a: [1], b: { c: 1 } }, { a: [1, 2], b: { d: 2 }, e: 3 }), { a: [1, 2], b: { c: 1, d: 2 }, e: 3 });
  assert.equal(mergeAdditive('keep', 'other'), 'keep');
  assert.equal(upsertBlock('x <<b>>old<<e>> y', '<<b>>new<<e>>', '<<b>>', '<<e>>'), 'x <<b>>new<<e>> y');
  assert.equal(upsertBlock(null, 'b', 'x', 'y'), null);
});
