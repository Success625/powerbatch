import test from 'node:test';
import assert from 'node:assert/strict';
import { assessOrder, optimize } from '../lib/planner';
import { negotiateOrder } from '../lib/negotiation';
import { analyzeContingency, latestSafeIntervention } from '../lib/contingency';
import { createSeed } from '../lib/workspace';
import { adoptDeadlines, draftFromJob, validateDraftForm } from '../lib/drafts';
import { customerReplies } from '../lib/replies';
import type { Job, PlannerState } from '../lib/types';

const DATE = '2026-12-18';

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

test('new order that only fits by displacing existing work gets a later validated deadline', () => {
  const state = noWindowState([
    { id: 'existing', name: 'Existing urgent', minutes: 30, ready: 540, due: 600 },
  ]);
  const proposed: Job = { id: 'rush', name: 'Rush job', minutes: 45, ready: 540, due: 585 };
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'review');
  assert.equal(assessment.items[0].onTime, true, 'the optimizer meets the new deadline by displacing existing work');

  const negotiation = negotiateOrder(state, proposed);
  assert.equal(negotiation.needed, true);
  const recommended = negotiation.recommended;
  assert.ok(recommended);
  assert.equal(recommended.scenario, 'confirmed');
  assert.equal(recommended.conditional, false);
  assert.equal(recommended.items[0].requestedDue, 585);
  assert.equal(recommended.items[0].alternativeDue, 615);
  assert.equal(recommended.items[0].moved, true);
  assert.equal(recommended.items[0].completion, 615);
  assert.equal(recommended.deadlines.rush, 615);

  // Actual engine validation with the suggested deadline protects both commitments.
  const candidate: PlannerState = {
    ...state,
    jobs: [state.jobs[0], { ...proposed, due: recommended.items[0].alternativeDue }],
  };
  const validated = optimize(candidate);
  assert.ok(validated.blocks.every((block) => block.onTime));
  assert.equal(validated.blocks.find((block) => block.id === 'existing')?.due, 600);
  assert.deepEqual(recommended.withAlternative, {
    onTime: 2,
    total: 2,
    pendingCount: 2,
    scheduledCount: 2,
    lateCount: 0,
    unscheduledCount: 0,
    cost: validated.cost,
    pendingCost: validated.pendingCost,
    genMinutes: validated.gen,
    conditional: false,
  });
  assert.equal(recommended.existing.onTime, 1);
  assert.equal(recommended.additionalCost, validated.cost - optimize(state).cost);
  assert.ok(recommended.additionalCost !== null && recommended.additionalCost > 0);
  assert.equal(recommended.additionalGeneratorMinutes, 45);

  // Adopting edits only the draft form, reassessment accepts, and existing job stays untouched.
  const workspace = { ...createSeed(DATE), ...state, operationalDate: DATE, sample: false };
  const form = { ...draftFromJob(proposed, workspace), dueTime: '09:45' };
  const adopted = adoptDeadlines([form], recommended.deadlines, DATE);
  const reassessedJob = validateDraftForm(adopted[0], workspace).job;
  assert.ok(reassessedJob);
  assert.equal(reassessedJob.due, 615);
  const reassessed = assessOrder(state, reassessedJob);
  assert.equal(reassessed.outcome, 'accept');
  assert.equal(candidate.jobs.find((job) => job.id === 'existing')?.due, 600);

  const replies = customerReplies(assessment, negotiation);
  assert.equal(replies[0].id, 'alternative');
  assert.match(replies[0].text, /9:45 am/);
  assert.match(replies[0].text, /10:15 am/);
});

