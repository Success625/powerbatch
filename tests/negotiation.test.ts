import test from 'node:test';
import assert from 'node:assert/strict';
import {
  duration,
  optimize,
  summarizePlan,
} from '../lib/planner';
import { clock, formatCost } from '../lib/format';
import type {
  EnergyConfig,
  Job,
  JobRiskStatus,
  PlannedBlock,
  PlannerState,
} from '../lib/types';
import { negotiateOrder } from '../lib/negotiation';

function makeEnergy(overrides: Partial<EnergyConfig> = {}): EnergyConfig {
  return {
    now: 540,
    workStart: 540,
    workEnd: 1020,
    generator: true,
    generatorRate: 180_000,
    gridRate: 30_000,
    windows: [],
    ...overrides,
  };
}

function blockMap(blocks: PlannedBlock[]): Map<string, PlannedBlock> {
  return new Map(blocks.map((block) => [block.id, block]));
}

function riskStatus(blocks: Map<string, PlannedBlock>, id: string): JobRiskStatus {
  const block = blocks.get(id);
  if (!block) return 'unscheduled';
  return block.onTime ? 'on_time' : 'late';
}

const RISK_RANK: Record<JobRiskStatus, number> = { on_time: 2, late: 1, unscheduled: 0 };

function baselineOnTimeIds(state: PlannerState): string[] {
  const baselineBlocks = blockMap(optimize(state).blocks);
  return state.jobs
    .filter((job) => baselineBlocks.get(job.id)?.onTime)
    .map((job) => job.id);
}

function candidateState(state: PlannerState, proposed: Job[], deadlines: Record<string, number>): PlannerState {
  return {
    ...state,
    jobs: [
      ...state.jobs,
      ...proposed.map((job) => ({ ...job, due: deadlines[job.id] })),
    ],
  };
}

/** Verifies an alternative against the real optimizer and returns the candidate plan. */
function validateAlternative(
  state: PlannerState,
  proposed: Job[],
  plan: NonNullable<ReturnType<typeof negotiateOrder>['recommended']>,
) {
  const allowAssumed = plan.scenario === 'conditional';
  const baseline = optimize(state);
  const baselineStatus = new Map(
    state.jobs.map((job) => [job.id, riskStatus(blockMap(baseline.blocks), job.id)]),
  );
  const preserve = baselineOnTimeIds(state);
  const candidate = candidateState(state, proposed, plan.deadlines);
  const actual = optimize(candidate, {
    allowAssumed,
    preserveOnTime: preserve,
  });
  const actualBlocks = blockMap(actual.blocks);

  // Every proposed order is scheduled on time at its suggested deadline.
  for (const job of proposed) {
    assert.equal(plan.deadlines[job.id] % 5, 0, 'suggested deadline aligns to a five-minute slot');
    assert.ok(plan.deadlines[job.id] >= job.due, 'suggested deadline never moves earlier');
    const block = actualBlocks.get(job.id);
    assert.ok(block, `proposed job ${job.id} must be scheduled`);
    assert.equal(block.onTime, true, `proposed job ${job.id} must be on time`);
    assert.ok(block.end <= plan.deadlines[job.id]);
    const item = plan.items.find((entry) => entry.jobId === job.id);
    assert.ok(item);
    assert.equal(item.completion, block.end);
    assert.equal(item.alternativeDue, plan.deadlines[job.id]);
    assert.equal(item.moved, item.alternativeDue > item.requestedDue);
    assert.equal(item.block.id, job.id);
    assert.equal(item.block.end, block.end);
  }

  // Existing jobs are never worse than the existing recommended plan.
  for (const job of state.jobs) {
    const before = baselineStatus.get(job.id)!;
    const after = riskStatus(actualBlocks, job.id);
    assert.ok(
      RISK_RANK[after] >= RISK_RANK[before],
      `existing job ${job.id} must not worsen (${before} -> ${after})`,
    );
  }

  // Plan summaries and deltas match the same scenario's actual optimization.
  const existingActual = optimize(state, { allowAssumed });
  assert.deepEqual(plan.existing, summarizePlan(existingActual));
  assert.deepEqual(plan.withAlternative, summarizePlan(actual));
  assert.equal(plan.additionalCost, actual.cost - existingActual.cost);
  assert.equal(plan.additionalGeneratorMinutes, actual.gen - existingActual.gen);
  assert.equal(plan.conditional, plan.scenario === 'conditional');

  // Delayed-existing reporting uses the same-scenario baseline and only lists met deadlines.
  const existingBlocks = blockMap(existingActual.blocks);
  const expectedDelayed = state.jobs.flatMap((job) => {
    const before = existingBlocks.get(job.id);
    const after = actualBlocks.get(job.id);
    if (!before || !after) return [];
    if (!before.onTime || !after.onTime || after.end <= before.end) return [];
    return [
      {
        id: job.id,
        name: job.name,
        before: 'on_time',
        after: 'on_time',
        beforeEnd: before.end,
        afterEnd: after.end,
      },
    ];
  });
  assert.deepEqual(plan.delayedExisting, expectedDelayed);

  if (plan.scenario === 'confirmed') {
    assert.equal(plan.conditional, false);
    assert.equal(actual.conditional, false);
    assert.deepEqual(plan.assumedJobNames, []);
  } else {
    assert.equal(actual.conditional, true, 'conditional alternative genuinely uses assumed grid');
    const expectedAssumed = [...new Set(
      actual.blocks.filter((block) => block.status === 'assumed').map((block) => block.name),
    )];
    assert.deepEqual(plan.assumedJobNames, expectedAssumed);
    assert.ok(plan.assumedJobNames.length > 0);
  }

  return actual;
}

