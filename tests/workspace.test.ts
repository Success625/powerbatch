import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../lib/planner';
import { costNaira } from '../lib/format';
import {
  createSeed,
  parseStoredWorkspace,
  serializeWorkspace,
  validateWorkspace,
} from '../lib/workspace';
import {
  blankDraft,
  draftFromExtracted,
  missingFieldsOf,
  validateDraftForm,
} from '../lib/drafts';
import { addDaysISO, parseTimeInput, time } from '../lib/format';
import type { OrderDraft } from '../lib/types';

const DATE = '2026-12-18';

test('sample workspace reproduces the reference figures and validates', () => {
  const state = createSeed(DATE);
  assert.equal(state.version, 2);
  assert.equal(state.operationalDate, DATE);
  assert.equal(state.jobs.length, 3);
  assert.equal(state.energy.workStart, 540);
  assert.equal(state.energy.workEnd, 1020);

  const { plan, immediate, safe, saving, comparable } = compare(state);
  assert.equal(comparable, true);
  assert.equal(plan.onTime, 3);
  assert.equal(immediate.onTime, 3);
  assert.equal(costNaira(plan.cost), 1200);
  assert.equal(costNaira(immediate.cost), 2700);
  assert.equal(costNaira(safe.cost), 2700);
  assert.equal(costNaira(saving ?? 0), 1500);
  assert.equal(plan.conditional, true);
  assert.doesNotThrow(() => validateWorkspace(state));
});

test('workspace persistence round-trips and rejects corrupt or outdated data', () => {
  const state = createSeed(DATE);
  const raw = serializeWorkspace(state);
  const restored = parseStoredWorkspace(raw);
  assert.deepEqual(restored, state);

  assert.throws(() => parseStoredWorkspace('{not json'), /JSON/i);
  assert.throws(
    () => parseStoredWorkspace(JSON.stringify({ ...state, version: 1 })),
    /version|unsupported|outdated/i,
  );
  assert.throws(
    () => parseStoredWorkspace(JSON.stringify({ ...state, jobs: 'nope' })),
    /incomplete|unsupported/i,
  );
  assert.throws(
    () => parseStoredWorkspace(JSON.stringify({ ...state, energy: { ...state.energy, gridRate: -1 } })),
    /cost|incomplete|unsupported/i,
  );
  assert.throws(
    () => validateWorkspace({ ...state, jobs: state.jobs.map(() => ({ ...state.jobs[0], id: 'dup' })) }),
  );
});

test('missing AI duration stays missing and must be supplied by the owner', () => {
  const state = createSeed(DATE);
  const draft: OrderDraft = {
    name: 'Project document',
    customerName: null,
    jobType: 'Printing',
    quantity: 50,
    durationMinutes: null,
    deadline: { date: DATE, minutes: 750, raw: '12:30 this afternoon' },
    earliestStart: null,
    notes: null,
    missingFields: ['duration'],
    clarification: 'Ask the customer how long the job will take.',
  };
  const form = draftFromExtracted(draft, state);
  assert.deepEqual(missingFieldsOf(form), ['duration']);
  assert.equal(form.dueDate, DATE);
  assert.equal(form.dueTime, '12:30');
  assert.equal(form.readyDate, DATE);
  assert.equal(form.readyTime, '09:00');

  const before = validateDraftForm(form, state);
  assert.equal(before.job, null);
  assert.deepEqual(before.missing, ['duration']);

  const filled = validateDraftForm({ ...form, durationMinutes: '30' }, state);
  assert.ok(filled.job);
  assert.equal(filled.job.name, 'Project document');
  assert.equal(filled.job.minutes, 30);
  assert.equal(filled.job.due, 750);
  assert.equal(filled.job.customer, undefined);
  assert.equal(filled.job.quantity, 50);
  assert.equal(filled.job.origin, 'ai');
});

test('a deadline for tomorrow is not silently turned into today', () => {
  const state = createSeed(DATE);
  const tomorrow = addDaysISO(DATE, 1);
  const form = {
    ...blankDraft(state),
    name: 'Tomorrow banner',
    durationMinutes: '30',
    dueDate: tomorrow,
    dueTime: '10:00',
  };
  const result = validateDraftForm(form, state);
  assert.equal(result.job, null);
  assert.ok(result.errors.some((error) => /outside today’s plan|tomorrow/i.test(error)));
  assert.equal(state.jobs.length, 3, 'validation must not mutate the workspace');
});

test('draft validation rejects contradictory or invalid order details', () => {
  const state = createSeed(DATE);
  const base = {
    ...blankDraft(state),
    name: 'Handouts',
    durationMinutes: '30',
    readyTime: '11:00',
    dueTime: '10:00',
  };
  const reversed = validateDraftForm(base, state);
  assert.equal(reversed.job, null);
  assert.ok(reversed.errors.some((error) => /deadline/i.test(error)));

  const zeroDuration = validateDraftForm({ ...base, dueTime: '12:00', durationMinutes: '0' }, state);
  assert.equal(zeroDuration.job, null);
  assert.ok(zeroDuration.errors.some((error) => /Production time/i.test(error)));

  const badQuantity = validateDraftForm({ ...base, dueTime: '12:00', quantity: '0' }, state);
  assert.equal(badQuantity.job, null);
  assert.ok(badQuantity.errors.some((error) => /Quantity/i.test(error)));

  const blank = validateDraftForm(blankDraft(state), state);
  assert.equal(blank.job, null);
  assert.deepEqual(blank.missing, ['name', 'duration']);
});

test('time helpers are strict and round-trip cleanly', () => {
  assert.equal(parseTimeInput('09:05'), 545);
  assert.equal(parseTimeInput('25:00'), null);
  assert.equal(parseTimeInput('12:99'), null);
  assert.equal(time(750), '12:30');
});
