// Names what a shell command would do to GitHub, git or the files in the repo, so the
// policy can decide on it. A text match: it stops ordinary commands and the common ways
// of wrapping them, not a determined attempt. GitHub's checks are the binding layer.

const MAX_DEPTH = 3;

// Splits on ; & && || | and newlines, outside quotes. A "&" that belongs to a redirect
// (2>&1, &>) is not a separator.
export function segments(command) {
  const out = [];
  let cur = '';
  let quote = null;
  const s = String(command ?? '');
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) {
      cur += c;
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      cur += c;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === '&&' || two === '||') {
      out.push(cur);
      cur = '';
      i += 1;
    } else if (c === ';' || c === '|' || c === '\n' || (c === '&' && s[i - 1] !== '>' && s[i + 1] !== '>')) {
      out.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

// Shell-like words: quotes removed, quoted spaces kept.
export function words(segment) {
  const out = [];
  const re = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(segment))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

const positional = (args) => args.filter((a) => !a.startsWith('-'));
const flagValue = (args, ...names) => {
  for (let i = 0; i < args.length; i += 1) {
    for (const n of names) {
      if (args[i] === n) return args[i + 1] ?? '';
      if (args[i].startsWith(`${n}=`)) return args[i].slice(n.length + 1);
    }
  }
  return null;
};
const prNumber = (ref) => {
  const m = String(ref ?? '').match(/^#?(\d+)$/) ?? String(ref ?? '').match(/\/pull\/(\d+)/);
  return m ? Number(m[1]) : null;
};
const toolName = (w) => w.replace(/^&\s*/, '').replace(/\.exe$/i, '').split(/[\\/]/).pop().toLowerCase();

export function classify(command, depth = 0) {
  const text = String(command ?? '');
  const nested = depth < MAX_DEPTH ? substitutions(text).flatMap((inner) => classify(inner, depth + 1)) : [];
  return [...segments(text).flatMap((seg) => classifySegment(seg, depth)), ...nested];
}

// Command substitutions: $( ... ) and backticks run their contents.
function substitutions(text) {
  const found = [];
  for (const m of text.matchAll(/\$\(([^()]*)\)/g)) found.push(m[1]);
  for (const m of text.matchAll(/`([^`]+)`/g)) found.push(m[1]);
  return found;
}

const WRAPPERS = new Set(['sh', 'bash', 'zsh', 'dash', 'pwsh', 'powershell', 'cmd', 'eval', 'invoke-expression', 'iex', 'xargs', 'env', 'sudo', 'time', 'nohup', 'exec']);
const HTTP_TOOLS = new Set(['curl', 'wget', 'invoke-restmethod', 'invoke-webrequest', 'irm', 'iwr']);

function classifySegment(segment, depth) {
  // The discovery skill's creator makes Issues and board moves through its own gh calls.
  if (/create-stories\.mjs/.test(segment) && /--apply\b/.test(segment)) {
    return [{ kind: 'issue-create' }, { kind: 'board-move', status: 'backlog' }];
  }
  const aisdlc = segment.match(/aisdlc(?:\.mjs)?["']?\s+board\s+move\s+#?(\d+)\s+["']?([\w -]+?)["']?\s*$/i);
  if (aisdlc) return [{ kind: 'board-move', issue: Number(aisdlc[1]), status: aisdlc[2].trim() }];
  const w = words(segment);
  const names = w.map(toolName);
  const actions = [];
  // A command handed to another shell or runner: classify what it runs.
  if (depth < MAX_DEPTH && names.some((n) => WRAPPERS.has(n))) {
    const encoded = flagValue(w, '-EncodedCommand', '-enc', '-e', '-ec');
    if (encoded && /^[A-Za-z0-9+/=]{8,}$/.test(encoded)) actions.push(...classify(Buffer.from(encoded, 'base64').toString('utf16le'), depth + 1));
    for (const arg of w.slice(1).filter((a) => /\s/.test(a))) actions.push(...classify(arg, depth + 1));
  }
  if (names.some((n) => HTTP_TOOLS.has(n)) && /api\.github\.com|\/graphql\b/i.test(segment)) {
    actions.push({ kind: 'http-github', what: 'a direct call to the GitHub API' });
  }
  const at = names.findIndex((n) => n === 'gh' || n === 'git');
  if (at !== -1) actions.push(...(names[at] === 'gh' ? classifyGh(w.slice(at + 1)) : classifyGit(w.slice(at + 1))));
  // A "/signoff <sha>" comment is a sign-off: the same human gate as approving.
  if (/\/signoff\b/i.test(segment) && actions.some((a) => COMMENT_KINDS.has(a.kind))) {
    actions.push({ kind: 'pr-approve', pr: null, via: 'a /signoff comment' });
  }
  return actions;
}

const COMMENT_KINDS = new Set(['comment', 'api-write', 'gh-write']);
// A comment's body file, so the hook can look inside it for "/signoff".
const commentAction = (args) => {
  const bodyFile = flagValue(args, '--body-file', '-F');
  return bodyFile ? { kind: 'comment', bodyFile } : { kind: 'comment' };
};

const READ_ONLY_GH = new Set(['search', 'browse', 'status', 'auth', 'help', 'version', 'completion', 'cache', 'attestation']);

function classifyGh([group, verb, ...args]) {
  const all = [verb, ...args].filter((x) => x !== undefined);
  switch (group) {
    case 'pr': return classifyGhPr(verb, args);
    case 'issue': return classifyGhIssue(verb, args);
    case 'project': {
      if (['list', 'view', 'item-list', 'field-list'].includes(verb)) return [];
      if (verb === 'item-edit') {
        const optionId = flagValue(args, '--single-select-option-id');
        return [optionId ? { kind: 'board-move', optionId } : { kind: 'board-write' }];
      }
      return [{ kind: 'board-write' }];
    }
    case 'release':
      return ['create', 'edit', 'delete', 'upload'].includes(verb) ? [{ kind: 'release-create' }] : [];
    case 'label':
      return ['create', 'edit', 'delete', 'clone'].includes(verb) ? [{ kind: 'admin', what: `gh label ${verb}` }] : [];
    case 'repo':
      return ['create', 'edit', 'delete', 'rename', 'archive', 'fork', 'sync'].includes(verb) ? [{ kind: 'admin', what: `gh repo ${verb}` }] : [];
    case 'secret':
    case 'variable':
      return ['set', 'delete'].includes(verb) ? [{ kind: 'admin', what: `gh ${group} ${verb}` }] : [];
    case 'workflow':
      return ['run', 'enable', 'disable'].includes(verb) ? [{ kind: 'admin', what: `gh workflow ${verb}` }] : [];
    case 'run':
      return ['rerun', 'cancel', 'delete'].includes(verb) ? [{ kind: 'admin', what: `gh run ${verb}` }] : [];
    case 'api': return classifyGhApi(all);
    case undefined: return [];
    default:
      // gist, alias, extension, codespace and the rest: a write until shown otherwise.
      return READ_ONLY_GH.has(group) || ['list', 'view'].includes(verb) ? [] : [{ kind: 'gh-write', what: `gh ${group} ${verb ?? ''}`.trim() }];
  }
}

function classifyGhPr(verb, args) {
  switch (verb) {
    case 'merge': return [{ kind: 'pr-merge', pr: prNumber(positional(args)[0]) }];
    case 'review':
      if (args.some((a) => a === '--approve' || a === '-a')) return [{ kind: 'pr-approve', pr: prNumber(positional(args)[0]) }];
      if (args.some((a) => a === '--comment' || a === '-c')) return [commentAction(args)];
      return [{ kind: 'gh-write', what: 'gh pr review' }];
    case 'create': return [{ kind: 'pr-create' }];
    case 'comment': return [commentAction(args)];
    case 'edit': case 'ready': case 'close': case 'reopen': case 'lock': case 'unlock': case 'update-branch':
      return [{ kind: 'gh-write', what: `gh pr ${verb}` }];
    default: return [];
  }
}

function classifyGhIssue(verb, args = []) {
  switch (verb) {
    case 'close': return [{ kind: 'issue-close' }];
    case 'delete': case 'transfer': return [{ kind: 'issue-delete' }];
    case 'reopen': return [{ kind: 'issue-reopen' }];
    case 'create': return [{ kind: 'issue-create' }];
    case 'edit': return [{ kind: 'issue-edit' }];
    case 'comment': return [commentAction(args)];
    case 'lock': case 'unlock': case 'pin': case 'unpin': case 'develop':
      return [{ kind: 'gh-write', what: `gh issue ${verb}` }];
    default: return [];
  }
}

// gh api flags that take a value, so their value is not mistaken for the endpoint.
const API_VALUE_FLAGS = new Set(['-X', '--method', '-f', '-F', '--field', '--raw-field', '--input', '-H', '--header',
  '-q', '--jq', '-t', '--template', '--hostname', '--cache', '-p', '--preview']);

function apiEndpoint(args) {
  for (let i = 0; i < args.length; i += 1) {
    if (API_VALUE_FLAGS.has(args[i])) i += 1;
    else if (!args[i].startsWith('-')) return args[i];
  }
  return '';
}

function apiMethod(args) {
  const attached = args.find((a) => /^-X[A-Za-z]+$/.test(a));
  return (flagValue(args, '-X', '--method') ?? attached?.slice(2) ?? '').toUpperCase();
}

const fieldValue = (args, name) => {
  for (let i = 0; i < args.length - 1; i += 1) {
    if (/^(-f|-F|--field|--raw-field)$/.test(args[i]) && args[i + 1].startsWith(`${name}=`)) return args[i + 1].slice(name.length + 1);
  }
  return null;
};

function classifyGhGraphql(args, text) {
  if (/updateProjectV2ItemFieldValue|clearProjectV2ItemFieldValue/.test(text)) return [{ kind: 'board-move', optionId: null }];
  if (/mergePullRequest|enablePullRequestAutoMerge|mergeBranch/.test(text)) return [{ kind: 'pr-merge', pr: null }];
  if (/closeIssue/.test(text)) return [{ kind: 'issue-close' }];
  if (/addPullRequestReview|submitPullRequestReview/.test(text) && /APPROVE/.test(text)) return [{ kind: 'pr-approve', pr: null }];
  if (/updateRef|createRef|deleteRef|createCommitOnBranch/.test(text)) return [{ kind: 'push', branch: null, api: true }];
  // A query read from a file or stdin can hide a mutation.
  if (/\bmutation\b/.test(text) || args.includes('--input') || /=@/.test(text)) return [{ kind: 'api-write', what: 'gh api graphql' }];
  return [];
}

function classifyGhApi(args) {
  const endpoint = apiEndpoint(args).replace(/^\/+/, '');
  const text = args.join(' ');
  if (endpoint === 'graphql') return classifyGhGraphql(args, text);
  const method = apiMethod(args);
  const hasFields = args.some((a) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(a));
  const writes = (method && method !== 'GET') || (!method && hasFields);
  if (!writes) return [];
  const merge = endpoint.match(/pulls\/(\d+)\/merge$/);
  if (merge) return [{ kind: 'pr-merge', pr: Number(merge[1]) }];
  if (/pulls\/\d+\/reviews/.test(endpoint) && /event=APPROVE/.test(text)) return [{ kind: 'pr-approve', pr: null }];
  if (/issues\/\d+$/.test(endpoint) && /state=closed/.test(text)) return [{ kind: 'issue-close' }];
  if (/\/releases(\/|$)/.test(endpoint)) return [{ kind: 'release-create' }];
  const ref = endpoint.match(/\/git\/refs(?:\/heads\/(.+))?$/);
  if (ref) return [{ kind: 'push', branch: ref[1] ?? (fieldValue(args, 'ref')?.replace(/^refs\/heads\//, '') || null), api: true, delete: method === 'DELETE' }];
  if (/\/merges$/.test(endpoint)) return [{ kind: 'push', branch: fieldValue(args, 'base') || null, api: true }];
  if (/\/contents\//.test(endpoint)) return [{ kind: 'push', branch: fieldValue(args, 'branch') || null, api: true }];
  return [{ kind: 'api-write', what: `gh api ${method || 'POST'} ${endpoint}` }];
}

// git's own options that come before the verb: -C <dir>, -c <key=value>, --git-dir=...
const GIT_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path']);

function classifyGit(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) i += GIT_VALUE_OPTS.has(args[i]) ? 2 : 1;
  const [verb, ...rest] = args.slice(i);
  if (verb === 'commit') return [{ kind: 'commit' }];
  if (verb !== 'push') return [];
  const force = rest.some((a) => /^(-f|--force|--force-with-lease|--force-if-includes)(=.*)?$/.test(a) || /^\+/.test(a));
  const del = rest.some((a) => a === '-d' || a === '--delete');
  const broad = rest.some((a) => a === '--all' || a === '--mirror');
  const refs = positional(rest).slice(1);
  if (broad) return [{ kind: 'push', branch: '*', force, delete: del }];
  if (refs.length === 0) return [{ kind: 'push', branch: null, force, delete: del }];
  return refs.map((ref) => {
    const dst = ref.replace(/^\+/, '').split(':').pop().replace(/^refs\/heads\//, '');
    // HEAD and @ mean the current branch; the policy resolves null to it.
    return { kind: 'push', branch: dst && dst !== 'HEAD' && dst !== '@' ? dst : null, force, delete: del || ref.startsWith(':') };
  });
}

const WRITE_VERBS = /(\bsed\s+-i|\btee\b|\bmv\b|\bcp\b|\brm\b|\btouch\b|\btruncate\b|\bdd\s+of=|\bperl\s+-\w*i|\bnode\s+-e\b|\bpython3?\s+-c\b|\bgit\s+(mv|rm|checkout|restore|apply)\b|Set-Content|Add-Content|Out-File|Remove-Item|Move-Item|Copy-Item|Rename-Item|New-Item|Clear-Content|WriteAll)/i;

// Repo paths the command appears to write, from a list of candidate patterns. A
// redirect may name the file by any path that ends in it (absolute or relative).
export function writtenPaths(command, patterns) {
  const cmd = String(command ?? '').replace(/\\/g, '/').toLowerCase();
  return patterns.filter((pat) => {
    const q = pat.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
    if (!q || !cmd.includes(q)) return false;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`>{1,2}\\s*["']?(?:[^\\s"']*/)?${escaped}`).test(cmd) || WRITE_VERBS.test(command);
  });
}

// Words in the command that name a local secret file.
export function mentionsSecretFile(command, isSecret) {
  return words(String(command ?? '').replace(/[<>|;&]/g, ' ')).some((x) => isSecret(x));
}
