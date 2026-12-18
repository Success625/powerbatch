import test from 'node:test';
import assert from 'node:assert/strict';
import { assessOrder } from '../lib/planner';
import { adoptDeadlines, blankDraft, validateDraftForm, type DraftFormValue } from '../lib/drafts';
import type { WorkspaceState } from '../lib/types';

const DATE = '2026-12-18';

function workspace(jobs: WorkspaceState['jobs']): WorkspaceState {
  return {
    version: 3,
    sample: false,
    businessName: 'Test shop',
    operationalDate: DATE,
    timezone: 'Africa/Lagos',
    printer: { throughputPagesPerHour: 600, setupMinutes: 5 },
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
    events: [],
  };
}

test('adopting suggested deadlines edits only draft forms and reassessment then accepts', () => {
  const state = workspace([
    { id: 'e1', name: 'Existing urgent', minutes: 30, ready: 540, due: 600 },
  ]);
  const draft: DraftFormValue = {
    ...blankDraft(state),
    name: 'Rush job',
    durationMinutes: '45',
    durationOverridden: true,
    dueDate: DATE,
    dueTime: '09:45',
  };
  const before = validateDraftForm(draft, state);
  assert.ok(before.job);
  assert.equal(assessOrder(state, before.job).outcome, 'review');

  const adopted = adoptDeadlines([draft], { [draft.key]: 615 }, state.operationalDate);
  assert.notEqual(adopted, null);
  assert.equal(adopted[0].dueTime, '10:15');
  assert.equal(adopted[0].dueDate, DATE);
  assert.equal(adopted[0].durationMinutes, '45', 'other draft fields are untouched');
  assert.equal(draft.dueTime, '09:45', 'input forms are not mutated');

  const after = validateDraftForm(adopted[0], state);
  assert.ok(after.job);
  assert.equal(after.job.due, 615);
  const reassessed = assessOrder(state, after.job);
  assert.equal(reassessed.outcome, 'accept');
  assert.equal(state.jobs[0].due, 600, 'existing order deadlines are never silently changed');
  assert.equal(reassessed.worsenedExisting.length, 0);
});

test('batch deadline adoption updates each matched draft and leaves unmatched forms alone', () => {
  const state = workspace([]);
  const first: DraftFormValue = {
    ...blankDraft(state),
    name: 'First batch',
    durationMinutes: '30',
    dueDate: DATE,
    dueTime: '09:30',
  };
  const second: DraftFormValue = {
    ...blankDraft(state),
    name: 'Second batch',
    durationMinutes: '30',
    dueDate: DATE,
    dueTime: '09:45',
  };
  const adopted = adoptDeadlines([first, second], { [second.key]: 600 }, DATE);
  assert.equal(adopted[0].dueTime, '09:30');
  assert.equal(adopted[1].dueTime, '10:00');
  const jobs = adopted.map((form) => validateDraftForm(form, state).job);
  assert.ok(jobs[0] && jobs[1]);
  const reassessed = assessOrder(state, [jobs[0], jobs[1]]);
  assert.equal(reassessed.outcome, 'accept');
  assert.equal(reassessed.withOrder.onTime, 2);
});
