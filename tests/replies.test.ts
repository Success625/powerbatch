import test from 'node:test';
import assert from 'node:assert/strict';
import { assessOrder, optimize, summarizePlan } from '../lib/planner';
import { customerReplies } from '../lib/replies';
import type {
  AcceptanceAssessment,
  AlternativeDeadlinePlan,
  Job,
  OrderNegotiation,
  PlanMetrics,
  PlannerState,
} from '../lib/types';

function noWindowState(jobs: Job[] = []): PlannerState {
  return {
    jobs,
    completed: [],
    energy: {
      now: 540,
      workStart: 540,
      workEnd: 1020,
      generator: true,
      generatorRate: 180_000,
      gridRate: 30_000,
      windows: [],
    },
  };
}

function planWithDeadlines(
  state: PlannerState,
  proposed: Job[],
  deadlines: Record<string, number>,
  scenario: 'confirmed' | 'conditional',
): { alternative: AlternativeDeadlinePlan; candidate: PlannerState; plan: PlanMetrics } {
  const allowAssumed = scenario === 'conditional';
  const existingPlan = optimize(state, { allowAssumed });
  const candidate: PlannerState = {
    ...state,
    jobs: [
      ...state.jobs,
      ...proposed.map((job) => ({ ...job, due: deadlines[job.id] ?? job.due })),
    ],
  };
  const preserveOnTime = existingPlan.blocks.filter((block) => block.onTime).map((block) => block.id);
  const plan = optimize(candidate, { allowAssumed, preserveOnTime });
  const existingById = new Map(existingPlan.blocks.map((block) => [block.id, block]));
  const items = proposed.map((job) => {
    const block = plan.blocks.find((item) => item.id === job.id)!;
    const due = deadlines[job.id] ?? job.due;
    return {
      jobId: job.id,
      name: job.name,
      requestedDue: job.due,
      alternativeDue: due,
      moved: due > job.due,
      completion: block.end,
      block,
    };
  });
  const alternative: AlternativeDeadlinePlan = {
    scenario,
    conditional: scenario === 'conditional',
    items,
    deadlines,
    existing: summarizePlan(existingPlan),
    withAlternative: summarizePlan(plan),
    additionalCost: plan.cost - existingPlan.cost,
    additionalGeneratorMinutes: plan.gen - existingPlan.gen,
    delayedExisting: state.jobs
      .map((job) => {
        const before = existingById.get(job.id);
        const after = plan.blocks.find((block) => block.id === job.id);
        if (!before || !after || after.end <= before.end) return null;
        return {
          id: job.id,
          name: job.name,
          before: before.onTime ? ('on_time' as const) : ('late' as const),
          after: after.onTime ? ('on_time' as const) : ('late' as const),
          beforeEnd: before.end,
          afterEnd: after.end,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null),
    assumedJobNames: plan.blocks.filter((block) => block.status === 'assumed').map((block) => block.name),
    reasons: [],
  };
  return { alternative, candidate, plan };
}

test('accept reply promises only the validated requested time', () => {
  const state = noWindowState([
    { id: 'a', name: 'Urgent documents', minutes: 30, ready: 540, due: 600 },
  ]);
  const proposed: Job = {
    id: 'flyers',
    name: 'Flyers',
    minutes: 15,
    ready: 540,
    due: 630,
  };
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'accept');
  const replies = customerReplies(assessment, null);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].id, 'accept');
  assert.equal(replies[0].text, 'Yes, I can have your flyers ready by 10:30 am.');
});

test('action-style order names fall back to natural "your order" wording', () => {
  const state = noWindowState();
  const proposed: Job = {
    id: 'p',
    name: 'Print 200 handouts',
    minutes: 20,
    ready: 540,
    due: 600,
  };
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'accept');
  assert.equal(
    customerReplies(assessment, null)[0].text,
    'Yes, I can have your order ready by 10:00 am.',
  );
});

test('conditional reply never promises a time as certain', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing batch', minutes: 20, ready: 540, due: 720 }],
    completed: [],
    energy: {
      now: 540,
      workStart: 540,
      workEnd: 1020,
      generator: false,
      generatorRate: 180_000,
      gridRate: 30_000,
      windows: [{ start: 660, end: 720, status: 'assumed' }],
    },
  };
  const proposed: Job = { id: 'p1', name: 'New flyers', minutes: 20, ready: 540, due: 740 };
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'accept_conditional');
  const replies = customerReplies(assessment, null);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].id, 'conditional');
  assert.match(replies[0].text, /may be able/i);
  assert.match(replies[0].text, /12:20 pm/);
  assert.match(replies[0].text, /depends on power availability/i);
  assert.doesNotMatch(replies[0].text, /guarantee/i);
});

test('confirmed alternative reply protects existing work and adopts the computed later time', () => {
  const existing: Job = { id: 'e1', name: 'Existing urgent', minutes: 30, ready: 540, due: 600 };
  const state = noWindowState([existing]);
  const proposed: Job = { id: 'p', name: 'Rush job', minutes: 45, ready: 540, due: 585 };
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'review');

  const { alternative, candidate } = planWithDeadlines(state, [proposed], { p: 615 }, 'confirmed');
  assert.ok(alternative.items[0].moved);
  assert.equal(alternative.items[0].completion, 615);
  assert.equal(candidate.jobs.find((job) => job.id === 'e1')?.due, 600, 'existing deadline is untouched');

  const negotiation: OrderNegotiation = {
    confirmed: alternative,
    conditional: null,
    recommended: alternative,
    needed: true,
    noAlternativeReason: null,
  };
  const replies = customerReplies(assessment, negotiation);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].id, 'alternative');
  assert.match(replies[0].text, /can’t finish your rush job by 9:45 am without delaying another customer’s order/i);
  assert.match(replies[0].text, /ready by 10:15 am/);
  assert.match(replies[0].text, /Would that work for you\?/);
  assert.doesNotMatch(replies[0].text, /9:45 am\?/);
});

