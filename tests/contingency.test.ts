import test from 'node:test';
import assert from 'node:assert/strict';
import { complete, optimize, summarizePlan, updateExpectedGrid } from '../lib/planner';
import { analyzeContingency, latestSafeIntervention } from '../lib/contingency';
import type {
  CompletedJob,
  EnergyConfig,
  PlanMetrics,
  PlannerState,
} from '../lib/types';
import { clock, formatCost, minutesLabel } from '../lib/format';

function makeEnergy(overrides: Partial<EnergyConfig> = {}): EnergyConfig {
  return {
    now: 540,
    workStart: 540,
    workEnd: 1020,
    generator: true,
    generatorRate: 180_000,
    gridRate: 30_000,
    windows: [{ start: 660, end: 720, status: 'assumed' }],
    ...overrides,
  };
}

function makeSeed(): PlannerState {
  return {
    jobs: [
      { id: 'a', name: 'Urgent documents', minutes: 30, ready: 540, due: 600 },
      { id: 'b', name: 'Project handouts', minutes: 40, ready: 540, due: 750 },
      { id: 'c', name: 'Bulk photocopies', minutes: 20, ready: 540, due: 780 },
    ],
    completed: [],
    energy: makeEnergy(),
  };
}

function feasible(plan: PlanMetrics): boolean {
  return plan.late.length === 0 && plan.unscheduled.length === 0;
}

function assertAssumptionBasics(assumptions: string[], interventionTime?: number): void {
  const joined = assumptions.join('\n');
  assert.ok(assumptions.length >= 5, 'assumptions must be populated');
  assert.match(joined, /expected grid window fails entirely/i);
  assert.match(joined, /confirmed grid windows remain available/i);
  assert.match(joined, /configured hourly rate/i);
  assert.match(joined, /not used for pending jobs before/i);
  assert.match(joined, /all pending jobs in this planning state must finish on time within working hours/i);
  assert.match(joined, /5-minute slots/i);
  assert.match(joined, /pending jobs in this planning state/i);
  assert.match(joined, /completed work stays recorded/i);
  assert.match(joined, /one machine/i);
  assert.match(joined, /constant grid and generator rates/i);
  assert.match(joined, /no start-up/i);
  if (interventionTime !== undefined) {
    assert.ok(joined.includes(clock(interventionTime)), 'assumptions include the computed time');
  }
}

