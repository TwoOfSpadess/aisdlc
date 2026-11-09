import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigError, isBot, normalize, personByEmail, personByLogin, stagesOwnedBy, validate } from '../plugins/aisdlc/lib/config.mjs';
import { config, rawConfig } from './helpers.mjs';

test('a complete config is valid and normalizes every stage', () => {
  const cfg = config();
  assert.equal(cfg.stages.build.autonomy, 'delegate');
  assert.equal(cfg.stages.review.autonomy, 'assist', 'autonomy defaults to assist');
  assert.ok(cfg.governance.paths.includes('/.aisdlc/'), 'framework files are always governance-owned');
  assert.ok(Object.isFrozen(cfg.stages.build), 'config is immutable');
});

test('a stage the repo has not adopted is owned by governance and runs manual', () => {
  const raw = rawConfig();
  raw.stages.design = { enabled: false };
  const cfg = normalize(raw);
  assert.deepEqual(cfg.stages.design.owners, ['pat']);
  assert.equal(cfg.stages.design.autonomy, 'manual');
  assert.equal(cfg.stages.design.enabled, false);
});

test('every adopted stage must have a human owner', () => {
  const raw = rawConfig();
  raw.stages.review = { owners: [] };
  assert.match(validate(raw).join('\n'), /stages\.review\.owners must list at least one person/);
});

test('owners must be people in the config', () => {
  const raw = rawConfig();
  raw.stages.review = { owners: ['ghost'] };
  assert.match(validate(raw).join('\n'), /"ghost", who is not in "people"/);
});

test('bad autonomy, branches, repo and stage names are reported together', () => {
  const raw = rawConfig({ environments: { branches: ['main'] }, project: { repo: 'nope' } });
  raw.stages.build.autonomy = 'yolo';
  raw.stages.deploy = { owners: ['pat'] };
  const errors = validate(raw).join('\n');
  assert.match(errors, /autonomy must be one of/);
  assert.match(errors, /2 or 3 distinct branch names/);
  assert.match(errors, /owner\/name/);
  assert.match(errors, /stages\.deploy is not a stage/);
});

test('a standing approval needs a delegate stage and delegable actions only', () => {
  const raw = rawConfig({ standingApprovals: [{ task: 't', stage: 'review', may: ['pr-approve'] }] });
  const errors = validate(raw).join('\n');
  assert.match(errors, /must have autonomy "delegate"/);
  assert.match(errors, /may only list/);
});

test('normalize throws a ConfigError listing every problem', () => {
  assert.throws(() => normalize({ version: 2 }), (err) => err instanceof ConfigError && err.errors.length >= 3);
  assert.deepEqual(validate(null), ['the file must hold a JSON object']);
});

test('people are found by email and login, case-insensitively', () => {
  const cfg = config();
  assert.equal(personByEmail(cfg, 'PAT@example.com').id, 'pat');
  assert.equal(personByLogin(cfg, '@Devi-Dev').id, 'devi');
  assert.equal(personByEmail(cfg, ''), null);
  assert.equal(personByLogin(cfg, 'stranger'), null);
});

test('stagesOwnedBy and bots', () => {
  const cfg = config();
  assert.deepEqual(stagesOwnedBy(cfg, 'devi'), ['design', 'build', 'review', 'release']);
  assert.ok(isBot(cfg, 'acme-agent[bot]'));
  assert.ok(isBot(cfg, 'dependabot[bot]'));
  assert.ok(!isBot(cfg, 'pat-po'));
});

test('self sign-off defaults on for one person and off for a team', () => {
  assert.equal(config().solo.allowSelfSignoff, false);
  const solo = rawConfig({ people: { pat: { github: 'pat-po' } }, governance: { owners: ['pat'] }, standingApprovals: [] });
  solo.stages = { build: { owners: ['pat'] } };
  assert.equal(normalize(solo).solo.allowSelfSignoff, true);
});
