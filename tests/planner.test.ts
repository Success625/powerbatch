import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessOrder,
  baseline,
  compare,
  complete,
  currentGridEnd,
  duration,
  earliestCompletion,
  gridWentOff,
  optimize,
  summarizePlan,
  updateExpectedGrid,
  validate,
} from '../lib/planner';
import type {
  CompletedJob,
  EnergyConfig,
  Job,
  PlanMetrics,
  PlannerState,
} from '../lib/types';
import { costNaira } from '../lib/format';

function makeEnergy(): EnergyConfig {
  return {
    now: 540,
    workStart: 540,
    workEnd: 1020,
    generator: true,
    generatorRate: 180_000,
    gridRate: 30_000,
    windows: [{ start: 660, end: 720, status: 'assumed' }],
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

function assertValidPlan(state: PlannerState, plan: PlanMetrics): void {
  const energy = state.energy;
  const firstSlot = Math.ceil(energy.now / 5) * 5;
  const seen = new Set<string>();

  for (let i = 0; i < plan.blocks.length; i++) {
    const block = plan.blocks[i];
    const job = state.jobs.find((candidate) => candidate.id === block.id);
    assert.ok(job, `block ${block.id} must belong to a pending job`);
    assert.ok(!seen.has(block.id), `block ${block.id} must appear once`);
    seen.add(block.id);
    assert.ok(Number.isInteger(block.start) && Number.isInteger(block.end));
    assert.ok(block.start % 5 === 0 && block.end % 5 === 0, 'blocks align to five-minute slots');
    assert.ok(block.start >= Math.max(job.ready, energy.now, firstSlot, energy.workStart));
    assert.ok(block.end <= Math.min(energy.workEnd, 1440));
    assert.equal(block.end - block.start, duration(job));
    if (i > 0) assert.ok(plan.blocks[i - 1].end <= block.start, 'no overlapping blocks');
    if (block.source === 'grid') {
      assert.ok(
        energy.windows.some(
          (w) => w.start <= block.start && w.end >= block.end && w.status === block.status,
        ),
        `grid block ${block.id} must be covered by a window of matching status`,
      );
      assert.equal(block.cost, energy.gridRate * (block.end - block.start));
    } else {
      assert.equal(block.source, 'generator');
      assert.equal(energy.generator, true);
      assert.equal(block.status, 'confirmed');
      assert.equal(block.cost, energy.generatorRate * (block.end - block.start));
    }
    assert.equal(block.onTime, block.end <= job.due);
  }

  assert.equal(seen.size, plan.blocks.length);
  assert.equal(new Set(plan.unscheduled.map((job) => job.id)).size, plan.unscheduled.length);
  for (const job of plan.unscheduled) {
    assert.ok(state.jobs.some((candidate) => candidate.id === job.id));
    assert.ok(!seen.has(job.id));
  }
  assert.equal(plan.blocks.length + plan.unscheduled.length, state.jobs.length);

  const plannedOnTime = plan.blocks.filter((block) => block.onTime).length;
  const historyOnTime = state.completed.filter((record) => record.end <= record.due).length;
  const historyCost = state.completed.reduce((sum, record) => sum + record.cost, 0);
  const historyGen = state.completed.reduce(
    (sum, record) => sum + (record.source === 'generator' ? record.end - record.start : 0),
    0,
  );
  const plannedGen = plan.blocks.reduce(
    (sum, block) => sum + (block.source === 'generator' ? block.end - block.start : 0),
    0,
  );
  const tardiness = plan.blocks.reduce(
    (sum, block) => sum + Math.max(0, block.end - block.due),
    0,
  );

  assert.equal(plan.onTime, plannedOnTime + historyOnTime);
  assert.equal(plan.late.length, plan.blocks.length - plannedOnTime);
  assert.ok(plan.late.every((block) => !block.onTime));
  assert.equal(plan.cost, plan.pendingCost + historyCost);
  assert.equal(plan.pendingCost, plan.blocks.reduce((sum, block) => sum + block.cost, 0));
  assert.equal(plan.gen, plannedGen + historyGen);
  assert.equal(plan.total, state.jobs.length + state.completed.length);
  assert.equal(plan.done, state.completed.length);
  assert.equal(plan.conditional, plan.blocks.some((block) => block.status === 'assumed'));
  assert.equal(plan.tardiness, tardiness);
}

const blockSummary = (plan: PlanMetrics) =>
  plan.blocks.map((block) => ({
    id: block.id,
    start: block.start,
    end: block.end,
    source: block.source,
    status: block.status,
  }));

test('sample shop: three deadlines protected while conditional energy cost drops', () => {
  const state = makeSeed();
  const snapshot = structuredClone(state);
  const { plan, immediate, safe, comparable, saving } = compare(state);
  assert.deepEqual(state, snapshot, 'compare must not mutate state');
  assertValidPlan(state, plan);
  assertValidPlan(state, immediate);
  assertValidPlan(state, safe);

  assert.deepEqual(blockSummary(plan), [
    { id: 'a', start: 540, end: 570, source: 'generator', status: 'confirmed' },
    { id: 'b', start: 660, end: 700, source: 'grid', status: 'assumed' },
    { id: 'c', start: 700, end: 720, source: 'grid', status: 'assumed' },
  ]);
  assert.deepEqual(blockSummary(immediate), [
    { id: 'a', start: 540, end: 570, source: 'generator', status: 'confirmed' },
    { id: 'b', start: 570, end: 610, source: 'generator', status: 'confirmed' },
    { id: 'c', start: 610, end: 630, source: 'generator', status: 'confirmed' },
  ]);

  assert.equal(plan.onTime, 3);
  assert.equal(plan.total, 3);
  assert.equal(plan.done, 0);
  assert.equal(plan.late.length, 0);
  assert.equal(plan.unscheduled.length, 0);
  assert.equal(plan.conditional, true);
  assert.equal(plan.gen, 30);
  assert.equal(immediate.gen, 90);

  // Figures are calculated from rates × rounded minutes, not hardcoded.
  const gridMinutes = duration(state.jobs[1]) + duration(state.jobs[2]);
  const genMinutes = duration(state.jobs[0]);
  assert.equal(plan.pendingCost, state.energy.gridRate * gridMinutes + state.energy.generatorRate * genMinutes);
  assert.equal(plan.cost, plan.pendingCost);
  assert.equal(costNaira(plan.cost), 1200);
  assert.equal(immediate.cost, state.energy.generatorRate * (genMinutes + gridMinutes));
  assert.equal(costNaira(immediate.cost), 2700);
  assert.equal(comparable, true);
  assert.ok(saving !== null);
  assert.equal(saving, state.energy.generatorRate * (genMinutes + gridMinutes) - plan.cost);
  assert.equal(costNaira(saving), 1500);
  assert.equal(safe.conditional, false);
  assert.equal(costNaira(safe.cost), 2700);
  assert.equal(safe.gen, 90);

  assert.deepEqual(summarizePlan(plan), {
    onTime: 3,
    total: 3,
    pendingCount: 3,
    scheduledCount: 3,
    lateCount: 0,
    unscheduledCount: 0,
    cost: plan.cost,
    pendingCost: plan.pendingCost,
    genMinutes: 30,
    conditional: true,
  });
});

test('grid failure after completion replans unfinished work and preserves spent energy', () => {
  let state = makeSeed();
  const first = compare(state).plan.blocks[0];
  state = complete(state, first);
  const completedSnapshot = structuredClone(state.completed);
  assert.equal(state.energy.now, 570);
  assert.equal(state.completed.length, 1);

  state = updateExpectedGrid(state, 'unavailable');
  assert.equal(state.energy.now, 660, 'current time advances to the expected window start');
  assert.deepEqual(state.energy.windows, []);
  assert.deepEqual(state.completed, completedSnapshot);

  const { plan, immediate, saving } = compare(state);
  assertValidPlan(state, plan);
  assertValidPlan(state, immediate);
  assert.deepEqual(state.completed, completedSnapshot);
  assert.equal(plan.blocks.length, 2);
  assert.equal(plan.onTime, 3);
  assert.deepEqual(blockSummary(plan), [
    { id: 'b', start: 660, end: 700, source: 'generator', status: 'confirmed' },
    { id: 'c', start: 700, end: 720, source: 'generator', status: 'confirmed' },
  ]);
  assert.equal(plan.cost, 16_200_000);
  assert.equal(costNaira(plan.cost), 2700);
  assert.equal(plan.pendingCost, state.energy.generatorRate * 60);
  assert.equal(plan.gen, 90);
  assert.equal(plan.conditional, false);
  assert.equal(costNaira(immediate.cost), 2700);
  assert.equal(saving, 0);
});

test('confirmed grid window permits completion, but an assumed window does not', () => {
  let state = makeSeed();
  state = complete(state, optimize(state).blocks[0]); // Urgent documents finished at 09:30.
  const afterFirst = optimize(state);
  assert.deepEqual(blockSummary(afterFirst), [
    { id: 'b', start: 660, end: 700, source: 'grid', status: 'assumed' },
    { id: 'c', start: 700, end: 720, source: 'grid', status: 'assumed' },
  ]);
  assert.throws(
    () => complete(state, afterFirst.blocks[0]),
    /Only the next ready, confirmed-power job can be marked finished\./,
  );
  assert.equal(state.jobs.length, 2);
  assert.equal(state.completed.length, 1);
  assert.equal(state.energy.now, 570);

  state = updateExpectedGrid(state, 'confirmed');
  assert.equal(state.energy.now, 660);
  assert.deepEqual(state.energy.windows, [{ start: 660, end: 720, status: 'confirmed' }]);
  assert.throws(() => updateExpectedGrid(state, 'unavailable'), /no future expected grid window/i);

  const plan = optimize(state);
  assert.equal(plan.blocks[0].source, 'grid');
  assert.equal(plan.blocks[0].status, 'confirmed');
  assert.equal(plan.blocks[0].start, 660);
  assert.throws(() => complete(state, plan.blocks[1]), /Only the next ready, confirmed-power job/);

  const completedSnapshot = structuredClone(state.completed);
  state = complete(state, plan.blocks[0]);
  assert.equal(state.completed.length, 2);
  assert.deepEqual(state.completed[0], completedSnapshot[0]);
  const record = state.completed[1];
  assert.equal(record.id, 'b');
  assert.equal(record.start, 660);
  assert.equal(record.end, 700);
  assert.equal(record.source, 'grid');
  assert.equal(record.status, 'confirmed');
  assert.equal(record.onTime, true);
  assert.equal(record.cost, state.energy.gridRate * duration(record));
  assert.equal(state.energy.now, 700);
  assert.doesNotThrow(() => validate(state));
});

test('gridWentOff keeps now, preserves history, removes confirmed grid and replans on generator', () => {
  let state = makeSeed();
  state = complete(state, optimize(state).blocks[0]);
  state = updateExpectedGrid(state, 'confirmed');
  assert.equal(state.energy.now, 660);
  assert.equal(currentGridEnd(state), 720);
  const history = structuredClone(state.completed);

  state = gridWentOff(state);
  assert.equal(state.energy.now, 660);
  assert.deepEqual(state.energy.windows, []);
  assert.deepEqual(state.completed, history);
  assert.equal(currentGridEnd(state), null);

  const { plan, immediate, saving } = compare(state);
  assertValidPlan(state, plan);
  assertValidPlan(state, immediate);
  assert.deepEqual(state.completed, history);
  assert.deepEqual(blockSummary(plan), [
    { id: 'b', start: 660, end: 700, source: 'generator', status: 'confirmed' },
    { id: 'c', start: 700, end: 720, source: 'generator', status: 'confirmed' },
  ]);
  assert.equal(plan.onTime, 3);
  assert.equal(plan.cost, 16_200_000);
  assert.equal(costNaira(plan.cost), 2700);
  assert.equal(plan.gen, 90);
  assert.equal(plan.conditional, false);
  assert.equal(saving, 0);

  assert.throws(() => gridWentOff(makeSeed()), /Grid power is not currently confirmed\./);
  assert.throws(
    () => gridWentOff({ ...makeSeed(), energy: { ...makeSeed().energy, windows: [] } }),
    /Grid power is not currently confirmed\./,
  );

  // An in-progress confirmed window is truncated to now; future and assumed windows stay.
  const ongoing: PlannerState = {
    jobs: [{ id: 'x', name: 'Later job', minutes: 20, ready: 540, due: 800 }],
    completed: [],
    energy: {
      now: 600,
      workStart: 540,
      workEnd: 1020,
      generator: false,
      generatorRate: 180_000,
      gridRate: 30_000,
      windows: [
        { start: 540, end: 660, status: 'confirmed' },
        { start: 660, end: 720, status: 'assumed' },
        { start: 720, end: 780, status: 'confirmed' },
      ],
    },
  };
  assert.equal(currentGridEnd(ongoing), 660);
  const truncated = gridWentOff(ongoing);
  assert.equal(truncated.energy.now, 600);
  assert.deepEqual(truncated.energy.windows, [
    { start: 540, end: 600, status: 'confirmed' },
    { start: 660, end: 720, status: 'assumed' },
    { start: 720, end: 780, status: 'confirmed' },
  ]);
  assert.equal(currentGridEnd(truncated), null);
  assert.equal(ongoing.energy.windows[0].end, 660, 'input state is not mutated');
  assert.doesNotThrow(() => validate(truncated));
});

test('currentGridEnd and earliestCompletion respect release, horizon, windows and power preference', () => {
  const endState = makeSeed();
  endState.energy.now = 575;
  endState.energy.windows = [
    { start: 540, end: 600, status: 'confirmed' },
    { start: 660, end: 720, status: 'assumed' },
  ];
  assert.equal(currentGridEnd(endState), 600);
  endState.energy.now = 600;
  assert.equal(currentGridEnd(endState), null, 'assumed or ended windows do not count');
  endState.energy.now = 540;
  endState.energy.windows = [{ start: 660, end: 720, status: 'confirmed' }];
  assert.equal(currentGridEnd(endState), null, 'a future window does not cover now');

  const base = makeSeed();
  base.energy.windows = [];
  base.energy.generator = true;

  // Release times round up to the next slot; minutes round up to a slot.
  assert.deepEqual(earliestCompletion(base, { id: 'r', name: 'Release', minutes: 11, ready: 552, due: 600 }), {
    start: 555,
    end: 570,
    source: 'generator',
    status: 'confirmed',
    conditional: false,
    onTime: true,
  });
  // Late finish is reported honestly.
  assert.deepEqual(earliestCompletion(base, { id: 'l', name: 'Late', minutes: 30, ready: 540, due: 550 }), {
    start: 540,
    end: 570,
    source: 'generator',
    status: 'confirmed',
    conditional: false,
    onTime: false,
  });

  // At the same start: confirmed grid beats generator, generator beats assumed grid.
  const gridFirst = makeSeed();
  gridFirst.energy.windows = [{ start: 660, end: 720, status: 'confirmed' }];
  assert.deepEqual(earliestCompletion(gridFirst, { id: 'g', name: 'Window', minutes: 20, ready: 660, due: 700 }), {
    start: 660,
    end: 680,
    source: 'grid',
    status: 'confirmed',
    conditional: false,
    onTime: true,
  });
  const genOverAssumed = makeSeed();
  genOverAssumed.energy.now = 660;
  genOverAssumed.energy.windows = [{ start: 660, end: 720, status: 'assumed' }];
  assert.deepEqual(
    earliestCompletion(genOverAssumed, { id: 'ga', name: 'Now', minutes: 20, ready: 660, due: 700 }),
    {
      start: 660,
      end: 680,
      source: 'generator',
      status: 'confirmed',
      conditional: false,
      onTime: true,
    },
  );

  // A grid window must cover the whole non-preemptive job.
  const narrow = makeSeed();
  narrow.energy.generator = false;
  narrow.energy.windows = [{ start: 660, end: 680, status: 'confirmed' }];
  assert.equal(
    earliestCompletion(narrow, { id: 'long', name: 'Long', minutes: 40, ready: 540, due: 720 }),
    null,
  );
  assert.deepEqual(earliestCompletion(narrow, { id: 'short', name: 'Short', minutes: 15, ready: 540, due: 690 }), {
    start: 660,
    end: 675,
    source: 'grid',
    status: 'confirmed',
    conditional: false,
    onTime: true,
  });

  // Assumed windows are conditional and excluded when allowAssumed is false.
  const assumedOnly = makeSeed();
  assumedOnly.energy.generator = false;
  assumedOnly.energy.windows = [{ start: 660, end: 720, status: 'assumed' }];
  const conditionalJob: Job = { id: 'cond', name: 'Conditional', minutes: 20, ready: 540, due: 700 };
  assert.deepEqual(earliestCompletion(assumedOnly, conditionalJob), {
    start: 660,
    end: 680,
    source: 'grid',
    status: 'assumed',
    conditional: true,
    onTime: true,
  });
  assert.equal(earliestCompletion(assumedOnly, conditionalJob, { allowAssumed: false }), null);

  // Work must finish within workEnd.
  const horizon = makeSeed();
  horizon.energy.now = 1000;
  horizon.energy.windows = [];
  assert.equal(
    earliestCompletion(horizon, { id: 'h', name: 'Too late', minutes: 30, ready: 540, due: 1020 }),
    null,
  );
});

test('when there is no power, unmet jobs are visible rather than falsely on time', () => {
  const state = makeSeed();
  state.energy.generator = false;
  state.energy.windows = [];
  const { plan, immediate, safe, comparable, saving } = compare(state);
  assertValidPlan(state, plan);
  assertValidPlan(state, immediate);
  assert.equal(plan.blocks.length, 0);
  assert.equal(plan.unscheduled.length, 3);
  assert.equal(plan.onTime, 0);
  assert.equal(plan.total, 3);
  assert.equal(plan.done, 0);
  assert.equal(plan.cost, 0);
  assert.equal(plan.pendingCost, 0);
  assert.equal(plan.gen, 0);
  assert.equal(plan.conditional, false);
  assert.equal(immediate.blocks.length, 0);
  assert.equal(safe.blocks.length, 0);
  assert.equal(comparable, true);
  assert.equal(saving, 0);
  assert.deepEqual(summarizePlan(plan), {
    onTime: 0,
    total: 3,
    pendingCount: 3,
    scheduledCount: 0,
    lateCount: 0,
    unscheduledCount: 3,
    cost: 0,
    pendingCost: 0,
    genMinutes: 0,
    conditional: false,
  });
});

test('a new urgent order and release times never create overlapping work or invented delivery', () => {
  const state = makeSeed();
  state.jobs.push({ id: 'd', name: 'Urgent forms', minutes: 45, ready: 550, due: 580 });
  const { plan } = compare(state);
  assertValidPlan(state, plan);
  const urgent = plan.blocks.find((block) => block.id === 'd');
  assert.ok(!urgent || !urgent.onTime);
  assert.ok(plan.onTime < 4);
  assert.equal(plan.total, 4);
  assert.equal(plan.blocks.length + plan.unscheduled.length, 4);
});

test('costlier grid falls back to generator for an equivalent on-time plan', () => {
  const state = makeSeed();
  state.energy.gridRate = 400_000;
  const { plan, immediate } = compare(state);
  assertValidPlan(state, plan);
  assertValidPlan(state, immediate);
  assert.equal(plan.onTime, 3);
  assert.equal(plan.cost, 16_200_000);
  assert.equal(costNaira(plan.cost), 2700);
  assert.equal(plan.cost, immediate.cost);
  assert.ok(plan.blocks.every((block) => block.source === 'generator'));
  assert.equal(plan.conditional, false);
});

test('short grid window cannot power a longer contiguous job, and an impossible deadline is flagged', () => {
  const state = makeSeed();
  state.energy.generator = false;
  state.energy.windows = [{ start: 660, end: 680, status: 'confirmed' }];
  state.jobs = [
    { id: 'x', name: 'Long job', minutes: 40, ready: 540, due: 690 },
    { id: 'y', name: 'Overdue job', minutes: 15, ready: 540, due: 620 },
  ];
  const plan = optimize(state);
  assertValidPlan(state, plan);
  assert.deepEqual(plan.unscheduled.map((job) => job.id), ['x']);
  assert.equal(plan.onTime, 0);
  assert.equal(plan.late.length, 1);
  assert.equal(plan.late[0].id, 'y');
  assert.equal(plan.late[0].start, 660);
  assert.equal(plan.late[0].end, 675);
  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].source, 'grid');
  assert.equal(plan.blocks[0].status, 'confirmed');
  assert.equal(plan.conditional, false);
});