test('single order gets its earliest later deadline while existing on-time work is preserved', () => {
  const state: PlannerState = {
    jobs: [
      { id: 'e1', name: 'Existing urgent', minutes: 30, ready: 540, due: 600 },
      { id: 'e2', name: 'Existing handouts', minutes: 40, ready: 540, due: 750 },
    ],
    completed: [],
    energy: makeEnergy(),
  };
  const proposed: Job = { id: 'p', name: 'Rush flyers', minutes: 45, ready: 540, due: 560 };
  const baseline = optimize(state);
  assert.ok(baseline.blocks.every((block) => block.onTime));

  const result = negotiateOrder(state, proposed);

  assert.equal(result.noAlternativeReason, null);
  assert.equal(result.needed, true);
  assert.equal(result.conditional, null);
  assert.ok(result.confirmed);
  assert.equal(result.recommended, result.confirmed);
  const plan = result.confirmed;
  assert.equal(plan.scenario, 'confirmed');
  assert.deepEqual(plan.deadlines, { p: 615 });
  assert.equal(plan.items.length, 1);
  const item = plan.items[0];
  assert.equal(item.jobId, 'p');
  assert.equal(item.name, 'Rush flyers');
  assert.equal(item.requestedDue, 560);
  assert.equal(item.alternativeDue, 615);
  assert.equal(item.moved, true);
  assert.equal(item.completion, 615);
  assert.equal(item.alternativeDue % 5, 0);
  assert.equal(item.block.onTime, true);

  const actual = validateAlternative(state, [proposed], plan);
  const existingActual = optimize(state, { allowAssumed: false });
  const existingBlocks = blockMap(existingActual.blocks);
  for (const id of ['e1', 'e2']) {
    assert.equal(blockMap(actual.blocks).get(id)?.onTime, true, `${id} stays on time`);
    assert.equal(existingBlocks.get(id)?.onTime, true);
  }
  assert.equal(
    plan.additionalCost,
    state.energy.generatorRate * duration(proposed),
    'the 45-minute order is all generator time at the configured rate',
  );
  assert.equal(plan.additionalGeneratorMinutes, 45);

  // The existing handouts remain on time but are pushed later by the alternative plan.
  assert.equal(plan.delayedExisting.length, 1);
  assert.equal(plan.delayedExisting[0].id, 'e2');
  assert.equal(plan.delayedExisting[0].before, 'on_time');
  assert.equal(plan.delayedExisting[0].after, 'on_time');
  assert.ok(
    (plan.delayedExisting[0].afterEnd ?? 0) > (plan.delayedExisting[0].beforeEnd ?? 0),
  );

  assert.ok(
    plan.reasons.some(
      (reason) =>
        reason.includes('"Rush flyers"') &&
        reason.includes(clock(560)) &&
        reason.includes(clock(615)),
    ),
    'reasons state requested and alternative times',
  );
  assert.ok(
    plan.reasons.some(
      (reason) =>
        /Existing on-time commitments are preserved/i.test(reason) &&
        reason.includes('Existing urgent') &&
        reason.includes('Existing handouts'),
    ),
    'reasons state existing commitments are preserved',
  );
  assert.ok(plan.reasons.some((reason) => /confirmed power alone/i.test(reason)));
  assert.ok(plan.reasons.some((reason) => /generator use/i.test(reason)));
  assert.ok(plan.reasons.some((reason) => reason.includes(formatCost(plan.additionalCost!))));
});

