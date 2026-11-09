---
name: status
description: Show where every item on an aisdlc board stands and who holds its next move, or just what is waiting on the current person. Use for "what's waiting on me", "board status", "what's blocked", "who has the next move", or at the start of a working session.
---

# Board status

1. Run `node .aisdlc/bin/aisdlc.mjs status` (add `--mine` when they asked about themselves).
2. Present it right to left (closest to Done first), as the standup walks the board.
3. Call out:
   - items waiting at a human gate (Ready for Dev, Ready for Prod, Done) and whose gate it is;
   - items whose assignee isn't the person who holds the next move (the board is wrong:
     offer to fix the assignee, after approval);
   - items in Changes Requested, and anything that hasn't moved in a week.
4. Offer the next step for the person's own items, naming the skill that does it.