test('conditional alternative is labelled conditional and offers a confirmed fallback reply when available', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing batch', minutes: 20, ready: 540, due: 960 }],
    completed: [],
    energy: {
      now: 540,
      workStart: 540,
      workEnd: 1020,
      generator: false,
      generatorRate: 180_000,
      gridRate: 30_000,
      windows: [
        { start: 600, end: 620, status: 'assumed' },
        { start: 900, end: 1020, status: 'confirmed' },
      ],
    },
  };
  const proposed: Job = { id: 'p', name: 'Display banner', minutes: 20, ready: 540, due: 590 };
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'cannot_meet');
  const conditional = planWithDeadlines(state, [proposed], { p: 620 }, 'conditional');
  const confirmed = planWithDeadlines(state, [proposed], { p: 920 }, 'confirmed');
  assert.equal(conditional.alternative.items[0].block.status, 'assumed');
  assert.equal(conditional.alternative.items[0].completion, 620);
  assert.equal(confirmed.alternative.items[0].completion, 920);
  assert.ok(confirmed.plan.blocks.every((block) => block.status === 'confirmed' || block.source === 'generator'));

  const negotiation: OrderNegotiation = {
    confirmed: confirmed.alternative,
    conditional: conditional.alternative,
    recommended: conditional.alternative,
    needed: true,
    noAlternativeReason: null,
  };
  const replies = customerReplies(assessment, negotiation);
  assert.ok(replies.length >= 2);
  const primary = replies[0];
  assert.equal(primary.id, 'conditional-alternative');
  assert.match(primary.text, /I won’t be able to finish your display banner by 9:50 am/i);
  assert.match(primary.text, /may be able to have it ready by 10:20 am if the expected electricity comes on/i);
  assert.match(primary.text, /If it doesn’t, I can have it ready by 3:20 pm/);
  assert.match(primary.text, /Would that work for you\?/);

  const confirmedReply = replies.find((reply) => reply.id === 'confirmed-alternative');
  assert.ok(confirmedReply);
  assert.match(confirmedReply.text, /ready by 3:20 pm/);
  assert.doesNotMatch(confirmedReply.text, /expected electricity/i);
});

test('batch alternative reply lists each jointly validated deadline', () => {
  const state = noWindowState();
  const proposed: Job[] = [
    { id: 'p1', name: 'First batch', minutes: 30, ready: 540, due: 570 },
    { id: 'p2', name: 'Second batch', minutes: 30, ready: 540, due: 585 },
  ];
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'cannot_meet');
  const { alternative } = planWithDeadlines(state, proposed, { p1: 570, p2: 600 }, 'confirmed');
  const negotiation: OrderNegotiation = {
    confirmed: alternative,
    conditional: null,
    recommended: alternative,
    needed: true,
    noAlternativeReason: null,
  };
  const replies = customerReplies(assessment, negotiation);
  assert.equal(replies[0].id, 'alternative');
  assert.match(replies[0].text, /“First batch” ready by 9:30 am/);
  assert.match(replies[0].text, /“Second batch” ready by 10:00 am/);
  assert.match(replies[0].text, /Would that work for you\?/);
});

test('no-alternative reply is honest and does not invent a later time', () => {
  const state = noWindowState();
  const proposed: Job = { id: 'huge', name: 'Massive booklet', minutes: 600, ready: 540, due: 600 };
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'cannot_meet');
  const negotiation: OrderNegotiation = {
    confirmed: null,
    conditional: null,
    recommended: null,
    needed: false,
    noAlternativeReason: 'This order cannot fit within today’s working hours.',
  };
  const replies = customerReplies(assessment, negotiation);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].id, 'decline');
  assert.match(replies[0].text, /I’m sorry/);
  assert.match(replies[0].text, /can’t finish your massive booklet by 10:00 am/i);
  assert.match(replies[0].text, /another day/i);
  assert.doesNotMatch(replies[0].text, /ready by \d/);
});

test('declining a review outcome explains the conflict with another customer without exposing internal plan details', () => {
  const state = noWindowState([
    { id: 'e1', name: 'Existing urgent', minutes: 30, ready: 540, due: 600 },
  ]);
  const proposed: Job = { id: 'p', name: 'Rush job', minutes: 200, ready: 540, due: 585 };
  const assessment: AcceptanceAssessment = assessOrder(state, proposed);
  assert.notEqual(assessment.outcome, 'accept');
  const negotiation: OrderNegotiation = {
    confirmed: null,
    conditional: null,
    recommended: null,
    needed: false,
    noAlternativeReason: 'No later time protects every commitment.',
  };
  const replies = customerReplies(assessment, negotiation);
  assert.equal(replies[0].id, 'decline');
  assert.doesNotMatch(replies[0].text, /Existing urgent|optimize|scheduler/i);
});