test('sample seed: contingency comparison matches optimizer and finds a concrete latest safe slot', () => {
  const state = makeSeed();
  const snapshot = structuredClone(state);
  const recommendedActual = optimize(state);
  const fallbackActual = optimize(state, { allowAssumed: false });

  // Setup sanity: the recommended plan uses the assumed 11:00–12:00 window,
  // while the fallback uses generator power for those pending jobs.
  assert.equal(recommendedActual.conditional, true);
  assert.deepEqual(
    recommendedActual.blocks
      .filter((block) => block.status === 'assumed')
      .map((block) => [block.id, block.start, block.end]),
    [
      ['b', 660, 700],
      ['c', 700, 720],
    ],
  );
  assert.ok(
    fallbackActual.blocks
      .filter((block) => ['b', 'c'].includes(block.id))
      .every((block) => block.source === 'generator' && block.status === 'confirmed'),
  );

  const analysis = analyzeContingency(state);
  assert.ok(analysis, 'expected grid dependence is material');
  assert.equal(analysis.material, true);
  assert.deepEqual(analysis.recommended, summarizePlan(recommendedActual));
  assert.deepEqual(analysis.fallback, summarizePlan(fallbackActual));
  assert.equal(analysis.costDelta, fallbackActual.cost - recommendedActual.cost);
  assert.equal(analysis.generatorMinutesDelta, fallbackActual.gen - recommendedActual.gen);
  assert.equal(analysis.onTimeDelta, fallbackActual.onTime - recommendedActual.onTime);

  assert.equal(recommendedActual.cost, 7_200_000);
  assert.equal(fallbackActual.cost, 16_200_000);
  assert.equal(formatCost(recommendedActual.cost), '₦1,200');
  assert.equal(formatCost(fallbackActual.cost), '₦2,700');
  assert.equal(analysis.costDelta, 9_000_000);
  assert.equal(formatCost(analysis.costDelta), '₦1,500');
  assert.equal(analysis.recommended.genMinutes, 30);
  assert.equal(analysis.fallback.genMinutes, 90);
  assert.equal(analysis.generatorMinutesDelta, 60);
  assert.equal(analysis.onTimeDelta, 0);
  assert.deepEqual(analysis.expectedJobNames, ['Project handouts', 'Bulk photocopies']);
  assert.deepEqual(analysis.fallbackAtRisk, []);
  assert.deepEqual(analysis.newlyAtRisk, []);

  const intervention = latestSafeIntervention(state);
  assert.deepEqual(analysis.intervention, intervention);
  assert.equal(intervention.status, 'available');
  assert.equal(intervention.minutes, 570);
  assert.equal(intervention.minutes! % 5, 0);
  assert.equal(
    intervention.explanation,
    'If the expected grid has not arrived by 9:30 am, start the generator to protect your customer deadlines.',
  );
  assertAssumptionBasics(intervention.assumptions, 570);

  const atLimitActual = optimize(state, { allowAssumed: false, generatorFrom: 570 });
  assert.equal(feasible(atLimitActual), true);
  assert.ok(atLimitActual.blocks.every((block) => block.source === 'generator'));
  assert.deepEqual(intervention.atLimit, summarizePlan(atLimitActual));
  const withoutGeneratorActual = optimize(state, { allowAssumed: false, allowGenerator: false });
  assert.deepEqual(intervention.withoutGenerator, summarizePlan(withoutGeneratorActual));
  assert.equal(intervention.withoutGenerator!.onTime, 0);
  assert.equal(intervention.withoutGenerator!.unscheduledCount, 3);

  // Five-minute boundary: T is feasible, T+5 breaks a protected commitment.
  const beyondActual = optimize(state, { allowAssumed: false, generatorFrom: 575 });
  assert.equal(feasible(beyondActual), false);
  assert.ok(beyondActual.late.length > 0 || beyondActual.unscheduled.length > 0);

  const comparison = analysis.comparison.join('\n');
  assert.match(comparison, /Estimated energy cost:/);
  assert.match(comparison, /Generator runtime:/);
  assert.match(comparison, /Deadlines protected:/);
  assert.match(comparison, /Jobs at risk if the expected grid fails: none\./);
  assert.match(comparison, /Recommended intervention:/);
  assert.ok(comparison.includes(formatCost(recommendedActual.cost)));
  assert.ok(comparison.includes(formatCost(fallbackActual.cost)));
  assert.ok(comparison.includes(formatCost(analysis.costDelta)));
  assert.ok(comparison.includes(minutesLabel(recommendedActual.gen)));
  assert.ok(comparison.includes(minutesLabel(fallbackActual.gen)));
  assert.ok(comparison.includes(clock(570)));
  assert.ok(comparison.includes(intervention.explanation));

  assert.ok(analysis.summary.includes('Project handouts'));
  assert.ok(analysis.summary.includes('Bulk photocopies'));
  assert.ok(analysis.summary.includes(formatCost(recommendedActual.cost)));
  assert.ok(analysis.summary.includes(formatCost(fallbackActual.cost)));
  assert.ok(analysis.summary.includes(formatCost(analysis.costDelta)));
  assert.ok(analysis.summary.includes(clock(570)));
  assert.match(analysis.summary, /still finish on time/i);
  assert.doesNotMatch(`${analysis.summary}\n${comparison}`, /guarantee|probability|forecast|profit|measured savings/i);

  // Deterministic output and untouched input.
  assert.deepEqual(analyzeContingency(state), analysis);
  assert.deepEqual(state, snapshot);
});

