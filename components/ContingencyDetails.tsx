import { AlertTriangle, Clock3, Info, ShieldAlert } from 'lucide-react';
import { clock, formatCost, minutesLabel } from '@/lib/format';
import type { ContingencyAnalysis } from '@/lib/types';

function signedMinutes(delta: number): string {
  if (delta === 0) return 'no change';
  return `${delta > 0 ? '+' : '−'}${minutesLabel(Math.abs(delta))}`;
}

function signedCostDelta(delta: number): string {
  if (delta === 0) return 'no cost change';
  return `${delta > 0 ? '+' : '−'}${formatCost(Math.abs(delta))}`;
}

/** Progressive-disclosure comparison shown inside the existing schedule panel. */
export function ContingencyDetails({ analysis }: { analysis: ContingencyAnalysis }) {
  const { recommended, fallback, intervention, fallbackAtRisk, newlyAtRisk } = analysis;
  const hasFallbackRisk = fallbackAtRisk.length > 0;
  const interventionNeedsAttention =
    intervention.status === 'no_fallback_power' ||
    intervention.status === 'fallback_cannot_protect' ||
    intervention.status === 'existing_infeasible';

  return (
    <details
      className="mt-3.5 rounded-lg border border-[#d5dfed] bg-sky-soft/60 px-3.5 py-3 text-[13px] leading-relaxed"
      data-testid="contingency-details"
    >
      <summary className="cursor-pointer font-semibold text-sky">
        What if the expected grid doesn’t arrive?
      </summary>
      <div className="mt-3 grid gap-3 text-ink">
        <p className="m-0 text-[12px] leading-relaxed text-muted">{analysis.summary}</p>

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-lg border border-[#b8d3bf] bg-white/75 p-3">
            <p className="m-0 text-[11px] font-bold tracking-[0.05em] text-leaf uppercase">If the window arrives</p>
            <p className="mt-1 mb-0 text-[12px] text-muted">Recommended plan</p>
            <dl className="mt-2 grid gap-1.5 text-[12px]">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted">Estimated energy cost</dt>
                <dd className="m-0 font-semibold tabular-nums">{formatCost(recommended.cost)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted">Generator runtime</dt>
                <dd className="m-0 font-semibold tabular-nums">{minutesLabel(recommended.genMinutes)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted">Orders on time</dt>
                <dd className="m-0 font-semibold tabular-nums">
                  {recommended.onTime}/{recommended.total}
                </dd>
              </div>
            </dl>
          </div>

          <div
            className={`rounded-lg border p-3 ${
              hasFallbackRisk ? 'border-[#e4b5b0] bg-[#fdf4f2]' : 'border-[#e3c58f] bg-white/75'
            }`}
          >
            <p
              className={`m-0 text-[11px] font-bold tracking-[0.05em] uppercase ${
                hasFallbackRisk ? 'text-brick' : 'text-amber'
              }`}
            >
              If the window fails
            </p>
            <p className="mt-1 mb-0 text-[12px] text-muted">Fallback plan on confirmed sources</p>
            <dl className="mt-2 grid gap-1.5 text-[12px]">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted">Estimated energy cost</dt>
                <dd className="m-0 font-semibold tabular-nums">
                  {formatCost(fallback.cost)}{' '}
                  <span className="block text-right text-[11px] font-normal text-muted">
                    {signedCostDelta(analysis.costDelta)}
                  </span>
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted">Generator runtime</dt>
                <dd className="m-0 font-semibold tabular-nums">
                  {minutesLabel(fallback.genMinutes)}{' '}
                  <span className="block text-right text-[11px] font-normal text-muted">
                    {signedMinutes(analysis.generatorMinutesDelta)}
                  </span>
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-muted">Orders on time</dt>
                <dd className="m-0 font-semibold tabular-nums">
                  {fallback.onTime}/{fallback.total}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {hasFallbackRisk ? (
          <p className="m-0 flex items-start gap-2 rounded-lg bg-brick-soft px-3 py-2.5 text-[12px] leading-relaxed text-[#83312e]">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              <strong>At risk without the expected window:</strong>{' '}
              {fallbackAtRisk
                .map((job) => `${job.name} (${job.fallbackStatus === 'unscheduled' ? 'not scheduled' : 'late'})`)
                .join(', ')}
              {newlyAtRisk.length > 0 ? '. These deadlines are protected in the recommended plan.' : '.'}
            </span>
          </p>
        ) : intervention.status === 'existing_infeasible' ? (
          <p className="m-0 flex items-start gap-2 rounded-lg bg-amber-soft px-3 py-2.5 text-[12px] leading-relaxed text-amber">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              No pending order is newly at risk in the fallback, but the current plan already misses a deadline.
              PowerBatch will not report a reassuring intervention time for an already-infeasible workload.
            </span>
          </p>
        ) : (
          <p className="m-0 rounded-lg bg-leaf-soft/70 px-3 py-2 text-[12px] leading-relaxed text-leaf">
            No customer deadlines are at risk if the expected window fails. The fallback plan still meets every
            deadline using confirmed sources.
          </p>
        )}

        <div
          className={`rounded-lg border p-3 ${
            interventionNeedsAttention ? 'border-[#e4b5b0] bg-[#fdf4f2]' : 'border-[#c4d3e6] bg-white/75'
          }`}
          data-testid="intervention-box"
        >
          <p className="m-0 flex items-center gap-1.5 text-[11px] font-bold tracking-[0.05em] text-muted uppercase">
            {intervention.status === 'available' ? (
              <Clock3 size={13} aria-hidden="true" />
            ) : (
              <ShieldAlert size={13} aria-hidden="true" />
            )}
            Latest safe generator start
          </p>
          <p className="mt-1.5 mb-0 text-[13px] leading-relaxed font-semibold text-ink">
            {intervention.minutes !== null ? (
              <>
                {clock(intervention.minutes)}{' '}
                <span className="font-normal text-muted">· if the expected grid has not arrived by then</span>
              </>
            ) : (
              'No safe generator start time reported'
            )}
          </p>
          <p className="mt-1 mb-0 text-[12px] leading-relaxed text-muted">{intervention.explanation}</p>
        </div>

        <div className="text-[12px] leading-relaxed text-muted">
          <p className="m-0 flex items-center gap-1.5 font-semibold text-ink">
            <Info size={13} aria-hidden="true" /> How this is calculated
          </p>
          <ul className="mt-1 mb-0 grid list-disc gap-1 pl-4">
            {intervention.assumptions.map((assumption) => (
              <li key={assumption}>{assumption}</li>
            ))}
          </ul>
          <p className="mt-1.5 mb-0 text-[11px]">
            Expected grid times are assumptions, not an electricity forecast. Generator and grid costs are estimates
            under your configured rates.
          </p>
        </div>
      </div>
    </details>
  );
}