test('a rush order is never offered its requested deadline when that would displace existing urgent work', () => {
  const state: PlannerState = {
    jobs: [{ id: 'existing', name: 'Existing urgent', minutes: 30, ready: 540, due: 600 }],
    completed: [],
    energy: makeEnergy(),
  };
  const proposed: Job = { id: 'proposal', name: 'New rush', minutes: 45, ready: 540, due: 585 };

  // The ordinary optimizer trades the existing deadline for the new order at 585.
  const requestedState: PlannerState = {
    ...state,
    jobs: [...state.jobs, proposed],
  };
  const unprotected = optimize(requestedState);
  assert.equal(blockMap(unprotected.blocks).get('proposal')?.onTime, true);
  assert.equal(blockMap(unprotected.blocks).get('existing')?.onTime, false);

  const result = negotiateOrder(state, proposed);
  assert.equal(result.noAlternativeReason, null);
  assert.ok(result.recommended);
  const plan = result.recommended;
  const item = plan.items[0];

  assert.equal(plan.scenario, 'confirmed');
  assert.equal(item.requestedDue, 585);
  assert.notEqual(item.alternativeDue, 585, 'must not suggest the displacing requested deadline');
  assert.ok(item.alternativeDue >= 615, 'the new order absorbs the delay instead');
  assert.equal(item.moved, true);

  validateAlternative(state, [proposed], plan);
  const candidate = candidateState(state, [proposed], plan.deadlines);
  const actual = optimize(candidate, { preserveOnTime: ['existing'] });
  const existingBlock = blockMap(actual.blocks).get('existing');
  const proposalBlock = blockMap(actual.blocks).get('proposal');
  assert.ok(existingBlock && proposalBlock);
  assert.equal(existingBlock.onTime, true);
  assert.equal(proposalBlock.onTime, true);
  assert.ok(proposalBlock.end <= item.alternativeDue);
});

test('an order that cannot fit even alone within working hours returns an honest no-alternative result', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e', name: 'Small existing', minutes: 15, ready: 540, due: 800 }],
    completed: [],
    energy: makeEnergy(),
  };
  // 500 minutes cannot fit in the 480-minute working day even with no other jobs.
  const proposed: Job = { id: 'huge', name: 'Huge job', minutes: 500, ready: 540, due: 1000 };

  const result = negotiateOrder(state, proposed);

  assert.equal(result.confirmed, null);
  assert.equal(result.conditional, null);
  assert.equal(result.recommended, null);
  assert.equal(result.needed, false);
  assert.ok(result.noAlternativeReason);
  assert.match(result.noAlternativeReason, /Huge job/);
  assert.match(result.noAlternativeReason, /cannot fit/i);
  assert.match(result.noAlternativeReason, /alone/i);
  assert.match(result.noAlternativeReason, /5:00 pm/);

  // Verify the claim against the actual scheduler: it cannot schedule the order alone.
  const alone = optimize({ ...state, jobs: [{ ...proposed, due: 1020 }] });
  assert.equal(blockMap(alone.blocks).get('huge'), undefined);
});