test('completed Urgent documents: intervention shifts later and agrees with the scheduler', () => {
  let state = makeSeed();
  state = complete(state, optimize(state).blocks[0]);
  assert.equal(state.energy.now, 570);
  assert.equal(state.completed.length, 1);
  const snapshot = structuredClone(state);

  const analysis = analyzeContingency(state);
  assert.ok(analysis);
  assert.equal(analysis.recommended.conditional, true);
  assert.equal(analysis.recommended.total, 3);
  assert.equal(analysis.recommended.onTime, 3);
  assert.equal(analysis.fallback.onTime, 3);
  assert.deepEqual(analysis.expectedJobNames, ['Project handouts', 'Bulk photocopies']);
  assert.equal(analysis.recommended.cost, 7_200_000);
  assert.equal(analysis.fallback.cost, 16_200_000);
  assert.equal(analysis.costDelta, 9_000_000);
  assert.equal(analysis.recommended.genMinutes, 30);
  assert.equal(analysis.fallback.genMinutes, 90);
  assert.equal(analysis.generatorMinutesDelta, 60);

  const intervention = latestSafeIntervention(state);
  assert.equal(intervention.status, 'available');
  assert.equal(intervention.minutes, 710, 'pending handouts/photocopies move the latest start later');
  assert.ok(intervention.minutes! > 570);
  assert.equal(
    intervention.explanation,
    'If the expected grid has not arrived by 11:50 am, start the generator to protect your customer deadlines.',
  );
  assertAssumptionBasics(intervention.assumptions, 710);

  const atLimitActual = optimize(state, { allowAssumed: false, generatorFrom: 710 });
  assert.equal(feasible(atLimitActual), true);
  assert.deepEqual(intervention.atLimit, summarizePlan(atLimitActual));
  assert.equal(intervention.atLimit!.onTime, 3, 'completed history is retained in atLimit metrics');
  assert.equal(intervention.atLimit!.scheduledCount, 2);
  assert.equal(intervention.atLimit!.genMinutes, 90);

  const beyondActual = optimize(state, { allowAssumed: false, generatorFrom: 715 });
  assert.equal(feasible(beyondActual), false);
  assert.ok(beyondActual.late.length > 0 || beyondActual.unscheduled.length > 0);

  assert.ok(analysis.comparison.join('\n').includes(clock(710)));
  assert.ok(analysis.summary.includes(clock(710)));
  assert.ok(analysis.summary.includes(formatCost(analysis.costDelta)));
  assert.deepEqual(state, snapshot);

  // If the expected grid is actually marked failed and time advances, the plan no
  // longer depends on an expected window and no contingency time is claimed.
  const failed = updateExpectedGrid(state, 'unavailable');
  assert.equal(failed.energy.now, 660);
  assert.equal(analyzeContingency(failed), null);
  const failedIntervention = latestSafeIntervention(failed);
  assert.equal(failedIntervention.status, 'not_applicable');
  assert.equal(failedIntervention.minutes, null);
  assert.equal(failedIntervention.atLimit, null);
});

