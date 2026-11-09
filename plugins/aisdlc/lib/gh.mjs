// A thin wrapper around the GitHub CLI. The runner is injectable so tests can record
// calls and return canned answers without touching GitHub.

import { execFileSync } from 'node:child_process';

export class GhError extends Error {
  constructor(args, stderr, status) {
    super(`gh ${args.join(' ')} failed${status ? ` (exit ${status})` : ''}: ${String(stderr ?? '').trim().slice(0, 400)}`);
    this.args = args;
    this.stderr = String(stderr ?? '');
    this.notFound = /\b404\b|Not Found|Could not resolve/i.test(this.stderr);
    this.forbidden = /\b403\b|\b422\b|Upgrade to GitHub|not available|Forbidden/i.test(this.stderr);
  }
}

export function defaultRunner(args, input) {
  try {
    return execFileSync('gh', args, {
      encoding: 'utf8',
      input,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 120000,
    });
  } catch (err) {
    throw new GhError(args, err.stderr ?? err.message, err.status);
  }
}

export function makeGh(run = defaultRunner) {
  const text = (args, input) => run(args, input);
  const json = (args, input) => {
    const out = run(args, input);
    return out && out.trim() ? JSON.parse(out) : null;
  };
  // REST GET of every page; `gh api --paginate --slurp` returns one array per page.
  const paginate = (endpoint) => json(['api', endpoint, '--paginate', '--slurp']).flat();
  // The query goes in on stdin: batched queries are longer than Windows allows on a command line.
  const graphql = (query, variables = {}) => {
    const res = json(['api', 'graphql', '--input', '-'], JSON.stringify({ query, variables }));
    if (res?.errors) throw new GhError(['api', 'graphql'], JSON.stringify(res.errors));
    return res?.data;
  };
  const tryJson = (args, input) => {
    try {
      return json(args, input);
    } catch (err) {
      if (err instanceof GhError && err.notFound) return null;
      throw err;
    }
  };
  return { run, text, json, tryJson, paginate, graphql };
}