test('reject invalid job, power, window and completed inputs while retaining valid overdue work', () => {
  const badMinutes = makeSeed();
  badMinutes.jobs[0].minutes = 0;
  assert.throws(() => validate(badMinutes), /valid duration/);

  const badRate = makeSeed();
  badRate.energy.gridRate = -1;
  assert.throws(() => validate(badRate), /Enter valid, non-negative hourly energy costs\./);

  const badWindow = makeSeed();
  badWindow.energy.workEnd = 1261; // 721-minute working day
  assert.throws(() => validate(badWindow), /working day of up to 12 hours/);

  const badNow = makeSeed();
  badNow.energy.now = 530;
  assert.throws(() => validate(badNow), /Current time must be a valid time/);

  const overlapping = makeSeed();
  overlapping.energy.windows = [
    { start: 660, end: 720, status: 'confirmed' },
    { start: 700, end: 760, status: 'assumed' },
  ];
  assert.throws(() => validate(overlapping), /Grid windows must have valid, non-overlapping times\./);

  const badGenerator = makeSeed();
  (badGenerator.energy as unknown as { generator: unknown }).generator = 'yes';
  assert.throws(() => validate(badGenerator), /Check the power settings\./);

  const tooMany = makeSeed();
  for (let i = 0; i < 6; i++) {
    tooMany.jobs.push({ id: `extra-${i}`, name: `Extra ${i}`, minutes: 10, ready: 540, due: 600 });
  }
  assert.equal(tooMany.jobs.length, 9);
  assert.throws(() => validate(tooMany), {
    message: 'This version supports up to eight pending jobs. Finish or remove one before adding another.',
  });

  const duplicate = makeSeed();
  duplicate.jobs[1].id = 'a';
  assert.throws(() => validate(duplicate), /unique ID/);

  const badMetadata = makeSeed();
  badMetadata.jobs[0].quantity = 0;
  assert.throws(() => validate(badMetadata), /optional order details/);
  badMetadata.jobs[0].quantity = 10;
  badMetadata.jobs[0].customer = 'x'.repeat(101);
  assert.throws(() => validate(badMetadata), /optional order details/);
  badMetadata.jobs[0].customer = 'Customer';
  badMetadata.jobs[0].origin = 'robot' as unknown as Job['origin'];
  assert.throws(() => validate(badMetadata), /optional order details/);

  const withCompleted = makeSeed();
  withCompleted.energy.now = 630;
  const done: CompletedJob = {
    id: 'done',
    name: 'Finished job',
    minutes: 20,
    ready: 540,
    due: 570,
    start: 540,
    end: 560,
    source: 'grid',
    status: 'confirmed',
    cost: 30_000 * 20,
    onTime: true,
  };
  withCompleted.completed = [done];
  assert.doesNotThrow(() => validate(withCompleted));
  withCompleted.completed = [{ ...done, status: 'assumed' }];
  assert.throws(() => validate(withCompleted), /Completed work must be a confirmed record/);
  withCompleted.completed = [{ ...done, onTime: 'yes' as unknown as boolean }];
  assert.throws(() => validate(withCompleted), /Completed work must be a confirmed record/);
  withCompleted.completed = [{ ...done, end: 700 }];
  assert.throws(() => validate(withCompleted), /Completed work must be a confirmed record/);
  withCompleted.completed = [{ ...done, id: 'a' }];
  assert.throws(() => validate(withCompleted), /unique ID/);

  const overdue = makeSeed();
  overdue.energy.now = 630;
  assert.doesNotThrow(() => validate(overdue));
  const plan = optimize(overdue);
  assertValidPlan(overdue, plan);
  assert.equal(plan.onTime, 2);

  // Assess-order validation uses the same rules plus the pending-job cap.
  const checkState = makeSeed();
  assert.throws(() => assessOrder(checkState, []), /Add an order to check\./);
  assert.throws(
    () => assessOrder(checkState, { id: 'a', name: 'Duplicate', minutes: 10, ready: 540, due: 700 }),
    /unique ID/,
  );
  assert.throws(
    () => assessOrder(checkState, { id: 'bad', name: 'Bad', minutes: 0, ready: 540, due: 700 }),
    /valid duration/,
  );
  assert.throws(
    () => assessOrder(checkState, { id: 'bad-due', name: 'Bad due', minutes: 10, ready: 700, due: 600 }),
    /valid duration/,
  );
  const full = makeSeed();
  for (let i = 0; i < 5; i++) {
    full.jobs.push({ id: `extra-${i}`, name: `Extra ${i}`, minutes: 10, ready: 540, due: 900 });
  }
  assert.equal(full.jobs.length, 8);
  assert.throws(
    () => assessOrder(full, { id: 'ninth', name: 'Ninth', minutes: 10, ready: 540, due: 900 }),
    {
      message: 'This version supports up to eight pending jobs. Finish or remove one before adding another.',
    },
  );
  assert.throws(
    () =>
      assessOrder(checkState, [
        { id: 'dup', name: 'One', minutes: 10, ready: 540, due: 900 },
        { id: 'dup', name: 'Two', minutes: 10, ready: 540, due: 900 },
      ]),
    /unique ID/,
  );
});

