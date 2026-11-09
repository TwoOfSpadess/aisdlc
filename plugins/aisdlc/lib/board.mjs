// The board's fixed vocabulary: statuses, who may move a card into each, labels and
// fields. Names are what people see; keys are what config and commands use.

import { ownersOf } from './config.mjs';

// `movers` names the stages whose owners make the move. 'anyone' means any person in
// config (whoever builds an item moves it to In Dev). `gate` marks a human gate:
// never delegated to an unattended run, and confirmed by the owner in person.
export const STATUSES = Object.freeze([
  { key: 'backlog', name: 'Backlog', movers: 'anyone', color: 'GRAY', description: 'Captured, not yet refined' },
  { key: 'refining', name: 'Refining', movers: ['specify', 'design', 'build'], color: 'PURPLE', description: 'Being refined, or flagged back by a builder' },
  { key: 'ready-for-dev', name: 'Ready for Dev', movers: ['specify'], gate: true, color: 'BLUE', description: 'Acceptance criteria settled: the green light to build' },
  { key: 'in-dev', name: 'In Dev', movers: 'anyone', color: 'YELLOW', description: 'Being built' },
  { key: 'ready-for-test', name: 'Ready for Test', movers: ['build', 'release'], color: 'ORANGE', description: 'Live on the test stage, waiting for testing' },
  { key: 'in-test', name: 'In Test', movers: ['verify'], color: 'ORANGE', description: 'Being tested' },
  { key: 'changes-requested', name: 'Changes Requested', movers: ['verify'], color: 'RED', description: 'Failed testing' },
  { key: 'ready-for-prod', name: 'Ready for Prod', movers: ['verify'], gate: true, color: 'GREEN', description: 'Passed testing, waiting for release' },
  { key: 'in-prod', name: 'In Prod', movers: ['release'], color: 'GREEN', description: 'Live in production, waiting for the check there' },
  { key: 'done', name: 'Done', movers: ['operate'], gate: true, color: 'GREEN', description: 'Checked in production' },
]);

export const LABELS = Object.freeze([
  { name: 'epic', color: '3E4B9E', description: 'A body of work; stories are its sub-issues' },
  { name: 'story', color: '0E8A16', description: 'A user-facing increment with acceptance criteria' },
  { name: 'spike', color: 'C5DEF5', description: 'Research whose output is findings' },
  { name: 'bug', color: 'D73A4A', description: 'Something does not work as specified' },
  { name: 'risk', color: 'FBCA04', description: 'RAID: something that might happen' },
  { name: 'assumption', color: 'FEF2C0', description: 'RAID: something we believe but have not checked' },
  { name: 'problem', color: 'B60205', description: 'RAID: a risk that happened, or an issue now' },
  { name: 'decision', color: '5319E7', description: 'RAID: a question that needs a lasting answer' },
  { name: 'action-item', color: 'BFDADC', description: 'An owned action with a due date' },
  { name: 'ai-assisted', color: 'EDEDED', description: 'AI wrote or changed part of this' },
]);

export const FIELDS = Object.freeze([
  { name: 'Priority', options: ['High', 'Medium', 'Low'] },
  { name: 'Size', options: ['S', 'M', 'L', 'XL'] },
]);

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');

export function statusOf(keyOrName) {
  const n = norm(keyOrName);
  return STATUSES.find((s) => s.key === n || norm(s.name) === n) ?? null;
}

export function statusByOptionId(cfg, optionId) {
  const entry = Object.entries(cfg.board?.statusOptions ?? {}).find(([, id]) => id === optionId);
  return entry ? statusOf(entry[0]) : null;
}

// Person ids allowed to move a card into this status, or 'anyone'.
export function moversFor(cfg, statusKey) {
  const status = statusOf(statusKey);
  if (!status) return new Set();
  if (status.movers === 'anyone') return 'anyone';
  return new Set(status.movers.flatMap((stage) => ownersOf(cfg, stage)));
}

export function mayMove(cfg, personId, statusKey) {
  const movers = moversFor(cfg, statusKey);
  if (movers === 'anyone') return Boolean(personId && cfg.people[personId]);
  return movers.has(personId);
}
