import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { VERSION } from '../plugins/aisdlc/lib/version.mjs';

const json = (rel) => JSON.parse(readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8'));

test('every version string matches lib/version.mjs', () => {
  assert.equal(json('package.json').version, VERSION);
  assert.equal(json('plugins/aisdlc/.claude-plugin/plugin.json').version, VERSION);
  assert.equal(json('.claude-plugin/marketplace.json').plugins[0].version, VERSION);
  assert.match(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), new RegExp(`## ${VERSION.replace(/\./g, '\\.')}`));
});

test('the marketplace and plugin names agree', () => {
  assert.equal(json('.claude-plugin/marketplace.json').plugins[0].name, json('plugins/aisdlc/.claude-plugin/plugin.json').name);
});