test('an order that fits alone only by displacing existing work returns no alternative', () => {
  const state: PlannerState = {
    jobs: [{ id: 'existing', name: 'Existing urgent', minutes: 30, ready: 540, due: 600 }],
    completed: [],
    energy: makeEnergy(),
  };
  // Fits on its own (465 <= 480), but existing 30 minutes + 465 minutes exceed the 480-minute day.
  const proposed: Job = { id: 'large', name: 'Large order', minutes: 465, ready: 540, due: 900 };

  const alone = optimize({ ...state, jobs: [{ ...proposed, due: 1020 }] });
  assert.equal(blockMap(alone.blocks).get('large')?.onTime, true, 'fits on its own');

  const result = negotiateOrder(state, proposed);

  assert.equal(result.confirmed, null);
  assert.equal(result.conditional, null);
  assert.equal(result.recommended, null);
  assert.equal(result.needed, false);
  assert.ok(result.noAlternativeReason);
  assert.match(result.noAlternativeReason, /Large order/);
  assert.match(result.noAlternativeReason, /fits alone/i);
  assert.match(result.noAlternativeReason, /displacing existing work/i);
  assert.match(result.noAlternativeReason, /5:00 pm/);
});

test('conditional and confirmed alternatives are computed separately for the same order', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing batch', minutes: 20, ready: 540, due: 760 }],
    completed: [],
    energy: makeEnergy({
      generator: false,
      windows: [
        { start: 660, end: 720, status: 'assumed' },
        { start: 720, end: 780, status: 'confirmed' },
      ],
    }),
  };
  const proposed: Job = { id: 'p1', name: 'Rush job', minutes: 20, ready: 540, due: 650 };

  const result = negotiateOrder(state, proposed);

  assert.equal(result.noAlternativeReason, null);
  assert.ok(result.confirmed);
  assert.ok(result.conditional);
  assert.equal(result.recommended, result.conditional, 'earlier conditional alternative is recommended');
  assert.equal(result.needed, true);

  assert.equal(result.confirmed.scenario, 'confirmed');
  assert.equal(result.confirmed.conditional, false);
  assert.deepEqual(result.confirmed.deadlines, { p1: 740 });
  assert.equal(result.confirmed.items[0].alternativeDue, 740);
  assert.equal(result.confirmed.items[0].completion, 740);
  assert.equal(result.confirmed.items[0].moved, true);
  assert.deepEqual(result.confirmed.assumedJobNames, []);

  assert.equal(result.conditional.scenario, 'conditional');
  assert.equal(result.conditional.conditional, true);
  assert.deepEqual(result.conditional.deadlines, { p1: 680 });
  assert.equal(result.conditional.items[0].alternativeDue, 680);
  assert.equal(result.conditional.items[0].completion, 680);
  assert.equal(result.conditional.items[0].moved, true);
  assert.deepEqual(result.conditional.assumedJobNames, ['Rush job', 'Existing batch']);

  validateAlternative(state, [proposed], result.confirmed);
  validateAlternative(state, [proposed], result.conditional);

  assert.ok(result.conditional.reasons.some((reason) => /expected grid window/i.test(reason)));
  assert.ok(result.conditional.reasons.some((reason) => /not guaranteed/i.test(reason)));
  assert.ok(
    !result.conditional.reasons.some((reason) => /No confirmed-power alternative fits today/i.test(reason)),
    'a later confirmed alternative does exist here',
  );
  assert.ok(result.confirmed.reasons.some((reason) => /confirmed power alone/i.test(reason)));
});

