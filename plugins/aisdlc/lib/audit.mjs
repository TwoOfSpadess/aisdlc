// The detective layer: checks after the fact that each board move was made by someone
// allowed to make it, and that every merge into a stage branch had a real sign-off.
// It runs from the default branch on a schedule, so a pull request can't change it.

import { isBot, personByLogin } from './config.mjs';
import { mayMove, statusOf } from './board.mjs';
import { evaluateSignoff } from './gates.mjs';

// moves: [{ issue, actor, from, to, at }]. `to` is the status name as GitHub reports it.
export function checkMoves(cfg, moves) {
  const delegatedMoves = cfg.standingApprovals.some((a) => a.may.includes('move-card'));
  return moves.flatMap((m) => {
    const status = statusOf(m.to);
    if (!status) return [];
    if (isBot(cfg, m.actor)) {
      if (!status.gate && delegatedMoves) return [];
      return [{ ...m, why: status.gate ? `${status.name} is a human gate; a bot moved it` : 'a bot moved a card without a standing approval for move-card' }];
    }
    const person = personByLogin(cfg, m.actor);
    if (person && mayMove(cfg, person.id, status.key)) return [];
    return [{ ...m, why: person ? `${person.name} doesn't own moves to ${status.name}` : `@${m.actor} isn't in .aisdlc/config.json` }];
  });
}

// merged: [{ number, base, head, author, headSha, draft:false, reviews, comments }]
export function checkMerges(cfg, merged) {
  return merged.flatMap((pr) => {
    const result = evaluateSignoff({ cfg, pr, reviews: pr.reviews, comments: pr.comments });
    return result.state === 'success' ? [] : [{ pr: pr.number, base: pr.base, why: `merged without a valid sign-off: ${result.description}` }];
  });
}

export function renderFindings({ moves, merges, since }) {
  const lines = [`aisdlc audit since ${since}.`, ''];
  if (moves.length) {
    lines.push('### Board moves by someone who doesn\'t own them', '');
    for (const m of moves) lines.push(`- #${m.issue}: @${m.actor} moved ${m.from ?? '?'} -> ${m.to} on ${m.at.slice(0, 10)}: ${m.why}`);
    lines.push('');
  }
  if (merges.length) {
    lines.push('### Merges without a valid sign-off', '');
    for (const m of merges) lines.push(`- PR #${m.pr} into ${m.base}: ${m.why}`);
    lines.push('');
  }
  lines.push('Each finding needs its owner\'s attention: confirm it was deliberate in a comment here, or put it right. The governance owners close this Issue.');
  return lines.join('\n');
}
