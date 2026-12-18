'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, Plus, ShieldAlert, Zap } from 'lucide-react';
import { compare, complete, gridWentOff, updateExpectedGrid } from '@/lib/planner';
import { analyzeContingency } from '@/lib/contingency';
import {
  clock,
  costNaira,
  formatCost,
  formatDateLong,
  money,
  pluralize,
  todayISOInTimezone,
} from '@/lib/format';
import { nextMove, powerStripInfo, sourceName } from '@/lib/story';
import {
  STORAGE_KEY,
  appendEvent,
  createFreshWorkspace,
  createSeed,
  parseStoredWorkspace,
  validateWorkspace,
} from '@/lib/workspace';
import { MAX_JOBS } from '@/lib/types';
import type {
  AcceptanceAssessment,
  GridWindow,
  Job,
  OrderDraft,
  PlannedBlock,
  WorkspaceEventType,
  WorkspaceState,
} from '@/lib/types';
import { OrderOfWorkPanel } from './OrderOfWorkPanel';
import { JobsPanel } from './JobsPanel';
import { PowerStrip } from './PowerStrip';
import { EconomicsPanel } from './EconomicsPanel';
import { IncomingOrderPanel } from './IncomingOrderPanel';
import { SettingsDialog } from './SettingsDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { EditOrderDialog, NewOrderDialog, ReviewExtractedDialog } from './OrderDialog';

type ModalState =
  | { kind: 'settings' }
  | { kind: 'new'; tab: 'manual' | 'ai'; initialNotes?: string }
  | { kind: 'review-ai'; drafts: OrderDraft[]; rawMessage: string }
  | { kind: 'edit'; job: Job }
  | { kind: 'confirm-finish'; block: PlannedBlock }
  | { kind: 'confirm-grid'; outcome: 'confirmed' | 'unavailable' }
  | { kind: 'confirm-grid-off' }
  | { kind: 'confirm-delete'; job: Job }
  | { kind: 'confirm-reset' }
  | { kind: 'confirm-fresh' };