test('batch negotiation produces deadlines that are jointly feasible, not merely individually feasible', () => {
  const state = noWindowState();
  const proposed: Job[] = [
    { id: 'p1', name: 'First batch', minutes: 30, ready: 540, due: 570 },
    { id: 'p2', name: 'Second batch', minutes: 30, ready: 540, due: 585 },
  ];
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'cannot_meet');

  const negotiation = negotiateOrder(state, proposed);
  const recommended = negotiation.recommended;
  assert.ok(recommended);
  assert.equal(negotiation.needed, true);
  assert.deepEqual(
    recommended.items.map((item) => ({
      id: item.jobId,
      requested: item.requestedDue,
      alternative: item.alternativeDue,
      moved: item.moved,
    })),
    [
      { id: 'p1', requested: 570, alternative: 570, moved: false },
      { id: 'p2', requested: 585, alternative: 600, moved: true },
    ],
  );

  const candidate: PlannerState = {
    ...state,
    jobs: proposed.map((job) => ({ ...job, due: recommended.deadlines[job.id] ?? job.due })),
  };
  const validated = optimize(candidate);
  assert.equal(validated.blocks.length, 2);
  assert.ok(validated.blocks.every((block) => block.onTime));
  assert.equal(validated.onTime, 2);
  assert.equal(validated.blocks.find((block) => block.id === 'p2')?.end, 600);
  assert.deepEqual(recommended.withAlternative, {
    onTime: 2,
    total: 2,
    pendingCount: 2,
    scheduledCount: 2,
    lateCount: 0,
    unscheduledCount: 0,
    cost: validated.cost,
    pendingCost: validated.pendingCost,
    genMinutes: validated.gen,
    conditional: false,
  });
  assert.ok(
    !renegotiationFails(state, proposed, recommended.deadlines),
    'adopting all suggested deadlines passes the real assessment engine',
  );
});

function renegotiationFails(state: PlannerState, proposed: Job[], deadlines: Record<string, number>): boolean {
  const jobs = proposed.map((job) => ({ ...job, due: deadlines[job.id] ?? job.due }));
  const assessment = assessOrder(state, jobs);
  return assessment.outcome !== 'accept' || assessment.worsenedExisting.length > 0;
}

test('conditional alternative is honestly labelled and a later confirmed alternative is also validated', () => {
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
  const proposed: Job = { id: 'banner', name: 'Display banner', minutes: 20, ready: 540, due: 590 };
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'cannot_meet');

  const negotiation = negotiateOrder(state, proposed);
  const { conditional, confirmed, recommended } = negotiation;
  assert.ok(conditional && confirmed && recommended);
  assert.equal(conditional.scenario, 'conditional');
  assert.equal(conditional.conditional, true);
  assert.equal(conditional.items[0].alternativeDue, 620);
  assert.equal(conditional.items[0].block.status, 'assumed');
  assert.ok(conditional.assumedJobNames.includes('Display banner'));
  assert.equal(confirmed.scenario, 'confirmed');
  assert.equal(confirmed.conditional, false);
  assert.equal(confirmed.items[0].alternativeDue, 920);
  assert.ok(confirmed.items[0].block.status === 'confirmed' || confirmed.items[0].block.source === 'generator');
  assert.equal(recommended.scenario, 'conditional', 'earliest alternative is conditional');
  assert.equal(negotiation.needed, true);

  const conditionalReplies = customerReplies(assessment, negotiation);
  assert.equal(conditionalReplies[0].id, 'conditional-alternative');
  assert.match(conditionalReplies[0].text, /expected electricity/);
  assert.ok(conditionalReplies.some((reply) => reply.id === 'confirmed-alternative'));
});

test('oversized order returns an honest no-alternative result', () => {
  const state = noWindowState();
  const proposed: Job = { id: 'huge', name: 'Massive booklet', minutes: 600, ready: 540, due: 600 };
  const assessment = assessOrder(state, proposed);
  assert.equal(assessment.outcome, 'cannot_meet');
  const negotiation = negotiateOrder(state, proposed);
  assert.equal(negotiation.recommended, null);
  assert.equal(negotiation.confirmed, null);
  assert.equal(negotiation.conditional, null);
  assert.equal(negotiation.needed, false);
  assert.ok(negotiation.noAlternativeReason && negotiation.noAlternativeReason.length > 20);
  const replies = customerReplies(assessment, negotiation);
  assert.equal(replies[0].id, 'decline');
  assert.doesNotMatch(replies[0].text, /ready by \d/);
});

test('canonical sample contingency and negotiation stay consistent with the real scheduler', () => {
  const seed = createSeed(DATE);
  const analysis = analyzeContingency(seed);
  assert.ok(analysis);
  assert.equal(analysis.intervention.status, 'available');
  assert.equal(analysis.intervention.minutes, 570);
  assert.equal(latestSafeIntervention(seed).minutes, 570);
  assert.ok(analysis.summary.includes('Project handouts'));
  assert.ok(analysis.comparison.some((line) => line.includes('9:30 am')));
});