test('generator disabled: fallback risk names orders and never gives a reassuring time', () => {
  const state: PlannerState = {
    jobs: [
      { id: 'b', name: 'Project handouts', minutes: 40, ready: 540, due: 750 },
      { id: 'c', name: 'Bulk photocopies', minutes: 20, ready: 540, due: 780 },
    ],
    completed: [],
    energy: makeEnergy({ generator: false }),
  };
  const recommendedActual = optimize(state);
  const fallbackActual = optimize(state, { allowAssumed: false });
  assert.equal(recommendedActual.conditional, true);
  assert.equal(feasible(recommendedActual), true);
  assert.equal(fallbackActual.late.length, 0);
  assert.equal(fallbackActual.unscheduled.length, 2);

  const analysis = analyzeContingency(state);
  assert.ok(analysis);
  assert.deepEqual(analysis.recommended, summarizePlan(recommendedActual));
  assert.deepEqual(analysis.fallback, summarizePlan(fallbackActual));
  assert.equal(analysis.fallback.onTime, 0);
  assert.equal(analysis.fallback.total, 2);
  assert.equal(analysis.fallback.scheduledCount, 0);
  assert.equal(analysis.fallback.lateCount, 0);
  assert.equal(analysis.fallback.unscheduledCount, 2);
  assert.equal(analysis.fallback.conditional, false);
  assert.equal(analysis.fallback.cost, 0);
  assert.equal(analysis.costDelta, -1_800_000);
  assert.equal(analysis.generatorMinutesDelta, 0);
  assert.equal(analysis.onTimeDelta, -2);
  assert.deepEqual(analysis.expectedJobNames, ['Project handouts', 'Bulk photocopies']);
  assert.deepEqual(analysis.fallbackAtRisk, [
    {
      id: 'b',
      name: 'Project handouts',
      recommendedStatus: 'on_time',
      fallbackStatus: 'unscheduled',
      recommendedEnd: 700,
      fallbackEnd: null,
    },
    {
      id: 'c',
      name: 'Bulk photocopies',
      recommendedStatus: 'on_time',
      fallbackStatus: 'unscheduled',
      recommendedEnd: 720,
      fallbackEnd: null,
    },
  ]);
  assert.deepEqual(analysis.newlyAtRisk, analysis.fallbackAtRisk);

  const intervention = latestSafeIntervention(state);
  assert.deepEqual(analysis.intervention, intervention);
  assert.equal(intervention.status, 'no_fallback_power');
  assert.equal(intervention.minutes, null);
  assert.equal(intervention.atLimit, null);
  const withoutGeneratorActual = optimize(state, { allowAssumed: false, allowGenerator: false });
  assert.deepEqual(intervention.withoutGenerator, summarizePlan(withoutGeneratorActual));
  assert.match(intervention.explanation, /generator is marked unavailable/i);
  assert.ok(intervention.explanation.includes('Project handouts'));
  assert.ok(intervention.explanation.includes('Bulk photocopies'));
  assert.match(intervention.explanation, /unscheduled/);
  assert.doesNotMatch(intervention.explanation, /\d{1,2}:\d{2}\s*(?:am|pm)/i, 'no false switch time');
  assertAssumptionBasics(intervention.assumptions);

  const comparison = analysis.comparison.join('\n');
  assert.ok(comparison.includes('Project handouts'));
  assert.ok(comparison.includes('Bulk photocopies'));
  assert.match(comparison, /unscheduled/);
  assert.ok(comparison.includes(intervention.explanation));
  assert.ok(analysis.summary.includes('Project handouts'));
  assert.ok(analysis.summary.includes('Bulk photocopies'));
  assert.match(analysis.summary, /may be unscheduled/i);
  assert.match(analysis.summary, /generator is unavailable/i);
  assert.match(analysis.summary, /no safe generator switch time/i);
  assert.doesNotMatch(analysis.summary, /still finish on time|all .* finish on time/i);

  // A late fallback (rather than unscheduled) is also named honestly with its finish time.
  const lateRisk: PlannerState = {
    jobs: [{ id: 'b', name: 'Project handouts', minutes: 40, ready: 540, due: 750 }],
    completed: [],
    energy: makeEnergy({
      generator: false,
      windows: [
        { start: 660, end: 720, status: 'assumed' },
        { start: 800, end: 840, status: 'confirmed' },
      ],
    }),
  };
  const lateRecommended = optimize(lateRisk);
  const lateFallback = optimize(lateRisk, { allowAssumed: false });
  assert.equal(lateRecommended.conditional, true);
  assert.equal(feasible(lateRecommended), true);
  assert.equal(lateFallback.blocks.length, 1);
  assert.equal(lateFallback.blocks[0].onTime, false);
  assert.equal(lateFallback.blocks[0].end, 840);

  const lateAnalysis = analyzeContingency(lateRisk);
  assert.ok(lateAnalysis);
  assert.deepEqual(lateAnalysis.fallbackAtRisk, [
    {
      id: 'b',
      name: 'Project handouts',
      recommendedStatus: 'on_time',
      fallbackStatus: 'late',
      recommendedEnd: 700,
      fallbackEnd: 840,
    },
  ]);
  assert.deepEqual(lateAnalysis.newlyAtRisk, lateAnalysis.fallbackAtRisk);
  assert.equal(lateAnalysis.intervention.status, 'no_fallback_power');
  assert.equal(lateAnalysis.intervention.minutes, null);
  assert.ok(lateAnalysis.intervention.explanation.includes('Project handouts'));
  assert.ok(lateAnalysis.intervention.explanation.includes(clock(840)));
  assert.match(lateAnalysis.intervention.explanation, /late/);
  assert.ok(lateAnalysis.summary.includes('Project handouts'));
  assert.match(lateAnalysis.summary, /may be late/i);
  assert.ok(lateAnalysis.summary.includes(clock(840)));
  assert.match(lateAnalysis.summary, /no safe generator switch time/i);
});

