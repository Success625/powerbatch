'use client';

import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Modal } from './Modal';
import { DraftFields } from './DraftFields';
import { AssessmentCard } from './AssessmentCard';
import { MessageExtractor } from './MessageExtractor';
import { assessOrder, optimize } from '@/lib/planner';
import { negotiateOrder } from '@/lib/negotiation';
import { clock, formatCost } from '@/lib/format';
import {
  adoptDeadlines,
  blankDraft,
  clarificationFor,
  draftFromExtracted,
  draftFromJob,
  missingFieldLabel,
  validateDraftForm,
  type DraftFormValue,
  type DraftValidation,
} from '@/lib/drafts';
import { pluralize } from '@/lib/format';
import { MAX_JOBS } from '@/lib/types';
import type {
  AcceptanceAssessment,
  AlternativeDeadlinePlan,
  Job,
  OrderDraft,
  OrderNegotiation,
  WorkspaceState,
} from '@/lib/types';

function useDraftCheck(state: WorkspaceState, forms: DraftFormValue[]) {
  const validations: DraftValidation[] = useMemo(
    () => forms.map((form) => validateDraftForm(form, state)),
    [forms, state],
  );
  const jobs = validations.map((validation) => validation.job);
  const limitExceeded = state.jobs.length + forms.length > MAX_JOBS;
  const allValid = forms.length > 0 && !limitExceeded && jobs.every((job): job is Job => job !== null);

  const check = useMemo(() => {
    if (!allValid) {
      return {
        assessment: null as AcceptanceAssessment | null,
        negotiation: null as OrderNegotiation | null,
        error: null as string | null,
      };
    }
    try {
      const checkedJobs = validations.map((validation) => validation.job).filter((job): job is Job => job !== null);
      const assessment = assessOrder(state, checkedJobs);
      let negotiation: OrderNegotiation | null = null;
      if (assessment.outcome !== 'accept') {
        negotiation = negotiateOrder(state, checkedJobs);
      }
      return { assessment, negotiation, error: null };
    } catch (cause) {
      return {
        assessment: null,
        negotiation: null,
        error: cause instanceof Error ? cause.message : 'This order could not be checked against the plan.',
      };
    }
  }, [allValid, state, validations]);

  return { validations, jobs, limitExceeded, allValid, ...check };
}

function useDraftAdoption(
  state: WorkspaceState,
  setForms: React.Dispatch<React.SetStateAction<DraftFormValue[]>>,
) {
  const [adoptedNotice, setAdoptedNotice] = useState<string | null>(null);

  const updateForms: React.Dispatch<React.SetStateAction<DraftFormValue[]>> = (action) => {
    setAdoptedNotice(null);
    setForms(action);
  };

  const handleAdoptDeadline = (plan: AlternativeDeadlinePlan) => {
    setForms((current) => adoptDeadlines(current, plan.deadlines, state.operationalDate));
    const moved = plan.items.filter((item) => item.moved);
    const times = moved.map((item) => `${item.name} by ${clock(item.alternativeDue)}`).join(', ');
    setAdoptedNotice(
      `${
        plan.scenario === 'conditional'
          ? 'Conditional deadline applied — it depends on the expected grid window'
          : 'Suggested deadline applied'
      } (${times}). Review the reassessed result, then add the ${
        plan.items.length === 1 ? 'order' : 'orders'
      } when you are ready.`,
    );
  };

  return { adoptedNotice, updateForms, handleAdoptDeadline };
}

