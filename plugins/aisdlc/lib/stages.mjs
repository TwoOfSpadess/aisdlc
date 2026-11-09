// What each stage is for, what the AI may do there, and the gate a human signs.
// Used to generate docs/how-we-work.md and the status view.

export const STAGE_INFO = Object.freeze({
  intake: {
    title: 'Intake',
    purpose: 'Turn requests, meetings and documents into Issues on the backlog.',
    ai: 'Reads a source once and proposes new Issues and updates; turns a discovery call into epics and user stories with evidence.',
    gate: 'Approves the proposal before anything is written.',
    skill: 'intake, discovery',
  },
  specify: {
    title: 'Specify',
    purpose: 'Refine a story until its acceptance criteria are settled.',
    ai: 'Finds gaps and conflicts, drafts criteria, asks one question at a time.',
    gate: 'Moves the story to Ready for Dev (definition of ready).',
    skill: 'specify',
  },
  design: {
    title: 'Design',
    purpose: 'Agree how a large or risky story will be built before code is written.',
    ai: 'Drafts a plan or a decision record with options and trade-offs.',
    gate: 'Approves the plan; owns decision records.',
    skill: 'plan',
  },
  build: {
    title: 'Build',
    purpose: 'Turn a Ready for Dev story into a tested pull request.',
    ai: 'Writes tests first, then code, and opens one pull request per story with evidence.',
    gate: 'Is accountable for the code the AI wrote.',
    skill: 'build',
  },
  review: {
    title: 'Review',
    purpose: 'Decide whether a pull request may enter the first stage branch.',
    ai: 'Prepares a review packet: checks, criteria-to-test map, risks. Never approves.',
    gate: 'Signs off on the exact commit (approval, or /signoff when working solo).',
    skill: 'review-prep',
  },
  verify: {
    title: 'Verify',
    purpose: 'Test the story on the test stage against its acceptance criteria.',
    ai: 'Runs the test pass in a browser, keeps screenshots, drafts pass or fail.',
    gate: 'Records the result: Ready for Prod or Changes Requested.',
    skill: 'verify',
  },
  release: {
    title: 'Release',
    purpose: 'Promote tested work to production, and be able to roll it back.',
    ai: 'Drafts promotion pull requests, release notes and the rollback plan.',
    gate: 'Signs off on and merges every promotion.',
    skill: 'release',
  },
  operate: {
    title: 'Operate',
    purpose: 'Confirm it works in production, report, and learn.',
    ai: 'Drafts the weekly report, retrospective notes and delivery metrics.',
    gate: 'Closes the Issue (Done) after checking it in production.',
    skill: 'report',
  },
});

export const AUTONOMY_INFO = Object.freeze({
  manual: 'No AI in this stage.',
  assist: 'AI drafts in the owner\'s session; the owner applies each change.',
  propose: 'AI may act unattended, but only leaves drafts and proposals for the owner to approve.',
  delegate: 'AI applies the writes a standing approval lists; the owner audits afterwards.',
});