test('existing infeasible workload returns existing_infeasible and no intervention time', () => {
  // Late pending job in the recommended conditional plan.
  const latePending = makeSeed();
  latePending.jobs.push({
    id: 'd',
    name: 'Impossible flyer',
    minutes: 30,
    ready: 540,
    due: 550,
  });
  const lateRecommended = optimize(latePending);
  assert.equal(lateRecommended.conditional, true);
  assert.ok(lateRecommended.late.length > 0);
  const lateIntervention = latestSafeIntervention(latePending);
  assert.equal(lateIntervention.status, 'existing_infeasible');
  assert.equal(lateIntervention.minutes, null);
  assert.equal(lateIntervention.atLimit, null);
  assert.equal(lateIntervention.withoutGenerator, null);
  assert.ok(lateIntervention.explanation.includes('Impossible flyer'));
  assert.match(lateIntervention.explanation, /already|infeasible/i);
  assert.doesNotMatch(lateIntervention.explanation, /\d{1,2}:\d{2}\s*(?:am|pm)/i);
  assert.doesNotMatch(lateIntervention.explanation, /start the generator/i);
  assertAssumptionBasics(lateIntervention.assumptions);
  const lateAnalysis = analyzeContingency(latePending);
  assert.ok(lateAnalysis);
  assert.equal(lateAnalysis.intervention.status, 'existing_infeasible');
  assert.ok(lateAnalysis.fallbackAtRisk.some((risk) => risk.name === 'Impossible flyer'));
  assert.match(lateAnalysis.summary, /no safe generator switch time/i);

  // Unscheduled pending job in the recommended conditional plan.
  const unscheduledPending = makeSeed();
  unscheduledPending.jobs.push({
    id: 'too-long',
    name: 'Too long banner',
    minutes: 500,
    ready: 540,
    due: 1020,
  });
  const unscheduledRecommended = optimize(unscheduledPending);
  assert.equal(unscheduledRecommended.conditional, true);
  assert.deepEqual(
    unscheduledRecommended.unscheduled.map((job) => job.name),
    ['Too long banner'],
  );
  const unscheduledIntervention = latestSafeIntervention(unscheduledPending);
  assert.equal(unscheduledIntervention.status, 'existing_infeasible');
  assert.equal(unscheduledIntervention.minutes, null);
  assert.ok(unscheduledIntervention.explanation.includes('Too long banner'));
  assert.match(unscheduledIntervention.explanation, /unscheduled/i);
  assertAssumptionBasics(unscheduledIntervention.assumptions);

  // Late or missed completed history is also existing infeasibility, even when
  // pending jobs are all on time in the conditional plan.
  const completedLate: CompletedJob = {
    id: 'done-late',
    name: 'Late banner',
    minutes: 30,
    ready: 540,
    due: 565,
    start: 540,
    end: 570,
    source: 'grid',
    status: 'confirmed',
    cost: 900_000,
    onTime: false,
  };
  const historyState: PlannerState = {
    jobs: [
      { id: 'b', name: 'Project handouts', minutes: 40, ready: 540, due: 750 },
      { id: 'c', name: 'Bulk photocopies', minutes: 20, ready: 540, due: 780 },
    ],
    completed: [completedLate],
    energy: makeEnergy({ now: 630 }),
  };
  const historyRecommended = optimize(historyState);
  assert.equal(historyRecommended.conditional, true);
  assert.equal(feasible(historyRecommended), true);
  const historyIntervention = latestSafeIntervention(historyState);
  assert.equal(historyIntervention.status, 'existing_infeasible');
  assert.equal(historyIntervention.minutes, null);
  assert.ok(historyIntervention.explanation.includes('Late banner'));
  assert.match(historyIntervention.explanation, /completed/i);
  assert.doesNotMatch(historyIntervention.explanation, /\d{1,2}:\d{2}\s*(?:am|pm)/i);
  assertAssumptionBasics(historyIntervention.assumptions);
  const historyAnalysis = analyzeContingency(historyState);
  assert.ok(historyAnalysis);
  assert.equal(historyAnalysis.intervention.status, 'existing_infeasible');
  assert.doesNotMatch(historyAnalysis.summary, /all .* finish on time|still finish on time/i);
  assert.match(historyAnalysis.summary, /no safe generator switch time/i);
});