test('conditional-only order uses the expected grid window and notes no confirmed alternative fits today', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing batch', minutes: 20, ready: 540, due: 720 }],
    completed: [],
    energy: makeEnergy({
      generator: false,
      windows: [{ start: 660, end: 720, status: 'assumed' }],
    }),
  };
  const proposed: Job = { id: 'p1', name: 'New flyers', minutes: 20, ready: 540, due: 650 };

  const result = negotiateOrder(state, proposed);

  assert.equal(result.noAlternativeReason, null);
  assert.equal(result.confirmed, null);
  assert.ok(result.conditional);
  assert.equal(result.recommended, result.conditional);
  assert.equal(result.needed, true);
  const plan = result.conditional;
  assert.equal(plan.scenario, 'conditional');
  assert.equal(plan.conditional, true);
  assert.deepEqual(plan.deadlines, { p1: 680 });
  assert.equal(plan.items[0].alternativeDue, 680);
  assert.equal(plan.items[0].moved, true);
  assert.equal(plan.items[0].requestedDue, 650);
  assert.deepEqual(plan.assumedJobNames, ['New flyers', 'Existing batch']);
  assert.equal(plan.additionalCost, state.energy.gridRate * duration(proposed));
  assert.equal(plan.additionalGeneratorMinutes, 0);
  assert.equal(plan.delayedExisting.length, 1);
  assert.equal(plan.delayedExisting[0].id, 'e1');

  validateAlternative(state, [proposed], plan);

  assert.ok(
    plan.reasons.some((reason) => /No confirmed-power alternative fits today/i.test(reason)),
    'reasons note that no confirmed-power alternative fits today',
  );
  assert.ok(
    plan.reasons.some(
      (reason) =>
        reason.includes('"New flyers"') &&
        reason.includes(clock(650)) &&
        reason.includes(clock(680)),
    ),
  );
  assert.ok(plan.reasons.some((reason) => /expected grid window/i.test(reason)));
  assert.ok(plan.reasons.some((reason) => /Existing on-time commitments are preserved/i.test(reason)));
  assert.ok(plan.reasons.some((reason) => reason.includes(formatCost(plan.additionalCost!))));
});

test('a cheapest expected-grid plan is not labelled conditional when confirmed power meets the same deadlines', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing batch', minutes: 20, ready: 540, due: 720 }],
    completed: [],
    energy: makeEnergy({
      windows: [{ start: 660, end: 720, status: 'assumed' }],
    }),
  };
  const proposed: Job = { id: 'p1', name: 'Quick flyer', minutes: 15, ready: 540, due: 630 };

  // The cheapest plan under allowAssumed does use the expected grid window for existing work.
  const candidate = { ...state, jobs: [...state.jobs, proposed] };
  const cheapest = optimize(candidate, { allowAssumed: true, preserveOnTime: ['e1'] });
  assert.equal(cheapest.conditional, true);
  const confirmedActual = optimize(candidate, { allowAssumed: false, preserveOnTime: ['e1'] });
  assert.equal(confirmedActual.conditional, false);
  assert.equal(blockMap(cheapest.blocks).get('p1')?.onTime, true);
  assert.equal(blockMap(confirmedActual.blocks).get('p1')?.onTime, true);

  const result = negotiateOrder(state, proposed);

  assert.equal(result.needed, false, 'the requested deadline is preserved');
  assert.equal(result.conditional, null, 'same deadlines validate on confirmed power');
  assert.ok(result.confirmed);
  assert.equal(result.recommended, result.confirmed);
  assert.equal(result.recommended.scenario, 'confirmed');
  assert.equal(result.recommended.conditional, false);
  assert.deepEqual(result.recommended.deadlines, { p1: 630 });
  assert.equal(result.recommended.items[0].moved, false);
  assert.equal(result.recommended.items[0].alternativeDue, 630);

  const actual = validateAlternative(state, [proposed], result.recommended);
  assert.deepEqual(blockMap(actual.blocks).get('p1')?.status, 'confirmed');
  assert.ok(result.recommended.reasons.some((reason) => /confirmed power alone/i.test(reason)));
  assert.ok(result.recommended.reasons.some((reason) => /keeps its requested/i.test(reason)));
});