export function WorkspaceApp({
  initialWorkspace,
  aiGateEnabled = false,
}: {
  initialWorkspace: WorkspaceState;
  aiGateEnabled?: boolean;
}) {
  const [state, setState] = useState<WorkspaceState>(initialWorkspace);
  const [loadedProblem, setLoadedProblem] = useState(false);
  const [storageProblem, setStorageProblem] = useState(false);
  const [dateNotice, setDateNotice] = useState<{ savedDate: string; today: string } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [modal, setModal] = useState<ModalState | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = parseStoredWorkspace(raw);
        setState(saved);
        const today = todayISOInTimezone();
        if (saved.operationalDate !== today) {
          setDateNotice({ savedDate: saved.operationalDate, today });
        }
      }
    } catch {
      setLoadedProblem(true);
    }
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const announce = useCallback((message: string) => {
    setAnnouncement(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setAnnouncement(''), 3800);
  }, []);

  const commit = useCallback(
    (
      next: WorkspaceState,
      event?: { type: WorkspaceEventType; at: number; message: string },
      toastMessage?: string,
    ) => {
      const withEvent = event ? appendEvent(next, event.type, event.at, event.message) : next;
      const validated = validateWorkspace(withEvent);
      setState(validated);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(validated));
        setStorageProblem(false);
      } catch {
        setStorageProblem(true);
      }
      if (toastMessage) announce(toastMessage);
    },
    [announce],
  );

  const closeModal = () => setModal(null);

  const comparison = useMemo(() => compare(state), [state]);
  const plan = comparison.plan;
  const story = useMemo(() => nextMove(state, plan), [state, plan]);
  const powerInfo = useMemo(() => powerStripInfo(state), [state]);
  const contingency = useMemo(() => analyzeContingency(state), [state]);
  const interventionAttention =
    contingency?.intervention.status === 'no_fallback_power' ||
    contingency?.intervention.status === 'fallback_cannot_protect' ||
    contingency?.intervention.status === 'existing_infeasible';

  const { energy, jobs, completed } = state;
  const orders = jobs.length;
  const total = plan.total;
  const risk = plan.unscheduled.length + plan.late.length;
  const historyCost = completed.reduce((sum, record) => sum + record.cost, 0);
  const potential = comparison.saving === null ? null : costNaira(comparison.saving);
  const noPlan = orders > 0 && plan.blocks.length === 0;

  const isEmptyWorkspace = orders === 0 && completed.length === 0;
  const allFinished = orders === 0 && completed.length > 0;
  const heroMoney = isEmptyWorkspace
    ? '—'
    : allFinished
      ? formatCost(plan.cost)
      : noPlan
        ? historyCost > 0
          ? formatCost(historyCost)
          : '—'
        : potential !== null && potential > 0
          ? money(potential)
          : formatCost(plan.cost);
  const heroLabel = allFinished
    ? 'Estimated energy cost today'
    : potential !== null && potential > 0
      ? 'Potential energy savings'
      : 'Estimated plan cost';
  const heroNote = isEmptyWorkspace
    ? 'Add an order to see an energy estimate.'
    : allFinished
      ? 'For the work finished today.'
      : noPlan
        ? historyCost > 0
          ? 'Finished work only — remaining jobs do not fit the current power and hours.'
          : 'No jobs fit the current power and hours.'
        : potential !== null && potential > 0
          ? plan.conditional
            ? 'If the expected grid window arrives.'
            : 'Against doing the ready jobs immediately.'
          : potential === 0
            ? 'No energy cost difference under these settings.'
            : 'For the work shown in this plan.';

  const firstBlock = plan.blocks[0];
  const roundedNow = Math.ceil(energy.now / 5) * 5;
  const canFinishFirst = Boolean(
    firstBlock && firstBlock.status !== 'assumed' && firstBlock.start <= roundedNow,
  );

  const currentConfirmed = energy.windows
    .filter((window) => window.status === 'confirmed' && window.start <= energy.now && energy.now < window.end)
    .sort((a, b) => b.end - a.end)[0];
  const assumedWindow = energy.windows
    .filter((window) => window.status === 'assumed' && window.end > energy.now)
    .sort((a, b) => a.start - b.start)[0];

  /* ---------------- Action handlers ---------------- */

  const handleAcceptJobs = (newJobs: Job[], assessment: AcceptanceAssessment) => {
    const next = { ...state, jobs: [...state.jobs, ...newJobs] };
    let tail = ' Plan updated.';
    if (assessment.outcome === 'accept_conditional') {
      tail = ' The plan depends on the expected grid window.';
    } else if (assessment.outcome === 'review') {
      const names = assessment.worsenedExisting.map((change) => change.name);
      tail =
        names.length > 0
          ? ` Check ${names.join(', ')} in the updated plan.`
          : ' Check the affected job in the updated plan.';
    } else if (assessment.outcome === 'cannot_meet') {
      tail = ' The requested deadline is not met.';
    }
    const toast = (newJobs.length === 1 ? 'Order added.' : `${newJobs.length} orders added.`) + tail;
    const eventMessage =
      newJobs.length === 1 ? `${newJobs[0].name} added to the queue.` : `${newJobs.length} orders added to the queue.`;
    try {
      commit(
        next,
        { type: 'jobs_added', at: energy.now, message: eventMessage },
        toast,
      );
      setModal(null);
      requestAnimationFrame(() => {
        const schedule = document.getElementById('schedule-title');
        schedule?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } catch (cause) {
      announce(cause instanceof Error ? cause.message : 'The order could not be added.');
    }
  };

  const handleEditSave = (updated: Job) => {
    const next = { ...state, jobs: state.jobs.map((job) => (job.id === updated.id ? updated : job)) };
    try {
      commit(
        next,
        { type: 'job_updated', at: energy.now, message: `${updated.name} updated.` },
        'Job updated. Plan recalculated.',
      );
      setModal(null);
    } catch (cause) {
      announce(cause instanceof Error ? cause.message : 'The job could not be updated.');
    }
  };

  const handleDeleteJob = (job: Job) => {
    const next = { ...state, jobs: state.jobs.filter((item) => item.id !== job.id) };
    commit(
      next,
      { type: 'job_removed', at: energy.now, message: `${job.name} removed from the queue.` },
      'Job removed. Plan updated.',
    );
  };

  const handleFinishJob = (block: PlannedBlock) => {
    const next = { ...state, ...complete(state, block) };
    commit(
      next,
      { type: 'job_completed', at: next.energy.now, message: `${block.name} finished on ${sourceName(block).toLowerCase()}.` },
      'Job finished. The remaining work has been replanned.',
    );
  };

  const handleGridOutcome = (outcome: 'confirmed' | 'unavailable') => {
    const next = { ...state, ...updateExpectedGrid(state, outcome) };
    commit(
      next,
      {
        type: outcome === 'confirmed' ? 'grid_confirmed' : 'grid_missed',
        at: next.energy.now,
        message:
          outcome === 'confirmed'
            ? 'Grid window confirmed. Remaining work replanned.'
            : 'Expected grid window did not arrive. Remaining work replanned.',
      },
      outcome === 'confirmed'
        ? 'Grid power confirmed. Plan updated.'
        : 'Grid unavailable. The remaining work has been replanned.',
    );
  };

  const handleGridWentOff = () => {
    const next = { ...state, ...gridWentOff(state) };
    commit(
      next,
      { type: 'grid_went_off', at: next.energy.now, message: 'Grid power went off. Remaining work replanned.' },
      'Grid power went off. Remaining work replanned.',
    );
  };

  const handleSettingsSave = (next: WorkspaceState) => {
    commit(
      next,
      { type: 'settings_saved', at: next.energy.now, message: 'Power and cost settings updated.' },
      'Power settings saved. Plan updated.',
    );
    setModal(null);
    setDateNotice(null);
  };

  const handleReset = () => {
    const seed = createSeed(todayISOInTimezone());
    commit(
      seed,
      { type: 'reset', at: seed.energy.now, message: 'Sample workspace restored.' },
      'Sample restored.',
    );
    setLoadedProblem(false);
    setDateNotice(null);
    setModal(null);
  };

  const handleStartFresh = () => {
    try {
      const next = createFreshWorkspace(state);
      commit(
        next,
        undefined,
        'Sample orders cleared. Add your business details, then add your orders.',
      );
      setLoadedProblem(false);
      setDateNotice(null);
      setModal({ kind: 'settings' });
    } catch (cause) {
      announce(cause instanceof Error ? cause.message : 'Could not start a fresh workspace.');
    }
  };

  const confirmDescriptionForGrid = () => {
    const target = assumedWindow ? Math.max(energy.now, assumedWindow.start) : energy.now;
    return `This moves the planning clock to ${clock(target)} and replans all unfinished jobs. Only jobs you marked finished will count as completed.`;
  };

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-deep focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to main content
      </a>

      <header className="border-b border-line bg-paper">
        <div className="mx-auto flex min-h-[65px] max-w-[1320px] items-center justify-between gap-4 px-4 py-2.5 sm:min-h-[76px] sm:px-6 lg:px-9">
          <a
            className="inline-flex items-center gap-2 text-[25px] font-extrabold tracking-[-1.5px] whitespace-nowrap sm:gap-2.5 sm:text-[29px] sm:tracking-[-1.8px]"
            href="/"
            aria-label="PowerBatch home"
          >
            <span className="grid h-[31px] w-[31px] -rotate-[5deg] place-items-center rounded-[11px] bg-deep sm:h-[35px] sm:w-[35px]">
              <Zap size={19} className="rotate-[5deg] text-lime" fill="currentColor" strokeWidth={0} aria-hidden="true" />
            </span>
            <span>
              power<span className="font-[650]">batch</span>
              <span className="text-[#719448]">.</span>
            </span>
          </a>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <span className="hidden items-center gap-2 text-[12px] text-muted md:flex">
              <span className="h-[7px] w-[7px] rounded-full bg-[#a2a89a]" aria-hidden="true" />
              <span className="max-w-[210px] truncate">{state.businessName}</span>
              {state.sample ? (
                <span className="rounded bg-[#e8e9e1] px-1.5 py-0.5 text-[10px] font-bold tracking-[0.05em] text-muted uppercase">
                  Sample
                </span>
              ) : null}
            </span>
            <button
              type="button"
              className="btn btn-subtle btn-small min-h-[38px] px-2.5 py-1.5 text-[12px] sm:px-3.5 sm:text-[13px]"
              onClick={() => setModal({ kind: 'settings' })}
            >
              Power &amp; costs <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-[1320px] px-4 pt-6 pb-8 sm:px-6 sm:pt-7 sm:pb-9 lg:px-9 lg:pt-8 lg:pb-11">
        <section className="mb-5 flex flex-col items-start justify-between gap-3 md:mb-6 md:flex-row md:items-end">
          <div>
            <p className="mt-0 mb-1.5 text-[11px] font-bold tracking-[0.085em] text-muted uppercase">
              {state.businessName} · {formatDateLong(state.operationalDate)}
            </p>
            <h1 className="m-0 text-[32px] leading-[1.06] font-[740] tracking-[-1.6px] sm:text-[38px] sm:tracking-[-2px] lg:text-[46px] lg:tracking-[-2.1px]">
              {orders ? `${pluralize(orders, 'job')} to finish today.` : 'Your workday.'}
            </h1>
            <p className="mt-2 mb-0 text-[14px] leading-normal text-muted">
              {currentConfirmed
                ? `Grid power is confirmed until ${clock(currentConfirmed.end)}.`
                : 'No confirmed grid power right now.'}
            </p>
          </div>
          <div className="flex w-full items-center justify-between gap-3 md:w-auto md:justify-end">
            <span className="text-[13px] font-semibold whitespace-nowrap text-muted">
              Planning time · {clock(energy.now)}
            </span>
            <button
              type="button"
              className="btn btn-primary min-h-[43px]"
              onClick={() => setModal({ kind: 'new', tab: 'ai' })}
              disabled={orders >= MAX_JOBS}
            >
              <Plus size={16} aria-hidden="true" /> Add order
            </button>
          </div>
        </section>

        {dateNotice ? (
          <div
            className="mt-0 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-amber"
            role="status"
          >
            <span>
              This saved workspace is planning for <strong>{formatDateLong(dateNotice.savedDate)}</strong>, not today (
              {formatDateLong(dateNotice.today)}). Reset sample for today, or change the planning date in Power &amp;
              costs.
            </span>
            <span className="flex flex-wrap gap-2">
              <button
                type="button"
                className="rounded-md border border-amber/30 bg-white/70 px-2.5 py-1 text-[12px] font-semibold hover:bg-white"
                onClick={() => setModal({ kind: 'confirm-reset' })}
              >
                Reset sample
              </button>
              <button
                type="button"
                className="rounded-md border border-amber/30 bg-white/70 px-2.5 py-1 text-[12px] font-semibold hover:bg-white"
                onClick={() => setModal({ kind: 'settings' })}
              >
                Power &amp; costs
              </button>
            </span>
          </div>
        ) : null}
        {loadedProblem ? (
          <p className="mt-0 mb-4 rounded-lg bg-brick-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-[#83312e]" role="status">
            The saved workspace could not be read; the sample was restored.
          </p>
        ) : null}
        {storageProblem ? (
          <p className="mt-0 mb-4 rounded-lg bg-brick-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-[#83312e]" role="status">
            Changes may not be saved on this device.
          </p>
        ) : null}

        <section
          className="hero-pattern relative isolate overflow-hidden rounded-[15px] bg-deep px-5 py-[21px] text-[#f9f9f1] sm:px-6 sm:py-6 lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(250px,0.7fr)] lg:items-center lg:gap-7 lg:px-[33px] lg:py-[29px]"
          aria-labelledby="next-action"
        >
          <div>
            <p className="mt-0 mb-2.5 text-[11px] font-bold tracking-[0.085em] text-[#c1d5be] uppercase">Your next move</p>
            <h2
              id="next-action"
              className="m-0 mb-3 max-w-[650px] text-[27px] leading-[1.14] font-[720] tracking-[-0.9px] sm:text-[29px] lg:text-[clamp(25px,3.5vw,40px)] lg:tracking-[-1.55px]"
            >
              {story.title}
            </h2>
            <p className="m-0 max-w-[660px] text-[14px] leading-[1.6] text-[#dce5d7] sm:text-[15px]">{story.description}</p>
            {contingency &&
            contingency.intervention.status !== 'not_required' &&
            contingency.intervention.status !== 'not_applicable' ? (
              <p
                className="mt-3.5 mb-0 flex max-w-[660px] items-start gap-2 rounded-lg border border-[#526d60] bg-[#2b4a3e]/70 px-3 py-2 text-[13px] leading-relaxed text-[#e7efe0]"
                data-testid="hero-contingency"
              >
                <ShieldAlert
                  size={15}
                  className={`mt-0.5 shrink-0 ${interventionAttention ? 'text-[#ffd2c9]' : 'text-lime'}`}
                  aria-hidden="true"
                />
                <span>{contingency.intervention.explanation}</span>
              </p>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-2.5">
              {canFinishFirst && firstBlock ? (
                <>
                  <button
                    type="button"
                    className="btn btn-light min-h-[43px] text-[13px] sm:text-[14px]"
                    onClick={() => setModal({ kind: 'confirm-finish', block: firstBlock })}
                  >
                    <Check size={16} strokeWidth={2.5} aria-hidden="true" /> Mark job finished
                  </button>
                  <button type="button" className="btn btn-outline-light min-h-[43px]" onClick={() => setModal({ kind: 'settings' })}>
                    Power settings
                  </button>
                </>
              ) : !orders ? (
                <button
                  type="button"
                  className="btn btn-light min-h-[43px]"
                  onClick={() => setModal({ kind: 'new', tab: 'manual' })}
                >
                  <Plus size={16} aria-hidden="true" /> Add first order
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-light min-h-[43px]"
                  onClick={() => setModal({ kind: 'settings' })}
                >
                  Update power &amp; time
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-0.5 border-t border-[#526d60] pt-3.5 lg:mt-0 lg:flex lg:flex-col lg:items-stretch lg:justify-center lg:border-t-0 lg:border-l lg:border-[#526d60] lg:py-[18px] lg:pl-[27px]">
            <span className="text-[12px] font-semibold text-[#c2d4bf]">{heroLabel}</span>
            <strong className="col-start-2 row-span-2 text-right text-[28px] leading-[1.2] font-[750] tracking-[-1.2px] text-lime tabular-nums lg:col-auto lg:row-auto lg:my-1 lg:text-left lg:text-[37px] lg:tracking-[-1.6px]">
              {heroMoney}
            </strong>
            <p className="m-0 text-[12px] leading-[1.5] text-[#dce5d7] lg:text-[13px]">{heroNote}</p>
            <div className="hidden h-px bg-[#526d60] lg:my-4 lg:block" />
            <p className="col-span-2 mt-2 mb-0 border-t border-[#526d60] pt-2.5 text-[12px] leading-[1.5] text-[#dce5d7] lg:col-auto lg:mt-0 lg:border-t-0 lg:pt-0 lg:text-[13px]">
              {total ? (
                <>
                  <strong className="font-semibold text-[#f9f9f1]">
                    {plan.onTime}/{total} orders on time
                  </strong>{' '}
                  {plan.conditional ? 'in this conditional plan' : 'under these settings'}
                </>
              ) : (
                <>
                  <strong className="font-semibold text-[#f9f9f1]">No orders yet</strong> Add an order to start
                  planning.
                </>
              )}
            </p>
          </div>
        </section>

        <PowerStrip
          info={powerInfo}
          onArrived={() => setModal({ kind: 'confirm-grid', outcome: 'confirmed' })}
          onMissed={() => setModal({ kind: 'confirm-grid', outcome: 'unavailable' })}
          onWentOff={() => setModal({ kind: 'confirm-grid-off' })}
          onSettings={() => setModal({ kind: 'settings' })}
        />

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)] lg:gap-6">
          <OrderOfWorkPanel state={state} plan={plan} contingency={contingency} />
          <JobsPanel
            state={state}
            plan={plan}
            onAdd={() => setModal({ kind: 'new', tab: 'manual' })}
            onEdit={(job) => setModal({ kind: 'edit', job })}
          />
        </div>

        <IncomingOrderPanel
          state={state}
          aiGateEnabled={aiGateEnabled}
          onExtracted={(orders, rawMessage) => setModal({ kind: 'review-ai', drafts: orders, rawMessage })}
          onManual={(message) => setModal({ kind: 'new', tab: 'manual', initialNotes: message })}
        />

        <EconomicsPanel state={state} comparison={comparison} />

        <div className="mt-5 flex flex-col items-start justify-between gap-3 text-[12px] leading-relaxed text-muted sm:flex-row sm:items-center">
          <span>
            {state.sample
              ? 'Sample scenario · Reproducible example · Nothing here is a real electricity forecast.'
              : 'Your workspace · Estimates only; nothing here is an electricity forecast.'}
          </span>
          <span className="flex flex-wrap items-center gap-4">
            {state.sample ? (
              <button
                type="button"
                className="inline-flex min-h-9 items-center border-0 bg-transparent px-0 py-1 text-[13px] font-semibold text-evergreen underline underline-offset-[3px] hover:decoration-2"
                onClick={() => setModal({ kind: 'confirm-fresh' })}
              >
                Start fresh for my shop
              </button>
            ) : null}
            <button
              type="button"
              className="inline-flex min-h-9 items-center border-0 bg-transparent px-0 py-1 text-[13px] font-semibold text-evergreen underline underline-offset-[3px] hover:decoration-2"
              onClick={() => setModal({ kind: 'confirm-reset' })}
            >
              Reset sample
            </button>
          </span>
        </div>
      </main>

      <div id="announcement" className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
      {announcement ? (
        <div
          className="pointer-events-none fixed bottom-[18px] left-1/2 z-30 max-w-[calc(100%-28px)] -translate-x-1/2 rounded-lg bg-deep px-4 py-3 text-[13px] text-white shadow-[0_6px_20px_#14251f2b]"
          aria-hidden="true"
        >
          {announcement}
        </div>
      ) : null}

      {modal?.kind === 'settings' ? (
        <SettingsDialog state={state} onClose={closeModal} onSave={handleSettingsSave} />
      ) : null}

      {modal?.kind === 'new' ? (
        <NewOrderDialog
          state={state}
          initialTab={modal.tab}
          initialNotes={modal.initialNotes}
          aiGateEnabled={aiGateEnabled}
          onClose={closeModal}
          onExtracted={(orders, rawMessage) => setModal({ kind: 'review-ai', drafts: orders, rawMessage })}
          onAccept={handleAcceptJobs}
        />
      ) : null}

      {modal?.kind === 'review-ai' ? (
        <ReviewExtractedDialog
          state={state}
          drafts={modal.drafts}
          rawMessage={modal.rawMessage}
          onClose={closeModal}
          onAccept={handleAcceptJobs}
        />
      ) : null}

      {modal?.kind === 'edit' ? (
        <EditOrderDialog
          state={state}
          job={modal.job}
          onClose={closeModal}
          onSave={handleEditSave}
          onDelete={() => setModal({ kind: 'confirm-delete', job: modal.job })}
        />
      ) : null}

      {modal?.kind === 'confirm-finish' ? (
        <ConfirmDialog
          open
          title="Has this job finished?"
          description={`${modal.block.name} · ${clock(modal.block.start)}–${clock(modal.block.end)} on ${sourceName(
            modal.block,
          ).toLowerCase()}. We’ll record this work and move the planning clock to ${clock(modal.block.end)}.`}
          confirmLabel="Yes, record as finished"
          onCancel={closeModal}
          onConfirm={() => {
            handleFinishJob(modal.block);
            setModal(null);
          }}
        />
      ) : null}

      {modal?.kind === 'confirm-grid' ? (
        <ConfirmDialog
          open
          title={modal.outcome === 'confirmed' ? 'Has the grid come on?' : 'Still no grid power?'}
          description={confirmDescriptionForGrid()}
          confirmLabel="Update & replan"
          onCancel={closeModal}
          onConfirm={() => {
            handleGridOutcome(modal.outcome);
            setModal(null);
          }}
        />
      ) : null}

      {modal?.kind === 'confirm-grid-off' ? (
        <ConfirmDialog
          open
          title="Did grid power go off?"
          description={`This marks grid power unavailable from ${clock(
            energy.now,
          )} and replans the remaining work. Jobs you already marked finished stay recorded.`}
          confirmLabel="Yes, grid went off"
          onCancel={closeModal}
          onConfirm={() => {
            handleGridWentOff();
            setModal(null);
          }}
        />
      ) : null}

      {modal?.kind === 'confirm-delete' ? (
        <ConfirmDialog
          open
          title="Remove this job?"
          description={`Remove ${modal.job.name} from the pending queue and recalculate the plan.`}
          confirmLabel="Remove job"
          danger
          onCancel={closeModal}
          onConfirm={() => {
            handleDeleteJob(modal.job);
            setModal(null);
          }}
        />
      ) : null}

      {modal?.kind === 'confirm-reset' ? (
        <ConfirmDialog
          open
          title="Start the sample again?"
          description="This clears all changes — jobs, finished work, business details and power settings — and restores the sample shop with its three sample orders."
          confirmLabel="Reset sample"
          danger
          onCancel={closeModal}
          onConfirm={handleReset}
        />
      ) : null}

      {modal?.kind === 'confirm-fresh' ? (
        <ConfirmDialog
          open
          title="Start with your own shop?"
          description="This clears the sample orders and finished work and removes the Sample label so you can enter your own business details and orders. Your current hours, power and printer settings stay in place and can be edited next."
          confirmLabel="Start fresh"
          onCancel={closeModal}
          onConfirm={handleStartFresh}
        />
      ) : null}
    </>
  );
}
