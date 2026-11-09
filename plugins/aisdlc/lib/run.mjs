// Works out whether a session is attended (a person is watching and can confirm) or
// unattended (a scheduled task or a CI job), and which task and stage it runs for.
//
// Unattended runs are recognized by:
//   - AISDLC_UNATTENDED=1, or GITHUB_ACTIONS=true (CI), with AISDLC_TASK / AISDLC_STAGE;
//   - a scheduled task, whose first message opens <scheduled-task name="...">. A task
//     named "aisdlc-<stage>-..." runs for that stage; "draft-only-..." leaves drafts only.

import { closeSync, openSync, readSync } from 'node:fs';
import { STAGES } from './config.mjs';

const HEAD_BYTES = 256 * 1024;

export function readHead(file) {
  if (!file) return '';
  let fd;
  try {
    fd = openSync(file, 'r');
    const buffer = Buffer.alloc(HEAD_BYTES);
    const bytes = readSync(fd, buffer, 0, HEAD_BYTES, 0);
    return buffer.toString('utf8', 0, bytes);
  } catch {
    return '';
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// The name of the scheduled task this transcript belongs to, or null.
export function scheduledTaskName(transcriptHead) {
  for (const line of String(transcriptHead).split('\n')) {
    if (!line.includes('"type":"user"')) continue;
    let content;
    try {
      content = JSON.parse(line).message?.content;
    } catch {
      return null;
    }
    const text = typeof content === 'string' ? content : (content?.[0]?.text ?? '');
    return text.match(/^\s*<scheduled-task name="([^"]+)"/)?.[1] ?? null;
  }
  return null;
}

export function stageFromTask(task) {
  const m = String(task ?? '').match(/^aisdlc-([a-z]+)\b/);
  return m && STAGES.includes(m[1]) ? m[1] : null;
}

export function detectRun({ env = process.env, transcriptHead = '' } = {}) {
  const task = scheduledTaskName(transcriptHead);
  if (task) {
    return {
      unattended: true,
      task,
      stage: stageFromTask(task),
      draftOnly: task.startsWith('draft-only-'),
    };
  }
  if (env.AISDLC_UNATTENDED === '1' || env.GITHUB_ACTIONS === 'true') {
    const t = env.AISDLC_TASK || null;
    return {
      unattended: true,
      task: t,
      stage: STAGES.includes(env.AISDLC_STAGE) ? env.AISDLC_STAGE : stageFromTask(t),
      draftOnly: !t || t.startsWith('draft-only-'),
    };
  }
  return { unattended: false, task: null, stage: null, draftOnly: false };
}