test('duration rounds to five-minute slots and completion only advances valid confirmed next work', () => {
  assert.equal(duration({ minutes: 1 }), 5);
  assert.equal(duration({ minutes: 5 }), 5);
  assert.equal(duration({ minutes: 17 }), 20);
  assert.equal(duration({ minutes: 720 }), 720);

  const state = makeSeed();
  const snapshot = structuredClone(state);
  const plan = optimize(state);
  assert.deepEqual(state, snapshot, 'optimize must not mutate state');

  assert.throws(
    () => complete(state, plan.blocks[1]),
    /Only the next ready, confirmed-power job can be marked finished\./,
  );
  assert.throws(
    () => complete(state, { ...plan.blocks[0], source: 'grid' }),
    /Only the next ready, confirmed-power job/,
  );
  assert.throws(
    () => complete(state, { ...plan.blocks[0], status: 'assumed' }),
    /Only the next ready, confirmed-power job/,
  );

  const next = complete(state, plan.blocks[0]);
  assert.deepEqual(state, snapshot, 'complete must not mutate the previous state');
  assert.equal(next.jobs.length, 2);
  assert.deepEqual(next.jobs.map((job) => job.id), ['b', 'c']);
  assert.equal(next.completed.length, 1);
  const record = next.completed[0];
  assert.equal(record.id, 'a');
  assert.equal(record.name, 'Urgent documents');
  assert.equal(record.minutes, 30);
  assert.equal(record.ready, 540);
  assert.equal(record.due, 600);
  assert.equal(record.start, 540);
  assert.equal(record.end, 570);
  assert.equal(record.source, 'generator');
  assert.equal(record.status, 'confirmed');
  assert.equal(record.cost, state.energy.generatorRate * duration(record));
  assert.equal(record.onTime, true);
  assert.equal(next.energy.now, 570);
  assert.notEqual(next.energy, state.energy);
  assert.notEqual(next.completed, state.completed);
  assert.notEqual(next.jobs, state.jobs);
  assert.doesNotThrow(() => validate(next));
});

