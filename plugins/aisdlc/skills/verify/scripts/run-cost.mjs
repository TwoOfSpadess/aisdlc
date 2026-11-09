#!/usr/bin/env node
// Totals the tokens of the latest draft-only test pass (#233).
//   node .claude/skills/test-execution/scripts/run-cost.mjs [path to a run's .jsonl]
// With no path it finds the newest run of this project's "draft-only-test-pass" task.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

function latestRun() {
  const slug = process.cwd().replace(/[:\\/]/g, "-");
  const dir = path.join(homedir(), ".claude", "projects", slug);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".jsonl"))
    .map((f) => path.join(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return files.find((f) => readFileSync(f, "utf8").slice(0, 20000).includes('<scheduled-task name=\\"draft-only-test-pass'));
}

const file = process.argv[2] ?? latestRun();
if (!file) {
  console.error("No draft-only test pass found.");
  process.exit(1);
}

const totals = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
const models = new Set();
for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
  const message = JSON.parse(line).message;
  if (!message?.usage) continue;
  models.add(message.model);
  totals.input += message.usage.input_tokens ?? 0;
  totals.output += message.usage.output_tokens ?? 0;
  totals.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
  totals.cacheRead += message.usage.cache_read_input_tokens ?? 0;
}
console.log(JSON.stringify({ file, models: [...models], ...totals }, null, 2));
