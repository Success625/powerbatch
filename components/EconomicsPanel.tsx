'use client';

import { formatCost, minutesLabel, money, rateNaira } from '@/lib/format';
import type { ComparisonResult, WorkspaceState } from '@/lib/types';

export function EconomicsPanel({
  state,
  comparison,
}: {
  state: WorkspaceState;
  comparison: ComparisonResult;
}) {
  const { plan, immediate, safe, comparable, saving } = comparison;
  const { energy, completed, jobs } = state;
  const total = plan.total;
  const historyCost = completed.reduce((sum, record) => sum + record.cost, 0);
  const max = Math.max(plan.cost, immediate.cost, 1);
  const noPendingScheduled = jobs.length > 0 && plan.blocks.length === 0 && immediate.blocks.length === 0;
  const hasPendingScheduled = plan.blocks.length > 0 || immediate.blocks.length > 0;
  const showNoEstimate = historyCost === 0 && !hasPendingScheduled;
  const genAvoided = immediate.gen - plan.gen;

  return (
    <section className="panel mt-6 grid gap-6 lg:grid-cols-2 lg:gap-7" aria-labelledby="cost-title">
      <div>
        <div className="mb-4">
          <h2 id="cost-title" className="panel-title">
            What this plan could cost
          </h2>
          <p className="mt-1 mb-0 text-[13px] text-muted">Same energy rates and customer orders.</p>
        </div>

        <div className="flex items-baseline justify-between gap-3 py-2 text-[13px]">
          <span>Do ready jobs straight away</span>
          <strong className="text-[18px] tabular-nums">{showNoEstimate ? '—' : formatCost(immediate.cost)}</strong>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-[#e9e8de]">
          <div className="h-full rounded-full bg-[#c5a478]" style={{ width: `${(immediate.cost / max) * 100}%` }} />
        </div>

        <div className="mt-2 flex items-baseline justify-between gap-3 py-2 text-[13px]">
          <span>PowerBatch plan</span>
          <strong className="text-[18px] tabular-nums">{showNoEstimate ? '—' : formatCost(plan.cost)}</strong>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-[#e9e8de]">
          <div className="h-full rounded-full bg-evergreen" style={{ width: `${(plan.cost / max) * 100}%` }} />
        </div>

        <p className="mt-3 mb-0 text-[12px] leading-relaxed text-muted">
          Baseline: do ready jobs in earliest-deadline order using the cheapest power available now, without waiting
          for a later window.
        </p>

        {jobs.length === 0 && completed.length === 0 ? (
          <p className="mt-3 mb-0 text-[12px] leading-relaxed text-muted">
            No orders yet. Add an order to compare the immediate and planned estimates.
          </p>
        ) : noPendingScheduled ? (
          <p className="mt-2.5 mb-0 text-[12px] leading-relaxed text-muted">
            None of the pending jobs can be scheduled with these settings
            {historyCost > 0 ? ', so the figures shown cover finished work only.' : ', so there is no energy estimate to compare.'}
          </p>
        ) : comparable ? (
          <p className="mt-3 mb-0 text-[12px] leading-relaxed text-muted">
            On-time orders: {immediate.onTime}/{total} with immediate work, {plan.onTime}/{total} with this plan. Both
            plans schedule the same pending jobs.
          </p>
        ) : (
          <p className="mt-3 mb-0 text-[12px] leading-relaxed text-muted">
            On-time orders: {immediate.onTime}/{total} with immediate work, {plan.onTime}/{total} with this plan. The
            plans schedule different jobs, so a direct savings claim would be misleading.
          </p>
        )}

        {hasPendingScheduled && saving !== null ? (
          <dl className="mt-3 grid gap-1.5 rounded-lg bg-[#f3f4ee] px-3 py-2.5 text-[12px]">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted">Potential energy cost difference</dt>
              <dd className="m-0 font-semibold text-ink">
                {saving > 0
                  ? formatCost(saving)
                  : saving === 0
                    ? 'None under these settings'
                    : `Immediate plan is ${formatCost(Math.abs(saving))} cheaper`}
              </dd>
            </div>
            {saving > 0 ? (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted">Generator time avoided</dt>
                <dd className="m-0 font-semibold text-ink">
                  {minutesLabel(genAvoided)} {plan.conditional ? 'if the grid arrives' : 'under this plan'}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        {!comparable && !noPendingScheduled && hasPendingScheduled ? (
          <p className="mt-2 mb-0 text-[12px] leading-relaxed text-muted">
            No savings figure is shown because the workloads differ.
          </p>
        ) : null}
      </div>

      <div className="border-t border-line pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
        <h3 className="mt-0 mb-2.5 text-[16px] font-semibold text-ink">
          {plan.conditional ? 'What if the grid never comes?' : 'Where the estimate comes from'}
        </h3>
        {plan.conditional ? (
          <p className="mt-0 mb-3 text-[13px] leading-relaxed text-muted">
            Without assumed grid power, a plan using only confirmed sources would cost{' '}
            <strong className="font-semibold text-ink">{formatCost(safe.cost)}</strong>, with{' '}
            <strong className="font-semibold text-ink">
              {safe.onTime}/{total} orders on time
            </strong>
            .
            {safe.blocks.length === 0 && safe.unscheduled.length > 0
              ? ' None of the pending jobs fit on confirmed power alone.'
              : ''}{' '}
            Update the power check when you know.
          </p>
        ) : (
          <p className="mt-0 mb-3 text-[13px] leading-relaxed text-muted">
            Generator: <strong className="font-semibold text-ink">{money(rateNaira(energy.generatorRate))}/hour</strong> ·{' '}
            Grid: <strong className="font-semibold text-ink">{money(rateNaira(energy.gridRate))}/hour</strong>. This
            plan includes {plan.gen} generator minutes{completed.length ? ' in total, including finished work' : ''}.
          </p>
        )}
        {historyCost > 0 ? (
          <p className="mt-0 mb-3 text-[13px] leading-relaxed text-muted">
            Includes <strong className="font-semibold text-ink">{formatCost(historyCost)}</strong> estimated for work
            already finished.
          </p>
        ) : null}
        <details className="text-[13px] text-muted">
          <summary className="mt-2 cursor-pointer py-1 text-[13px] font-semibold text-evergreen">
            How we calculate the costs
          </summary>
          <p className="mt-2 mb-0 text-[12px] leading-relaxed">
            One workstation. Jobs run without interruption, respecting release times, operating hours and power
            availability, and are rounded up to five-minute slots. On-time orders come before cost. Rates are constant
            hourly estimates and exclude generator start-up, maintenance, materials, labour and other expenses. Savings
            are estimates for the same workload, not measured profits or fuel savings. The model supports one working
            day of up to 12 hours and up to eight pending jobs.
          </p>
        </details>
      </div>
    </section>
  );
}