test('assessOrder accepts one confirmed-feasible order without harming existing work', () => {
  const state = makeSeed();
  state.energy.windows = [{ start: 660, end: 720, status: 'confirmed' }];
  const proposed: Job = { id: 'd', name: 'Flyers', minutes: 15, ready: 540, due: 630 };
  const assessment = assessOrder(state, proposed);

  assert.equal(assessment.outcome, 'accept');
  assert.equal(assessment.headline, 'Yes — this order fits today.');
  assert.ok(assessment.explanation.includes('Flyers'));
  assert.equal(assessment.dependsOnAssumed, false);
  assert.equal(assessment.existingConditional, false);
  assert.deepEqual(assessment.newlyAtRisk, []);
  assert.deepEqual(assessment.worsenedExisting, []);
  assert.deepEqual(assessment.delayedExisting, []);
  assert.deepEqual(assessment.existingIssues, { late: [], unscheduled: [] });
  assert.equal(assessment.items.length, 1);
  const item = assessment.items[0];
  assert.equal(item.jobId, 'd');
  assert.equal(item.name, 'Flyers');
  assert.equal(item.scheduled, true);
  assert.equal(item.onTime, true);
  assert.equal(item.conditional, false);
  assert.ok(item.block);
  assert.equal(item.block.id, 'd');
  assert.ok(item.earliest);
  assert.equal(item.earliest.onTime, true);
  assert.equal(item.earliest.source, 'generator');
  assert.equal(item.earliest.start, 540);

  const existingActual = optimize(state);
  const withState: PlannerState = { ...state, jobs: [...state.jobs, proposed] };
  const withActual = optimize(withState);
  assertValidPlan(withState, withActual);

  assert.deepEqual(assessment.existing, summarizePlan(existingActual));
  assert.equal(assessment.existing.onTime, 3);
  assert.equal(assessment.existing.total, 3);
  assert.equal(assessment.existing.pendingCount, 3);
  assert.equal(assessment.existing.scheduledCount, 3);
  assert.equal(assessment.existing.lateCount, 0);
  assert.equal(assessment.existing.unscheduledCount, 0);
  assert.deepEqual(assessment.withOrder, summarizePlan(withActual));
  assert.equal(assessment.withOrder.total, 4);
  assert.equal(assessment.withOrder.onTime, 4);
  assert.equal(assessment.withOrder.pendingCount, 4);
  assert.equal(assessment.withOrder.scheduledCount, 4);
  assert.equal(assessment.withOrder.conditional, false);
  assert.equal(assessment.safeWithOrder.onTime, 4);

  const expectedExtra = state.energy.generatorRate * duration(proposed); // 15 min × ₦1,800/h
  assert.ok(assessment.additionalCost !== null);
  assert.ok(assessment.safeAdditionalCost !== null);
  assert.equal(assessment.additionalCost, withActual.cost - existingActual.cost);
  assert.equal(assessment.additionalCost, expectedExtra);
  assert.equal(assessment.safeAdditionalCost, expectedExtra);
  assert.equal(
    assessment.safeAdditionalCost,
    assessment.safeWithOrder.cost - assessment.existingSafe.cost,
  );
  assert.ok(assessment.reasons.some((reason) => reason.includes('Flyers')));
  assert.ok(assessment.reasons.some((reason) => reason.includes('confirmed power')));
});