test('batch deadlines are relaxed in draft order and jointly validated with existing commitments', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing order', minutes: 20, ready: 540, due: 700 }],
    completed: [],
    energy: makeEnergy(),
  };
  const p1: Job = { id: 'p1', name: 'First batch', minutes: 30, ready: 540, due: 570 };
  const p2: Job = { id: 'p2', name: 'Second batch', minutes: 30, ready: 540, due: 585 };

  // Individually, each proposed order meets its requested deadline alongside existing work.
  const single1 = negotiateOrder(state, p1);
  const single2 = negotiateOrder(state, p2);
  assert.equal(single1.needed, false);
  assert.equal(single1.recommended?.deadlines.p1, 570);
  assert.equal(single2.needed, false);
  assert.equal(single2.recommended?.deadlines.p2, 585);

  const result = negotiateOrder(state, [p1, p2]);
  assert.equal(result.noAlternativeReason, null);
  assert.ok(result.recommended);
  const plan = result.recommended;
  assert.equal(result.needed, true);
  assert.equal(plan.scenario, 'confirmed');
  assert.equal(result.confirmed, plan);
  assert.deepEqual(plan.deadlines, { p1: 570, p2: 600 });
  assert.deepEqual(plan.items.map((item) => item.jobId), ['p1', 'p2']);

  const first = plan.items[0];
  assert.equal(first.requestedDue, 570);
  assert.equal(first.alternativeDue, 570);
  assert.equal(first.moved, false);
  assert.equal(first.completion, 570);

  const second = plan.items[1];
  assert.equal(second.requestedDue, 585);
  assert.equal(second.alternativeDue, 600);
  assert.equal(second.moved, true);
  assert.equal(second.completion, 600);

  assert.equal(plan.delayedExisting.length, 1);
  assert.equal(plan.delayedExisting[0].id, 'e1');
  assert.equal(plan.delayedExisting[0].before, 'on_time');
  assert.equal(plan.delayedExisting[0].after, 'on_time');
  assert.equal(plan.delayedExisting[0].beforeEnd, 560);
  assert.equal(plan.delayedExisting[0].afterEnd, 620);

  const actual = validateAlternative(state, [p1, p2], plan);
  // All proposed orders plus baseline existing commitments are on time together.
  for (const id of ['e1', 'p1', 'p2']) {
    assert.equal(blockMap(actual.blocks).get(id)?.onTime, true, `${id} is on time`);
  }
  assert.equal(actual.blocks.length, 3);
  assert.equal(plan.additionalCost, state.energy.generatorRate * (duration(p1) + duration(p2)));
  assert.equal(plan.additionalGeneratorMinutes, 60);

  assert.ok(
    plan.reasons.some(
      (reason) =>
        reason.includes('"Second batch"') &&
        reason.includes(clock(585)) &&
        reason.includes(clock(600)),
    ),
  );
  assert.ok(
    plan.reasons.some(
      (reason) =>
        reason.includes('"First batch"') && reason.includes(clock(570)) && /keeps its requested/i.test(reason),
    ),
  );
  assert.ok(plan.reasons.some((reason) => reason.includes('"Existing order"') && /finishes later/i.test(reason)));
});