test('confirmed grid alone is sufficient: not_required even when recommended uses the expected window', () => {
  const state: PlannerState = {
    jobs: [
      { id: 'b', name: 'Project handouts', minutes: 40, ready: 540, due: 780 },
      { id: 'c', name: 'Bulk photocopies', minutes: 20, ready: 540, due: 800 },
    ],
    completed: [],
    energy: makeEnergy({
      windows: [
        { start: 660, end: 720, status: 'assumed' },
        { start: 720, end: 780, status: 'confirmed' },
      ],
    }),
  };
  const recommendedActual = optimize(state);
  const fallbackActual = optimize(state, { allowAssumed: false });
  assert.equal(recommendedActual.conditional, true, 'recommended still uses the cheaper/earlier expected window');
  assert.ok(recommendedActual.blocks.every((block) => block.status === 'assumed'));
  assert.equal(fallbackActual.conditional, false);
  assert.ok(fallbackActual.blocks.every((block) => block.status === 'confirmed'));
  assert.equal(feasible(fallbackActual), true);

  const analysis = analyzeContingency(state);
  assert.ok(analysis);
  assert.equal(analysis.costDelta, 0);
  assert.equal(analysis.generatorMinutesDelta, 0);
  assert.equal(analysis.onTimeDelta, 0);
  assert.deepEqual(analysis.fallbackAtRisk, []);
  assert.deepEqual(analysis.newlyAtRisk, []);

  const intervention = latestSafeIntervention(state);
  assert.deepEqual(analysis.intervention, intervention);
  assert.equal(intervention.status, 'not_required');
  assert.equal(intervention.minutes, null);
  assert.equal(intervention.atLimit, null);
  const withoutGeneratorActual = optimize(state, { allowAssumed: false, allowGenerator: false });
  assert.equal(feasible(withoutGeneratorActual), true);
  assert.deepEqual(intervention.withoutGenerator, summarizePlan(withoutGeneratorActual));
  assert.equal(intervention.withoutGenerator!.onTime, 2);
  assert.equal(intervention.withoutGenerator!.genMinutes, 0);
  assert.match(intervention.explanation, /confirmed grid/i);
  assert.match(intervention.explanation, /no generator switch is needed/i);
  assert.doesNotMatch(intervention.explanation, /\d{1,2}:\d{2}\s*(?:am|pm)/i);
  assertAssumptionBasics(intervention.assumptions);

  assert.match(analysis.comparison.join('\n'), /Jobs at risk if the expected grid fails: none\./);
  assert.match(analysis.comparison.join('\n'), /no generator switch is needed/i);
  assert.match(analysis.summary, /no generator switch is needed/i);
  assert.ok(analysis.summary.includes(formatCost(recommendedActual.cost)));

  // Status order: confirmed grid sufficiency beats generator being disabled.
  const disabled = structuredClone(state);
  disabled.energy.generator = false;
  const disabledIntervention = latestSafeIntervention(disabled);
  assert.equal(disabledIntervention.status, 'not_required');
  assert.equal(disabledIntervention.minutes, null);
  const disabledAnalysis = analyzeContingency(disabled);
  assert.ok(disabledAnalysis);
  assert.equal(disabledAnalysis.intervention.status, 'not_required');
});

