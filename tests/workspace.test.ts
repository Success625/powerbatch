import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../lib/planner';
import { costNaira } from '../lib/format';
import {
  createFreshWorkspace,
  createSeed,
  parseStoredWorkspace,
  serializeWorkspace,
  validateWorkspace,
} from '../lib/workspace';
import {
  applyMachineEstimate,
  blankDraft,
  draftFromExtracted,
  missingFieldsOf,
  updateDraftField,
  validateDraftForm,
} from '../lib/drafts';
import { addDaysISO, parseTimeInput, time, todayISOInTimezone } from '../lib/format';
import type { OrderDraft } from '../lib/types';

const DATE = '2026-12-18';

test('sample workspace reproduces the reference figures, printer defaults and validates', () => {
  const state = createSeed(DATE);
  assert.equal(state.version, 3);
  assert.equal(state.operationalDate, DATE);
  assert.equal(state.jobs.length, 3);
  assert.equal(state.energy.workStart, 540);
  assert.equal(state.energy.workEnd, 1020);
  assert.deepEqual(state.printer, { throughputPagesPerHour: 600, setupMinutes: 5 });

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

test('starting fresh for an owner clears sample work but keeps their editable shop settings', () => {
  const seed = createSeed(DATE);
  const fresh = createFreshWorkspace(seed);
  assert.equal(fresh.sample, false);
  assert.equal(fresh.jobs.length, 0);
  assert.equal(fresh.completed.length, 0);
  assert.equal(fresh.businessName, seed.businessName);
  assert.deepEqual(fresh.printer, seed.printer);
  assert.deepEqual(fresh.energy, seed.energy);
  assert.equal(fresh.operationalDate, DATE);
  assert.equal(fresh.events.at(-1)?.type, 'workspace_started');
  assert.doesNotThrow(() => validateWorkspace(fresh));
  const { plan, immediate } = compare(fresh);
  assert.equal(plan.blocks.length, 0);
  assert.equal(plan.total, 0);
  assert.equal(plan.cost, 0);
  assert.equal(immediate.cost, 0);
});

test('workspace persistence round-trips and rejects corrupt, outdated or invalid data', () => {
  const state = createSeed(DATE);
  const raw = serializeWorkspace(state);
  const restored = parseStoredWorkspace(raw);
  assert.deepEqual(restored, state);

  assert.throws(() => parseStoredWorkspace('{not json'), /JSON/i);
  assert.throws(
    () => parseStoredWorkspace(JSON.stringify({ ...state, version: 2 })),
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
    () => parseStoredWorkspace(JSON.stringify({ ...state, printer: { throughputPagesPerHour: 0, setupMinutes: 5 } })),
    /incomplete|unsupported/i,
  );
  assert.throws(
    () => parseStoredWorkspace(JSON.stringify({ ...state, printer: { throughputPagesPerHour: 600, setupMinutes: -1 } })),
    /incomplete|unsupported/i,
  );
  assert.throws(
    () => validateWorkspace({ ...state, jobs: state.jobs.map(() => ({ ...state.jobs[0], id: 'dup' })) }),
  );
});

test('missing pages or duration stays missing and is supplied or estimated by the owner', () => {
  const state = createSeed(DATE);
  const draft: OrderDraft = {
    name: 'Project document',
    customerName: null,
    jobType: 'Printing',
    quantity: 50,
    pagesPerDocument: null,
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

  // Supplying the missing page count derives 5 + 50×4/10 = 25 minutes from machine settings.
  const withPages = updateDraftField(form, 'pagesPerDocument', '4', state.printer);
  assert.equal(withPages.durationMinutes, '25');
  assert.equal(withPages.durationOverridden, false);

  const estimated = validateDraftForm(withPages, state);
  assert.ok(estimated.job);
  assert.equal(estimated.job.name, 'Project document');
  assert.equal(estimated.job.minutes, 25);
  assert.equal(estimated.job.due, 750);
  assert.equal(estimated.job.customer, undefined);
  assert.equal(estimated.job.quantity, 50);
  assert.equal(estimated.job.pagesPerDocument, 4);
  assert.equal(estimated.job.origin, 'ai');

  // A stated duration is preserved as an override, and changing copies does not overwrite it.
  const stated = draftFromExtracted({ ...draft, durationMinutes: 30 }, state);
  assert.equal(stated.durationMinutes, '30');
  assert.equal(stated.durationOverridden, true);
  const moreCopies = updateDraftField({ ...stated, pagesPerDocument: '4' }, 'quantity', '100', state.printer);
  assert.equal(moreCopies.durationMinutes, '30');
  assert.equal(moreCopies.durationOverridden, true);
  assert.equal(validateDraftForm(moreCopies, state).job?.minutes, 30);

  // The owner can switch back to the machine estimate: 5 + 100×4/10 = 45 minutes.
  const resetToEstimate = applyMachineEstimate(moreCopies, state.printer);
  assert.equal(resetToEstimate.durationMinutes, '45');
  assert.equal(resetToEstimate.durationOverridden, false);
  // Once no longer overridden, copies changes recalculate the estimate automatically.
  const fewerCopies = updateDraftField(resetToEstimate, 'quantity', '50', state.printer);
  assert.equal(fewerCopies.durationMinutes, '25');
});

test('editing a manual duration marks it as an override', () => {
  const state = createSeed(DATE);
  const form = { ...blankDraft(state), name: 'Handouts', quantity: '50', pagesPerDocument: '4' };
  const estimated = updateDraftField(form, 'pagesPerDocument', '4', state.printer);
  assert.equal(estimated.durationMinutes, '25');
  const custom = updateDraftField(estimated, 'durationMinutes', '32', state.printer);
  assert.equal(custom.durationMinutes, '32');
  assert.equal(custom.durationOverridden, true);
  // Changing copies keeps the custom override.
  const changed = updateDraftField(custom, 'quantity', '100', state.printer);
  assert.equal(changed.durationMinutes, '32');
  // Typing the estimate value again is treated as using the estimate.
  const matching = updateDraftField(changed, 'durationMinutes', '45', state.printer);
  assert.equal(matching.durationOverridden, false);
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

test('draft validation rejects contradictory or invalid order details and invents no deadline', () => {
  const state = createSeed(DATE);
  const base = {
    ...blankDraft(state),
    name: 'Handouts',
    durationMinutes: '30',
    dueDate: DATE,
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
  assert.ok(badQuantity.errors.some((error) => /Number of copies/i.test(error)));

  const badPages = validateDraftForm(
    { ...base, dueTime: '12:00', quantity: '50', pagesPerDocument: '0' },
    state,
  );
  assert.equal(badPages.job, null);
  assert.ok(badPages.errors.some((error) => /Pages per document/i.test(error)));

  // Manual drafts do not pre-fill a deadline: it remains missing until the owner supplies it.
  const blank = validateDraftForm(blankDraft(state), state);
  assert.equal(blank.job, null);
  assert.deepEqual(blank.missing, ['name', 'duration', 'deadline']);
});

test('time helpers are strict and round-trip cleanly', () => {
  assert.equal(parseTimeInput('09:05'), 545);
  assert.equal(parseTimeInput('25:00'), null);
  assert.equal(parseTimeInput('12:99'), null);
  assert.equal(time(750), '12:30');
});

test('operational date follows West Africa Time across midnight', () => {
  // 22:59 UTC = 23:59 WAT on 18 Dec; one minute later is 00:00 WAT on 19 Dec.
  assert.equal(todayISOInTimezone('Africa/Lagos', new Date('2026-12-18T22:59:00Z')), '2026-12-18');
  assert.equal(todayISOInTimezone('Africa/Lagos', new Date('2026-12-18T23:01:00Z')), '2026-12-19');
  // A fresh sample created for the next day uses that date and stays valid.
  const nextDay = createSeed(todayISOInTimezone('Africa/Lagos', new Date('2026-12-18T23:01:00Z')));
  assert.equal(nextDay.operationalDate, '2026-12-19');
  assert.doesNotThrow(() => validateWorkspace(nextDay));
});