function DraftList({
  state,
  forms,
  setForms,
  validations,
  allowRemove,
  autoFocusFirst,
  compact,
}: {
  state: WorkspaceState;
  forms: DraftFormValue[];
  setForms: React.Dispatch<React.SetStateAction<DraftFormValue[]>>;
  validations: DraftValidation[];
  allowRemove: boolean;
  autoFocusFirst?: boolean;
  compact?: boolean;
}) {
  return (
    <div className="grid gap-3.5">
      {forms.map((form, index) => {
        const validation = validations[index];
        const missing = validation?.missing ?? [];
        const errors = validation?.errors ?? [];
        return (
          <section key={form.key} className="rounded-xl border border-line bg-white/60 p-3.5">
            {forms.length > 1 || allowRemove ? (
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="m-0 text-[12px] font-bold tracking-[0.04em] text-muted uppercase">
                  Order {index + 1} of {forms.length}
                </p>
                {allowRemove ? (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold text-muted hover:bg-[#edeee4] hover:text-ink"
                    onClick={() => setForms((current) => current.filter((item) => item.key !== form.key))}
                  >
                    <X size={13} aria-hidden="true" />
                    Remove draft
                  </button>
                ) : null}
              </div>
            ) : null}

            <DraftFields
              value={form}
              onChange={(next) =>
                setForms((current) => current.map((item) => (item.key === next.key ? next : item)))
              }
              printer={state.printer}
              missing={missing}
              autoFocusName={autoFocusFirst && index === 0}
              compact={compact}
            />

            {missing.length > 0 ? (
              <p className="mt-3 mb-0 rounded-lg bg-amber-soft px-3 py-2 text-[12px] leading-relaxed text-amber">
                <strong>Still needed:</strong> {missing.map(missingFieldLabel).join(', ')}.{' '}
                {form.aiClarification ?? clarificationFor(missing)}
              </p>
            ) : null}

            {errors.length > 0 ? (
              <div className="mt-3 rounded-lg bg-brick-soft px-3 py-2 text-[12px] leading-relaxed text-brick" role="alert">
                <ul className="m-0 grid list-disc gap-1 pl-4">
                  {errors.map((error, errorIndex) => (
                    <li key={errorIndex}>{error}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function AcceptFooter({
  state,
  forms,
  check,
  onClose,
  onAccept,
}: {
  state: WorkspaceState;
  forms: DraftFormValue[];
  check: ReturnType<typeof useDraftCheck>;
  onClose: () => void;
  onAccept: (jobs: Job[], assessment: AcceptanceAssessment) => void;
}) {
  const { validations, jobs, limitExceeded, allValid, assessment, error } = check;
  const anyErrors = validations.some((validation) => validation.errors.length > 0);
  const missingCount = validations.filter((validation) => validation.missing.length > 0).length;

  let hint = '';
  if (limitExceeded) {
    hint = `This version supports up to eight pending jobs. Finish or remove one before adding ${
      forms.length === 1 ? 'another order' : `${forms.length} more orders`
    }.`;
  } else if (error) {
    hint = error;
  } else if (!allValid) {
    hint = missingCount
      ? 'Complete the highlighted details to check whether this order fits today’s plan.'
      : anyErrors
        ? 'Fix the highlighted issues to check whether this order fits today’s plan.'
        : 'Add the order details to check fit.';
  }

  let label = 'Add to plan';
  if (assessment) {
    const count = forms.length;
    if (assessment.outcome === 'accept' || assessment.outcome === 'accept_conditional') {
      label = `Add ${pluralize(count, 'order')} & update plan`;
    } else if (assessment.outcome === 'review') {
      label = `Accept anyway & update plan`;
    } else {
      label = `Add anyway — deadline at risk`;
    }
  }

  const canAccept = Boolean(assessment) && allValid && !limitExceeded && !error;

  return (
    <>
      {error || (limitExceeded && hint) ? (
        <p
          className={`mt-3 mb-0 rounded-lg px-3 py-2 text-[12px] leading-relaxed ${
            error || limitExceeded ? 'bg-brick-soft text-brick' : 'text-muted'
          }`}
          role={error || limitExceeded ? 'alert' : undefined}
        >
          {error ?? hint}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="m-0 max-w-[300px] text-[12px] leading-snug text-muted">
          {hint ||
            (forms.length > 1
              ? 'All drafts are checked together against today’s plan before adding.'
              : 'Checked against today’s plan before adding.')}
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canAccept}
            onClick={() => {
              if (assessment) onAccept(jobs as Job[], assessment);
            }}
          >
            {label}
          </button>
        </div>
      </div>
    </>
  );
}

/* ---------------- New order dialog (manual entry + AI tab) ---------------- */

export function NewOrderDialog({
  state,
  initialTab = 'manual',
  initialNotes,
  aiGateEnabled = false,
  onClose,
  onExtracted,
  onAccept,
}: {
  state: WorkspaceState;
  initialTab?: 'manual' | 'ai';
  initialNotes?: string;
  aiGateEnabled?: boolean;
  onClose: () => void;
  onExtracted: (orders: OrderDraft[], rawMessage: string) => void;
  onAccept: (jobs: Job[], assessment: AcceptanceAssessment) => void;
}) {
  const [tab, setTab] = useState<'manual' | 'ai'>(initialTab);
  const [forms, setForms] = useState<DraftFormValue[]>(() => [
    { ...blankDraft(state), notes: initialNotes?.trim().slice(0, 500) ?? '' },
  ]);
  const check = useDraftCheck(state, forms);
  const { adoptedNotice, updateForms, handleAdoptDeadline } = useDraftAdoption(state, setForms);

  const handleManual = (message: string) => {
    const text = message.trim().slice(0, 500);
    if (text) {
      updateForms([{ ...blankDraft(state), notes: text }]);
    }
    setTab('manual');
  };

  return (
    <Modal
      open
      title="Add a customer order"
      description={
        tab === 'manual'
          ? 'Enter the order details. PowerBatch checks the order against today’s work before you add it.'
          : 'Paste the customer’s message. AI prepares a draft and you review everything before it is added.'
      }
      onClose={onClose}
      size="wide"
    >
      <div className="mb-4 flex gap-1 rounded-lg bg-[#eeefe7] p-1" role="group" aria-label="How to add the order">
        <button
          type="button"
          aria-pressed={tab === 'ai'}
          className={`flex-1 rounded-md px-3 py-2.5 text-[13px] font-semibold transition-colors ${
            tab === 'ai' ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink'
          }`}
          onClick={() => setTab('ai')}
        >
          Paste customer message
        </button>
        <button
          type="button"
          aria-pressed={tab === 'manual'}
          className={`flex-1 rounded-md px-3 py-2.5 text-[13px] font-semibold transition-colors ${
            tab === 'manual' ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink'
          }`}
          onClick={() => setTab('manual')}
        >
          Enter details
        </button>
      </div>

      {tab === 'ai' ? (
        <div>
          <MessageExtractor
            state={state}
            gateEnabled={aiGateEnabled}
            onExtracted={onExtracted}
            onManual={handleManual}
            autoFocus
          />
        </div>
      ) : (
        <div>
          <DraftList
            state={state}
            forms={forms}
            setForms={updateForms}
            validations={check.validations}
            allowRemove={false}
            autoFocusFirst
          />
          {check.assessment ? (
            <div className="mt-4">
              <AssessmentCard
                assessment={check.assessment}
                negotiation={check.negotiation}
                adoptedNotice={adoptedNotice}
                onAdoptDeadline={handleAdoptDeadline}
              />
            </div>
          ) : null}
          <AcceptFooter state={state} forms={forms} check={check} onClose={onClose} onAccept={onAccept} />
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Review extracted drafts dialog ---------------- */

export function ReviewExtractedDialog({
  state,
  drafts,
  rawMessage,
  onClose,
  onAccept,
}: {
  state: WorkspaceState;
  drafts: OrderDraft[];
  rawMessage: string;
  onClose: () => void;
  onAccept: (jobs: Job[], assessment: AcceptanceAssessment) => void;
}) {
  const [forms, setForms] = useState<DraftFormValue[]>(() =>
    drafts.map((draft) => draftFromExtracted(draft, state)),
  );
  const check = useDraftCheck(state, forms);
  const { adoptedNotice, updateForms, handleAdoptDeadline } = useDraftAdoption(state, setForms);

  return (
    <Modal
      open
      title={drafts.length > 1 ? `Review ${drafts.length} extracted orders` : 'Review extracted order'}
      description="AI prepared this draft from the customer’s message. Check every detail — nothing is added until you confirm."
      onClose={onClose}
      size="wide"
    >
      {rawMessage ? (
        <details className="mb-4 rounded-lg border border-line bg-white/60 px-3 py-2">
          <summary className="cursor-pointer text-[12px] font-semibold text-evergreen">Show original message</summary>
          <p className="mt-2 mb-1 text-[13px] leading-relaxed whitespace-pre-wrap text-ink">{rawMessage}</p>
        </details>
      ) : null}

      {forms.length === 0 ? (
        <div className="rounded-xl border border-line bg-white/60 p-5 text-center">
          <p className="m-0 text-[14px] text-muted">No drafts left to add.</p>
          <button type="button" className="btn btn-subtle mt-3" onClick={onClose}>
            Close
          </button>
        </div>
      ) : (
        <>
          <DraftList
            state={state}
            forms={forms}
            setForms={updateForms}
            validations={check.validations}
            allowRemove
            autoFocusFirst
          />
          {check.assessment ? (
            <div className="mt-4">
              <AssessmentCard
                assessment={check.assessment}
                negotiation={check.negotiation}
                adoptedNotice={adoptedNotice}
                onAdoptDeadline={handleAdoptDeadline}
              />
            </div>
          ) : null}
          <AcceptFooter state={state} forms={forms} check={check} onClose={onClose} onAccept={onAccept} />
        </>
      )}
    </Modal>
  );
}

/* ---------------- Edit existing job dialog ---------------- */

export function EditOrderDialog({
  state,
  job,
  onClose,
  onSave,
  onDelete,
}: {
  state: WorkspaceState;
  job: Job;
  onClose: () => void;
  onSave: (updated: Job) => void;
  onDelete: () => void;
}) {
  const [form, setForm] = useState<DraftFormValue>(() => draftFromJob(job, state));
  const validation = useMemo(() => validateDraftForm(form, state), [form, state]);
  const errors = [...validation.errors];
  if (validation.missing.length > 0) {
    errors.unshift(`Add the ${validation.missing.map(missingFieldLabel).join(', ')}.`);
  }

  const preview = useMemo(() => {
    if (!validation.job) return null;
    const editedState = {
      ...state,
      jobs: state.jobs.map((item) => (item.id === job.id ? (validation.job as Job) : item)),
    };
    const before = optimize(state);
    const after = optimize(editedState);
    const statusOf = (plan: ReturnType<typeof optimize>, id: string) => {
      const block = plan.blocks.find((item) => item.id === id);
      if (!block) return 'not scheduled';
      return block.onTime ? 'on time' : 'late';
    };
    const affected = state.jobs
      .filter((item) => item.id !== job.id)
      .map((item) => ({ name: item.name, before: statusOf(before, item.id), after: statusOf(after, item.id) }))
      .filter((change) => change.before !== change.after && change.after !== 'on time');
    return { affected, costBefore: before.cost, costAfter: after.cost };
  }, [validation.job, state, job.id]);

  return (
    <Modal
      open
      title="Edit job"
      description="Update the details and PowerBatch will rearrange the remaining work."
      onClose={onClose}
      size="wide"
    >
      <DraftFields value={form} onChange={setForm} printer={state.printer} missing={validation.missing} autoFocusName />
      {preview ? (
        preview.affected.length > 0 ? (
          <p className="mt-3 mb-0 rounded-lg bg-amber-soft px-3 py-2 text-[12px] leading-relaxed text-amber" role="status">
            <strong>Saving these changes would affect:</strong>{' '}
            {preview.affected.map((change) => `${change.name} (${change.after})`).join(', ')}. Adjust the time or
            deadline if you need to protect them.
          </p>
        ) : (
          <p className="mt-3 mb-0 text-[12px] leading-relaxed text-muted">
            No other customer deadlines affected.{' '}
            {preview.costBefore !== preview.costAfter
              ? `Estimated plan cost ${formatCost(preview.costBefore)} → ${formatCost(preview.costAfter)}.`
              : ''}
          </p>
        )
      ) : null}
      {errors.length > 0 ? (
        <div className="mt-3 rounded-lg bg-brick-soft px-3 py-2 text-[12px] leading-relaxed text-brick" role="alert">
          <ul className="m-0 grid list-disc gap-1 pl-4">
            {errors.map((error, index) => (
              <li key={index}>{error}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] font-semibold text-brick hover:bg-brick-soft"
          onClick={onDelete}
        >
          Remove job
        </button>
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!validation.job}
            onClick={() => {
              if (validation.job) onSave(validation.job);
            }}
          >
            Save changes
          </button>
        </div>
      </div>
    </Modal>
  );
}