test('assessOrder returns accept_conditional when only an expected grid window makes the order fit', () => {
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
  assert.equal(assessment.headline, 'Yes, if the expected grid window arrives.');
  assert.equal(assessment.dependsOnAssumed, true);
  assert.equal(assessment.existingConditional, true);

  assert.equal(assessment.existing.onTime, 1);
  assert.equal(assessment.existing.conditional, true);
  assert.equal(assessment.existingSafe.onTime, 0);
  assert.equal(assessment.existingSafe.scheduledCount, 0);
  assert.equal(assessment.existingSafe.unscheduledCount, 1);
  assert.equal(assessment.withOrder.onTime, 2);
  assert.equal(assessment.withOrder.scheduledCount, 2);
  assert.equal(assessment.withOrder.conditional, true);
  assert.equal(assessment.safeWithOrder.onTime, 0);
  assert.equal(assessment.safeWithOrder.scheduledCount, 0);
  assert.equal(assessment.safeWithOrder.unscheduledCount, 2);

  assert.equal(assessment.items.length, 1);
  const item = assessment.items[0];
  assert.equal(item.jobId, 'p1');
  assert.equal(item.scheduled, true);
  assert.equal(item.onTime, true);
  assert.equal(item.conditional, true);
  assert.ok(item.block);
  assert.equal(item.block.source, 'grid');
  assert.equal(item.block.status, 'assumed');
  assert.equal(item.block.start, 680);
  assert.equal(item.earliest?.conditional, true);

  assert.equal(assessment.additionalCost, state.energy.gridRate * duration(proposed));
  assert.equal(assessment.additionalCost, 600_000);
  assert.equal(assessment.safeAdditionalCost, null);
  assert.ok(assessment.reasons.some((reason) => /expected grid window/i.test(reason)));
  assert.ok(
    assessment.reasons.some(
      (reason) => reason.includes('New flyers') && /confirmed power/i.test(reason),
    ),
  );
  assert.doesNotThrow(() => validate({ ...state, jobs: [...state.jobs, proposed] }));
});