test('no assumed window or non-conditional recommended plan: null analysis and not_applicable', () => {
  const noWindows = makeSeed();
  noWindows.energy.windows = [];
  const snapshot = structuredClone(noWindows);
  assert.equal(optimize(noWindows).conditional, false);
  assert.equal(analyzeContingency(noWindows), null);
  const intervention = latestSafeIntervention(noWindows);
  assert.equal(intervention.status, 'not_applicable');
  assert.equal(intervention.minutes, null);
  assert.equal(intervention.atLimit, null);
  assert.equal(intervention.withoutGenerator, null);
  assert.match(intervention.explanation, /does not depend on an expected grid window/i);
  assertAssumptionBasics(intervention.assumptions);
  assert.deepEqual(noWindows, snapshot);

  // An assumed window exists, but the recommended plan chooses generator power only.
  const expensiveGrid = makeSeed();
  expensiveGrid.energy.gridRate = 400_000;
  const expensiveRecommended = optimize(expensiveGrid);
  assert.equal(expensiveRecommended.conditional, false);
  assert.equal(analyzeContingency(expensiveGrid), null);
  const expensiveIntervention = latestSafeIntervention(expensiveGrid);
  assert.equal(expensiveIntervention.status, 'not_applicable');
  assert.equal(expensiveIntervention.minutes, null);

  // Both entry points validate the planner state.
  const invalid = makeSeed();
  invalid.energy.now = 530;
  assert.throws(() => latestSafeIntervention(invalid), /Current time must be a valid time/);
  assert.throws(() => analyzeContingency(invalid), /Current time must be a valid time/);
});

test('latest safe slot handles start-now boundary and every five-minute step fails beyond it', () => {
  const state: PlannerState = {
    jobs: [
      { id: 'a', name: 'Urgent documents', minutes: 30, ready: 540, due: 570 },
      { id: 'b', name: 'Project handouts', minutes: 40, ready: 540, due: 750 },
    ],
    completed: [],
    energy: makeEnergy(),
  };
  const recommendedActual = optimize(state);
  assert.equal(recommendedActual.conditional, true);
  assert.equal(feasible(recommendedActual), true);

  const intervention = latestSafeIntervention(state);
  assert.equal(intervention.status, 'available');
  assert.equal(intervention.minutes, 540);
  assert.equal(intervention.minutes! % 5, 0);
  assert.match(intervention.explanation, /start the generator now/i);
  assert.ok(intervention.explanation.includes(clock(540)), 'start-now copy includes the computed time');
  assert.ok(intervention.explanation.includes('9:00 am'));
  assertAssumptionBasics(intervention.assumptions, 540);

  const atLimitActual = optimize(state, { allowAssumed: false, generatorFrom: 540 });
  assert.equal(feasible(atLimitActual), true);
  assert.deepEqual(intervention.atLimit, summarizePlan(atLimitActual));
  assert.equal(intervention.atLimit!.onTime, 2);
  assert.equal(intervention.atLimit!.scheduledCount, 2);

  const withoutGeneratorActual = optimize(state, { allowAssumed: false, allowGenerator: false });
  assert.deepEqual(intervention.withoutGenerator, summarizePlan(withoutGeneratorActual));
  assert.equal(intervention.withoutGenerator!.onTime, 0);
  assert.equal(intervention.withoutGenerator!.unscheduledCount, 2);

  // T+5 is within the slot range and fails the protected objective.
  const beyondActual = optimize(state, { allowAssumed: false, generatorFrom: 545 });
  assert.equal(feasible(beyondActual), false);
  assert.ok(beyondActual.late.length > 0 || beyondActual.unscheduled.length > 0);

  const analysis = analyzeContingency(state);
  assert.ok(analysis);
  assert.deepEqual(analysis.intervention, intervention);
  assert.ok(analysis.comparison.join('\n').includes(clock(540)));
});

test('contingency analysis and intervention never mutate input states', () => {
  const finished = (() => {
    let state = makeSeed();
    state = complete(state, optimize(state).blocks[0]);
    return state;
  })();
  const noGeneratorRisk: PlannerState = {
    jobs: [{ id: 'b', name: 'Project handouts', minutes: 40, ready: 540, due: 750 }],
    completed: [],
    energy: makeEnergy({ generator: false }),
  };
  const notRequired: PlannerState = {
    jobs: [{ id: 'b', name: 'Project handouts', minutes: 40, ready: 540, due: 780 }],
    completed: [],
    energy: makeEnergy({
      windows: [
        { start: 660, end: 720, status: 'assumed' },
        { start: 720, end: 780, status: 'confirmed' },
      ],
    }),
  };
  const states: PlannerState[] = [makeSeed(), finished, noGeneratorRisk, notRequired];
  for (const state of states) {
    const snapshot = structuredClone(state);
    analyzeContingency(state);
    latestSafeIntervention(state);
    assert.deepEqual(state, snapshot);
  }
});
