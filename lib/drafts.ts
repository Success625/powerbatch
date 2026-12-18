import {
  dateRelationLabel,
  formatDateShort,
  isValidISODate,
  parseTimeInput,
  time,
} from './format';
import type { DraftMissingField, Job, OrderDraft, WorkspaceState } from './types';

export interface DraftFormValue {
  key: string;
  name: string;
  customerName: string;
  jobType: string;
  quantity: string;
  durationMinutes: string;
  readyDate: string;
  readyTime: string;
  dueDate: string;
  dueTime: string;
  notes: string;
  origin: 'manual' | 'ai';
  aiClarification: string | null;
}

function localKey(prefix = 'order'): string {
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}

export function draftFromExtracted(draft: OrderDraft, state: WorkspaceState): DraftFormValue {
  return {
    key: localKey('draft'),
    name: draft.name ?? '',
    customerName: draft.customerName ?? '',
    jobType: draft.jobType ?? '',
    quantity: draft.quantity != null ? String(draft.quantity) : '',
    durationMinutes: draft.durationMinutes != null ? String(draft.durationMinutes) : '',
    readyDate: draft.earliestStart?.date ?? state.operationalDate,
    readyTime:
      draft.earliestStart?.minutes != null ? time(draft.earliestStart.minutes) : time(state.energy.now),
    dueDate: draft.deadline?.date ?? '',
    dueTime: draft.deadline?.minutes != null ? time(draft.deadline.minutes) : '',
    notes: draft.notes ?? '',
    origin: 'ai',
    aiClarification: draft.clarification,
  };
}

export function blankDraft(state: WorkspaceState): DraftFormValue {
  const defaultDue = Math.min(1439, state.energy.workEnd, state.energy.now + 60);
  return {
    key: localKey('order'),
    name: '',
    customerName: '',
    jobType: '',
    quantity: '',
    durationMinutes: '',
    readyDate: state.operationalDate,
    readyTime: time(state.energy.now),
    dueDate: state.operationalDate,
    dueTime: time(defaultDue),
    notes: '',
    origin: 'manual',
    aiClarification: null,
  };
}

export function draftFromJob(job: Job, state: WorkspaceState): DraftFormValue {
  return {
    key: job.id,
    name: job.name,
    customerName: job.customer ?? '',
    jobType: job.jobType ?? '',
    quantity: job.quantity != null ? String(job.quantity) : '',
    durationMinutes: String(job.minutes),
    readyDate: state.operationalDate,
    readyTime: time(job.ready),
    dueDate: state.operationalDate,
    dueTime: time(job.due),
    notes: job.notes ?? '',
    origin: job.origin ?? 'manual',
    aiClarification: null,
  };
}

export function missingFieldsOf(form: DraftFormValue): DraftMissingField[] {
  const missing: DraftMissingField[] = [];
  if (!form.name.trim()) missing.push('name');
  if (!form.durationMinutes.trim()) missing.push('duration');
  if (!form.dueDate.trim() || !form.dueTime.trim()) missing.push('deadline');
  return missing;
}

export function missingFieldLabel(field: DraftMissingField): string {
  if (field === 'name') return 'job name';
  if (field === 'duration') return 'production time';
  return 'deadline';
}

export function clarificationFor(missing: DraftMissingField[]): string | null {
  if (!missing.length) return null;
  const labels = missing.map(missingFieldLabel);
  const joined =
    labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
  return `Ask the customer for the ${joined}, or fill it in below.`;
}

export interface DraftValidation {
  job: Job | null;
  errors: string[];
  missing: DraftMissingField[];
}

/** Validate an editable draft against the operational day. Does not mutate or silently shift dates. */
export function validateDraftForm(form: DraftFormValue, state: WorkspaceState): DraftValidation {
  const errors: string[] = [];
  const missing = missingFieldsOf(form);

  const name = form.name.trim();
  if (name.length > 100) errors.push('Keep the job name to 100 characters or fewer.');
  if (form.customerName.trim().length > 100) errors.push('Keep the customer name to 100 characters or fewer.');
  if (form.jobType.trim().length > 60) errors.push('Keep the job type to 60 characters or fewer.');
  if (form.notes.trim().length > 500) errors.push('Keep notes to 500 characters or fewer.');

  let quantity: number | undefined;
  if (form.quantity.trim()) {
    const q = Number(form.quantity);
    if (!Number.isInteger(q) || q < 1 || q > 1_000_000) {
      errors.push('Quantity must be a whole number above zero.');
    } else {
      quantity = q;
    }
  }

  let minutes: number | null = null;
  if (form.durationMinutes.trim()) {
    const m = Number(form.durationMinutes);
    if (!Number.isInteger(m) || m < 1 || m > 720) {
      errors.push('Production time must be a whole number of minutes between 1 and 720.');
    } else {
      minutes = m;
    }
  }

  const dateError = (label: string, iso: string) => {
    if (!isValidISODate(iso)) {
      errors.push(`Choose a valid ${label} date.`);
      return false;
    }
    if (iso !== state.operationalDate) {
      const relation = dateRelationLabel(iso, state.operationalDate);
      const when = relation ? `${relation.toLowerCase()} (${formatDateShort(iso)})` : formatDateShort(iso);
      errors.push(
        `The ${label} is ${when}, outside today’s plan (${formatDateShort(
          state.operationalDate,
        )}). PowerBatch plans one day at a time — change the date to today or keep this order for later.`,
      );
      return false;
    }
    return true;
  };

  let ready: number | null = null;
  let due: number | null = null;
  const readyDateOk = dateError('earliest start', form.readyDate);
  const dueDateOk = dateError('deadline', form.dueDate);
  if (form.readyTime.trim()) {
    ready = parseTimeInput(form.readyTime);
    if (ready === null) errors.push('Enter the earliest start time as HH:MM.');
  }
  if (form.dueTime.trim()) {
    due = parseTimeInput(form.dueTime);
    if (due === null) errors.push('Enter the deadline time as HH:MM.');
  }
  if (ready !== null && due !== null && due < ready) {
    errors.push('The deadline must be at or after the earliest start time.');
  }

  if (errors.length || missing.length || minutes === null || ready === null || due === null || !readyDateOk || !dueDateOk) {
    return { job: null, errors, missing };
  }

  const job: Job = {
    id: form.key,
    name,
    minutes,
    ready,
    due,
    origin: form.origin,
  };
  if (form.customerName.trim()) job.customer = form.customerName.trim();
  if (form.jobType.trim()) job.jobType = form.jobType.trim();
  if (quantity !== undefined) job.quantity = quantity;
  if (form.notes.trim()) job.notes = form.notes.trim();

  return { job, errors: [], missing: [] };
}