test('assessOrder asks for review when a new on-time order pushes existing work late', () => {
  const state: PlannerState = {
    jobs: [{ id: 'e1', name: 'Existing urgent', minutes: 30, ready: 540, due: 600 }],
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
  const existingPlan = optimize(state);
  assert.equal(existingPlan.blocks.length, 1);
  assert.equal(existingPlan.blocks[0].id, 'e1');
  assert.equal(existingPlan.blocks[0].onTime, true);
  assert.equal(existingPlan.blocks[0].end, 570);

  const proposed: Job = { id: 'p', name: 'Rush job', minutes: 45, ready: 540, due: 585 };
  const assessment = assessOrder(state, proposed);

  assert.equal(assessment.outcome, 'review');
  assert.equal(assessment.headline, 'Needs your review before you accept.');
  assert.ok(assessment.explanation.includes('Existing urgent'));
  assert.equal(assessment.items.length, 1);
  assert.equal(assessment.items[0].scheduled, true);
  assert.equal(assessment.items[0].onTime, true);
  assert.equal(assessment.items[0].conditional, false);
  assert.ok(assessment.items[0].block);
  assert.equal(assessment.items[0].block.end, 585);

  assert.deepEqual(assessment.newlyAtRisk.map((change) => change.id), ['e1']);
  assert.deepEqual(assessment.worsenedExisting.map((change) => change.id), ['e1']);
  assert.deepEqual(assessment.delayedExisting, []);
  const change = assessment.newlyAtRisk[0];
  assert.equal(change.name, 'Existing urgent');
  assert.equal(change.before, 'on_time');
  assert.equal(change.after, 'late');
  assert.equal(change.beforeEnd, 570);
  assert.equal(change.afterEnd, 615);
  assert.ok(
    assessment.reasons.some(
      (reason) =>
        reason.includes('Existing urgent') && reason.includes('on time') && reason.includes('late'),
    ),
  );

  const withState: PlannerState = { ...state, jobs: [...state.jobs, proposed] };
  const withActual = optimize(withState);
  assertValidPlan(withState, withActual);
  assert.equal(withActual.blocks.find((block) => block.id === 'p')?.onTime, true);
  assert.equal(withActual.blocks.find((block) => block.id === 'e1')?.onTime, false);
  assert.deepEqual(assessment.withOrder, summarizePlan(withActual));

  const expectedExtra = state.energy.generatorRate * duration(proposed);
  assert.equal(assessment.additionalCost, withActual.cost - existingPlan.cost);
  assert.equal(assessment.additionalCost, expectedExtra);
  assert.equal(assessment.safeAdditionalCost, expectedExtra);
  assert.equal(assessment.dependsOnAssumed, false);
});

test('assessOrder reports cannot_meet with earliest finish when a single deadline is impossible', () => {
  const state = makeSeed();
  state.energy.windows = [];
  const proposed: Job = { id: 'p', name: 'Tiny deadline', minutes: 30, ready: 540, due: 550 };
  const assessment = assessOrder(state, proposed);

  assert.equal(assessment.outcome, 'cannot_meet');
  assert.equal(assessment.headline, "No — this can't meet the requested deadline.");
  assert.equal(assessment.dependsOnAssumed, false);
  assert.equal(assessment.items.length, 1);
  const item = assessment.items[0];
  assert.equal(item.jobId, 'p');
  assert.equal(item.onTime, false);
  assert.ok(item.block === null || !item.block.onTime);
  assert.deepEqual(item.earliest, {
    start: 540,
    end: 570,
    source: 'generator',
    status: 'confirmed',
    conditional: false,
    onTime: false,
  });
  assert.ok(
    assessment.reasons.includes(
      'Earliest finish for "Tiny deadline" is 9:30 am, after the 9:10 am deadline.',
    ),
  );

  // The proposed job is scheduled late here (not silently dropped), so cost fields are numbers.
  assert.equal(item.scheduled, true);
  assert.ok(item.block);
  assert.equal(item.block.start, 540);
  assert.equal(item.block.end, 570);
  assert.equal(item.block.onTime, false);

  const existingActual = optimize(state);
  const withState: PlannerState = { ...state, jobs: [...state.jobs, proposed] };
  const withActual = optimize(withState);
  assertValidPlan(withState, withActual);
  assert.deepEqual(assessment.withOrder, summarizePlan(withActual));
  const expectedExtra = state.energy.generatorRate * duration(proposed);
  assert.equal(assessment.additionalCost, withActual.cost - existingActual.cost);
  assert.equal(assessment.additionalCost, expectedExtra);
  assert.equal(assessment.safeAdditionalCost, expectedExtra);
});

test('assessOrder checks cumulative batches: two individually feasible orders cannot both meet deadlines', () => {
  const empty: PlannerState = {
    jobs: [],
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
  const p1: Job = { id: 'p1', name: 'First batch', minutes: 30, ready: 540, due: 570 };
  const p2: Job = { id: 'p2', name: 'Second batch', minutes: 30, ready: 540, due: 585 };

  const single1 = assessOrder(empty, p1);
  const single2 = assessOrder(empty, p2);
  assert.equal(single1.outcome, 'accept');
  assert.equal(single2.outcome, 'accept');
  assert.equal(single1.items[0].onTime, true);
  assert.equal(single2.items[0].onTime, true);

  const combined = assessOrder(empty, [p1, p2]);
  assert.equal(combined.outcome, 'cannot_meet');
  assert.equal(combined.headline, "No — these orders can't meet their requested deadlines.");
  assert.equal(combined.items.length, 2, 'no proposal is silently dropped');
  assert.deepEqual(combined.items.map((item) => item.jobId), ['p1', 'p2']);
  const byId = new Map(combined.items.map((item) => [item.jobId, item]));
  assert.equal(byId.get('p1')?.scheduled, true);
  assert.equal(byId.get('p1')?.onTime, true);
  assert.equal(byId.get('p2')?.onTime, false);
  assert.ok(byId.get('p2')?.block === null || byId.get('p2')?.block?.onTime === false);
  assert.equal(byId.get('p2')?.earliest?.onTime, true, 'second order fits on its own');
  assert.ok(combined.explanation.includes('1 of 2'));
  assert.ok(
    combined.reasons.some((reason) =>
      reason.includes('1 of 2 proposed orders can meet their deadlines'),
    ),
  );
  assert.ok(combined.reasons.some((reason) => reason.includes('Second batch') && reason.includes('deadline')));
  assert.deepEqual(combined.existingIssues, { late: [], unscheduled: [] });

  assert.equal(combined.withOrder.total, 2);
  assert.equal(combined.withOrder.onTime, 1);
  assert.equal(combined.withOrder.pendingCount, 2);
  assert.equal(combined.withOrder.scheduledCount, 2);
  assert.equal(combined.withOrder.lateCount, 1);
  assert.equal(combined.withOrder.unscheduledCount, 0);

  const withState: PlannerState = { ...empty, jobs: [p1, p2] };
  const withActual = optimize(withState);
  assertValidPlan(withState, withActual);
  assert.deepEqual(combined.withOrder, summarizePlan(withActual));
  const expectedExtra = empty.energy.generatorRate * (duration(p1) + duration(p2));
  assert.equal(combined.additionalCost, withActual.cost - optimize(empty).cost);
  assert.equal(combined.additionalCost, expectedExtra);
  assert.equal(combined.safeAdditionalCost, expectedExtra);
  assert.equal(combined.dependsOnAssumed, false);
});

test('assessOrder reports pre-existing late and unscheduled jobs without blaming the new order', () => {
  const state: PlannerState = {
    jobs: [
      { id: 'late', name: 'Old overdue', minutes: 20, ready: 500, due: 530 },
      { id: 'unsched', name: 'Too long', minutes: 500, ready: 540, due: 600 },
      { id: 'g', name: 'On-time job', minutes: 20, ready: 540, due: 600 },
    ],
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
  const existingActual = optimize(state);
  assertValidPlan(state, existingActual);
  assert.deepEqual(existingActual.late.map((block) => block.name), ['Old overdue']);
  assert.deepEqual(existingActual.unscheduled.map((job) => job.name), ['Too long']);
  assert.equal(existingActual.onTime, 1);
  assert.equal(existingActual.blocks.find((block) => block.id === 'g')?.onTime, true);

  const proposed: Job = { id: 'p', name: 'Small flyer', minutes: 15, ready: 540, due: 900 };
  const assessment = assessOrder(state, proposed);

  assert.equal(assessment.outcome, 'accept');
  assert.equal(assessment.headline, 'Yes — this order fits today.');
  assert.deepEqual(assessment.existingIssues, {
    late: ['Old overdue'],
    unscheduled: ['Too long'],
  });
  assert.deepEqual(assessment.newlyAtRisk, []);
  assert.deepEqual(assessment.worsenedExisting, []);
  assert.deepEqual(assessment.delayedExisting, []);
  assert.equal(assessment.items.length, 1);
  assert.equal(assessment.items[0].jobId, 'p');
  assert.equal(assessment.items[0].scheduled, true);
  assert.equal(assessment.items[0].onTime, true);
  assert.ok(
    assessment.reasons.some((reason) => reason.includes('Already late before this order: "Old overdue".')),
  );
  assert.ok(
    assessment.reasons.some(
      (reason) => reason.includes('Already unscheduled before this order: "Too long".'),
    ),
  );

  const withState: PlannerState = { ...state, jobs: [...state.jobs, proposed] };
  const withActual = optimize(withState);
  assertValidPlan(withState, withActual);
  assert.deepEqual(assessment.withOrder, summarizePlan(withActual));
  assert.equal(assessment.withOrder.total, 4);
  assert.equal(assessment.withOrder.onTime, 2);
  assert.equal(assessment.additionalCost, withActual.cost - existingActual.cost);
});

test('optimize can withhold generator power until a slot and protect named existing commitments', () => {
  const noWindows: PlannerState = {
    jobs: [
      { id: 'a', name: 'Urgent', minutes: 30, ready: 540, due: 600 },
      { id: 'b', name: 'Handouts', minutes: 40, ready: 540, due: 750 },
    ],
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

  const always = optimize(noWindows);
  assert.ok(always.blocks.every((block) => block.onTime));
  assert.equal(always.blocks[0].start, 540);

  const from930 = optimize(noWindows, { generatorFrom: 570 });
  assert.ok(from930.blocks.every((block) => block.onTime), 'starting the generator at 9:30 still protects both deadlines');
  assert.ok(from930.blocks.every((block) => block.start >= 570));
  assert.equal(from930.blocks[0].start, 570);
  assert.equal(from930.onTime, 2);

  const from935 = optimize(noWindows, { generatorFrom: 575 });
  assert.ok(from935.late.length > 0, 'five minutes beyond the latest safe slot breaks a commitment');
  assert.ok(from935.blocks.every((block) => block.start >= 575));

  const noGenerator = optimize(noWindows, { allowGenerator: false });
  assert.equal(noGenerator.blocks.length, 0);
  assert.equal(noGenerator.unscheduled.length, 2);

  // The ordinary optimizer trades the earlier existing deadline for the new order.
  const conflict: PlannerState = {
    jobs: [
      { id: 'existing', name: 'Existing urgent', minutes: 30, ready: 540, due: 600 },
      { id: 'proposal', name: 'New rush', minutes: 45, ready: 540, due: 585 },
    ],
    completed: [],
    energy: { ...noWindows.energy },
  };
  const unprotected = optimize(conflict);
  assert.equal(unprotected.blocks.find((block) => block.id === 'proposal')?.onTime, true);
  assert.equal(unprotected.blocks.find((block) => block.id === 'existing')?.onTime, false);

  const protectedPlan = optimize(conflict, { preserveOnTime: ['existing'] });
  const existingBlock = protectedPlan.blocks.find((block) => block.id === 'existing');
  const proposalBlock = protectedPlan.blocks.find((block) => block.id === 'proposal');
  assert.ok(existingBlock && proposalBlock);
  assert.equal(existingBlock.onTime, true, 'named commitment stays on time');
  assert.equal(existingBlock.start, 540);
  assert.equal(existingBlock.end, 570);
  assert.equal(proposalBlock.onTime, false, 'the new order absorbs the delay instead');
  assert.equal(proposalBlock.start, 570);
  assert.equal(proposalBlock.end, 615);
});

test('baseline is deterministic on equal deadlines and stable for id ties', () => {
  const state: PlannerState = {
    jobs: [
      { id: 'z', name: 'Z job', minutes: 10, ready: 540, due: 600 },
      { id: 'y', name: 'Y job', minutes: 10, ready: 540, due: 600 },
      { id: 'x', name: 'X job', minutes: 10, ready: 540, due: 600 },
    ],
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
  const first = baseline(state);
  const second = baseline(state);
  assertValidPlan(state, first);
  assert.deepEqual(first, second);
  assert.deepEqual(first.blocks.map((block) => block.id), ['x', 'y', 'z']);
});