test('cost fields and reasons match actual optimizer deltas for a confirmed alternative', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing urgent', minutes: 40, ready: 540, due: 600 }],
    completed: [],
    energy: makeEnergy(),
  };
  const proposed: Job = { id: 'p', name: 'New flyers', minutes: 30, ready: 540, due: 600 };

  const result = negotiateOrder(state, proposed);
  assert.ok(result.recommended);
  const plan = result.recommended;
  const actual = validateAlternative(state, [proposed], plan);
  const actualExisting = optimize(state, { allowAssumed: false });

  assert.deepEqual(plan.deadlines, { p: 610 });
  assert.equal(plan.existing.cost, actualExisting.cost);
  assert.equal(plan.withAlternative.cost, actual.cost);
  assert.equal(plan.additionalCost, actual.cost - actualExisting.cost);
  assert.equal(plan.additionalCost, state.energy.generatorRate * duration(proposed));
  assert.equal(plan.additionalGeneratorMinutes, duration(proposed));
  assert.equal(plan.additionalGeneratorMinutes, actual.gen - actualExisting.gen);
  assert.deepEqual(plan.delayedExisting, []);
  assert.ok(plan.reasons.some((reason) => reason.includes(formatCost(plan.additionalCost!))));
  assert.ok(
    plan.reasons.some(
      (reason) =>
        reason.includes('"New flyers"') &&
        reason.includes(clock(600)) &&
        reason.includes(clock(610)),
    ),
  );
  assert.ok(
    plan.reasons.some(
      (reason) =>
        /Existing on-time commitments are preserved/i.test(reason) &&
        reason.includes('Existing urgent'),
    ),
  );
});

test('pre-existing late or unscheduled work is never worsened by an accepted alternative', () => {
  const feasibleState: PlannerState = {
    jobs: [
      { id: 'late', name: 'Old overdue', minutes: 20, ready: 500, due: 530 },
      { id: 'ontime', name: 'On-time job', minutes: 20, ready: 540, due: 600 },
      { id: 'unsched', name: 'Too long', minutes: 500, ready: 540, due: 900 },
    ],
    completed: [],
    energy: makeEnergy(),
  };
  const feasibleBaseline = optimize(feasibleState);
  assert.equal(riskStatus(blockMap(feasibleBaseline.blocks), 'late'), 'late');
  assert.equal(riskStatus(blockMap(feasibleBaseline.blocks), 'ontime'), 'on_time');
  assert.equal(riskStatus(blockMap(feasibleBaseline.blocks), 'unsched'), 'unscheduled');

  const small: Job = { id: 'p', name: 'Small add-on', minutes: 15, ready: 540, due: 900 };
  const accepted = negotiateOrder(feasibleState, small);
  assert.equal(accepted.noAlternativeReason, null);
  assert.ok(accepted.recommended);
  assert.equal(accepted.needed, false);
  validateAlternative(feasibleState, [small], accepted.recommended);
  const acceptedActual = optimize(
    candidateState(feasibleState, [small], accepted.recommended.deadlines),
    { preserveOnTime: ['ontime'] },
  );
  const acceptedBlocks = blockMap(acceptedActual.blocks);
  assert.equal(riskStatus(acceptedBlocks, 'late'), 'late');
  assert.equal(riskStatus(acceptedBlocks, 'ontime'), 'on_time');
  assert.equal(riskStatus(acceptedBlocks, 'unsched'), 'unscheduled');

  // In the tight day, scheduling the 30-minute add-on would leave no room for the
  // already-late existing job (it would become unscheduled), so no alternative is offered.
  const tightState: PlannerState = {
    jobs: [
      { id: 'late', name: 'Already late', minutes: 20, ready: 500, due: 530 },
      { id: 'ontime', name: 'On-time job', minutes: 20, ready: 540, due: 560 },
    ],
    completed: [],
    energy: makeEnergy({ workEnd: 600 }),
  };
  const tightBaseline = optimize(tightState);
  assert.equal(riskStatus(blockMap(tightBaseline.blocks), 'late'), 'late');
  assert.equal(riskStatus(blockMap(tightBaseline.blocks), 'ontime'), 'on_time');

  const medium: Job = { id: 'medium', name: 'Medium add-on', minutes: 30, ready: 540, due: 700 };
  const refused = negotiateOrder(tightState, medium);
  assert.equal(refused.recommended, null);
  assert.equal(refused.confirmed, null);
  assert.equal(refused.conditional, null);
  assert.equal(refused.needed, false);
  assert.ok(refused.noAlternativeReason);
  assert.match(refused.noAlternativeReason, /Medium add-on/);
  assert.match(refused.noAlternativeReason, /fits alone/i);
  assert.match(refused.noAlternativeReason, /displacing existing work/i);

  // Confirm the scheduler would have accepted a plan that makes the late job worse.
  const unprotected = optimize({
    ...tightState,
    jobs: [...tightState.jobs, { ...medium, due: 600 }],
    energy: { ...tightState.energy },
  });
  assert.equal(riskStatus(blockMap(unprotected.blocks), 'late'), 'unscheduled');
});

