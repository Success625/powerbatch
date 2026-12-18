import {
  dateRelationLabel,
  formatDateShort,
  isValidISODate,
  parseTimeInput,
  time,
} from './format';
import { estimateProductionDuration, type DurationEstimate } from './estimator';
import type { DraftMissingField, Job, OrderDraft, PrinterSettings, WorkspaceState } from './types';

export interface DraftFormValue {
  key: string;
  name: string;
  customerName: string;
  jobType: string;
  /** Copies/items as entered; kept as text for form editing. */
  quantity: string;
  /** Pages in one document/copy as entered. */
  pagesPerDocument: string;
  durationMinutes: string;
  /**
   * True when the owner (or an explicit customer-stated duration) supplied a duration that
   * should not be overwritten automatically by the machine estimate.
   */
  durationOverridden: boolean;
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

function parsePositiveIntText(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** Estimate from the current form values and configured machine assumptions. */
export function estimateFromForm(form: DraftFormValue, printer: PrinterSettings): DurationEstimate | null {
  return estimateProductionDuration(
    parsePositiveIntText(form.pagesPerDocument),
    parsePositiveIntText(form.quantity),
    printer,
  );
}

/**
 * Central form-field update logic. Copies and pages changes refresh an automatic estimate,
 * while an explicit/overridden duration is preserved until the owner resets it.
 */
export function updateDraftField<K extends keyof DraftFormValue>(
  form: DraftFormValue,
  field: K,
  value: DraftFormValue[K],
  printer: PrinterSettings,
): DraftFormValue {
  const next: DraftFormValue = { ...form, [field]: value };
  if (field === 'durationMinutes') {
    const estimate = estimateFromForm(next, printer);
    const text = String(value ?? '').trim();
    next.durationOverridden = text !== '' && (!estimate || text !== String(estimate.estimatedMinutes));
    return next;
  }
  if (field === 'quantity' || field === 'pagesPerDocument') {
    if (!form.durationOverridden) {
      const estimate = estimateFromForm(next, printer);
      next.durationMinutes = estimate ? String(estimate.estimatedMinutes) : '';
    }
  }
  return next;
}

/**
 * Apply validated alternative deadlines to draft forms only. Existing workspace jobs are
 * never touched; the caller re-validates and re-runs acceptance on the updated drafts.
 */
export function adoptDeadlines(
  forms: DraftFormValue[],
  deadlines: Record<string, number>,
  operationalDate: string,
): DraftFormValue[] {
  return forms.map((form) => {
    const due = deadlines[form.key];
    if (due === undefined) return form;
    return { ...form, dueDate: operationalDate, dueTime: time(due) };
  });
}

/** Replace an overridden duration with the current machine estimate. */
export function applyMachineEstimate(form: DraftFormValue, printer: PrinterSettings): DraftFormValue {
  const estimate = estimateFromForm(form, printer);
  if (!estimate) return form;
  return { ...form, durationMinutes: String(estimate.estimatedMinutes), durationOverridden: false };
}

export function draftFromExtracted(draft: OrderDraft, state: WorkspaceState): DraftFormValue {
  const quantity = draft.quantity != null ? String(draft.quantity) : '';
  const pagesPerDocument = draft.pagesPerDocument != null ? String(draft.pagesPerDocument) : '';
  const explicitDuration = draft.durationMinutes != null ? String(draft.durationMinutes) : '';
  const base: DraftFormValue = {
    key: localKey('draft'),
    name: draft.name ?? '',
    customerName: draft.customerName ?? '',
    jobType: draft.jobType ?? '',
    quantity,
    pagesPerDocument,
    durationMinutes: explicitDuration,
    durationOverridden: explicitDuration !== '',
    readyDate: draft.earliestStart?.date ?? state.operationalDate,
    readyTime:
      draft.earliestStart?.minutes != null ? time(draft.earliestStart.minutes) : time(state.energy.now),
    dueDate: draft.deadline?.date ?? '',
    dueTime: draft.deadline?.minutes != null ? time(draft.deadline.minutes) : '',
    notes: draft.notes ?? '',
    origin: 'ai',
    aiClarification: draft.clarification,
  };
  if (explicitDuration) return base;
  const estimate = estimateFromForm(base, state.printer);
  return estimate ? { ...base, durationMinutes: String(estimate.estimatedMinutes), durationOverridden: false } : base;
}

export function blankDraft(state: WorkspaceState): DraftFormValue {
  return {
    key: localKey('order'),
    name: '',
    customerName: '',
    jobType: '',
    quantity: '',
    pagesPerDocument: '',
    durationMinutes: '',
    durationOverridden: false,
    readyDate: state.operationalDate,
    readyTime: time(state.energy.now),
    // Never invent a deadline: the owner must confirm when the customer needs it.
    dueDate: '',
    dueTime: '',
    notes: '',
    origin: 'manual',
    aiClarification: null,
  };
}

export function draftFromJob(job: Job, state: WorkspaceState): DraftFormValue {
  const quantity = job.quantity != null ? String(job.quantity) : '';
  const pagesPerDocument = job.pagesPerDocument != null ? String(job.pagesPerDocument) : '';
  const base: DraftFormValue = {
    key: job.id,
    name: job.name,
    customerName: job.customer ?? '',
    jobType: job.jobType ?? '',
    quantity,
    pagesPerDocument,
    durationMinutes: String(job.minutes),
    durationOverridden: false,
    readyDate: state.operationalDate,
    readyTime: time(job.ready),
    dueDate: state.operationalDate,
    dueTime: time(job.due),
    notes: job.notes ?? '',
    origin: job.origin ?? 'manual',
    aiClarification: null,
  };
  const estimate = estimateFromForm(base, state.printer);
  return { ...base, durationOverridden: !estimate || estimate.estimatedMinutes !== job.minutes };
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
      errors.push('Number of copies must be a whole number above zero.');
    } else {
      quantity = q;
    }
  }

  let pagesPerDocument: number | undefined;
  if (form.pagesPerDocument.trim()) {
    const pages = Number(form.pagesPerDocument);
    if (!Number.isInteger(pages) || pages < 1 || pages > 5000) {
      errors.push('Pages per document must be a whole number between 1 and 5,000.');
    } else {
      pagesPerDocument = pages;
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
  const readyDateOk = form.readyDate.trim()
    ? dateError('earliest start', form.readyDate)
    : (errors.push('Choose a valid earliest start date.'), false);
  // An empty deadline is reported through missingFields instead of a duplicate format error.
  const dueDateOk = form.dueDate.trim() ? dateError('deadline', form.dueDate) : true;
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
  if (pagesPerDocument !== undefined) job.pagesPerDocument = pagesPerDocument;
  if (form.notes.trim()) job.notes = form.notes.trim();

  return { job, errors: [], missing: [] };
}