test('pre-existing late work stays scheduled when a new order needs a later deadline', () => {
  const state: PlannerState = {
    jobs: [{ id: 'late', name: 'Late existing', minutes: 30, ready: 500, due: 530 }],
    completed: [],
    energy: makeEnergy(),
  };
  const proposed: Job = { id: 'p', name: 'New order', minutes: 60, ready: 540, due: 560 };
  const baseline = optimize(state);
  assert.equal(riskStatus(blockMap(baseline.blocks), 'late'), 'late');

  const result = negotiateOrder(state, proposed);
  assert.equal(result.noAlternativeReason, null);
  assert.ok(result.recommended);
  const plan = result.recommended;
  assert.equal(plan.scenario, 'confirmed');
  assert.deepEqual(plan.deadlines, { p: 600 });
  assert.equal(plan.items[0].moved, true);
  assert.equal(plan.items[0].completion, 600);

  const actual = validateAlternative(state, [proposed], plan);
  assert.equal(riskStatus(blockMap(actual.blocks), 'late'), 'late');
  assert.ok(plan.reasons.some((reason) => reason.includes('Already late before this order')));
});

test('empty proposals and invalid inputs are rejected like the planner and assessOrder', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing', minutes: 20, ready: 540, due: 700 }],
    completed: [],
    energy: makeEnergy(),
  };

  assert.throws(() => negotiateOrder(state, []), /Add an order to check\./);
  assert.throws(
    () => negotiateOrder(state, { id: 'e1', name: 'Duplicate', minutes: 10, ready: 540, due: 700 }),
    /unique ID/,
  );
  assert.throws(
    () => negotiateOrder(state, { id: 'bad', name: 'Bad', minutes: 0, ready: 540, due: 700 }),
    /valid duration/,
  );
  const full: PlannerState = {
    ...state,
    jobs: Array.from({ length: 8 }, (_, i) => ({
      id: `e${i}`,
      name: `Existing ${i}`,
      minutes: 10,
      ready: 540,
      due: 900,
    })),
  };
  assert.throws(
    () => negotiateOrder(full, { id: 'ninth', name: 'Ninth', minutes: 10, ready: 540, due: 900 }),
    /up to eight pending jobs/,
  );
});

test('negotiation is pure and does not mutate the input state or proposed orders', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing batch', minutes: 20, ready: 540, due: 760 }],
    completed: [],
    energy: makeEnergy({
      generator: false,
      windows: [
        { start: 660, end: 720, status: 'assumed' },
        { start: 720, end: 780, status: 'confirmed' },
      ],
    }),
  };
  const proposed: Job[] = [
    { id: 'p1', name: 'Rush job', minutes: 20, ready: 540, due: 650 },
    { id: 'p2', name: 'Later job', minutes: 15, ready: 540, due: 700 },
  ];
  const stateSnapshot = structuredClone(state);
  const proposedSnapshot = structuredClone(proposed);

  const result = negotiateOrder(state, proposed);

  assert.ok(result.recommended);
  assert.deepEqual(state, stateSnapshot);
  assert.deepEqual(proposed, proposedSnapshot);
});
