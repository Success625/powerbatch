'use client';

import { AlertTriangle, Clock3 } from 'lucide-react';
import { ProductionTimeline } from './ProductionTimeline';
import { ContingencyDetails } from './ContingencyDetails';
import { clock, pluralize, time } from '@/lib/format';
import { sourceName, sourceTone } from '@/lib/story';
import type { ContingencyAnalysis, PlanMetrics, WorkspaceState } from '@/lib/types';

export function OrderOfWorkPanel({
  state,
  plan,
  contingency = null,
}: {
  state: WorkspaceState;
  plan: PlanMetrics;
  contingency?: ContingencyAnalysis | null;
}) {
  const risk = plan.unscheduled.length + plan.late.length;
  const orders = state.jobs.length;

  return (
    <section className="panel" aria-labelledby="schedule-title">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 id="schedule-title" className="panel-title">
            Today’s schedule
          </h2>
          <p className="mt-1 mb-0 text-[13px] text-muted">
            {plan.blocks.length ? `${pluralize(plan.blocks.length, 'job')} in the plan` : 'Nothing scheduled yet'}
          </p>
        </div>
        <span className={`tag ${risk ? 'tag-late' : plan.conditional ? 'tag-assumed' : 'tag-confirmed'}`}>
          {risk ? pluralize(risk, 'at-risk job') : plan.conditional ? 'Conditional plan' : 'Plan ready'}
        </span>
      </div>

      {plan.blocks.length > 0 ? <ProductionTimeline state={state} plan={plan} /> : null}

      <div className="grid">
        {plan.blocks.length > 0 ? (
          plan.blocks.map((block) => {
            const tone = sourceTone(block);
            const tagClass =
              tone === 'generator' ? 'tag-generator' : tone === 'assumed' ? 'tag-assumed' : 'tag-confirmed';
            const volume =
              block.quantity && block.pagesPerDocument
                ? `${block.quantity} copies × ${block.pagesPerDocument} pages`
                : block.quantity
                  ? `${block.quantity} copies`
                  : null;
            const meta = [
              block.customer,
              volume,
              block.onTime ? `Due ${clock(block.due)}` : `After ${clock(block.due)} deadline`,
              `${block.end - block.start} min`,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <div
                key={block.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 border-t border-line py-3 min-[390px]:grid-cols-[78px_minmax(0,1fr)_auto] sm:grid-cols-[95px_minmax(0,1fr)_auto] sm:gap-2.5"
              >
                <span className="col-span-full text-[12px] text-muted tabular-nums min-[390px]:col-span-1">
                  {time(block.start)}–{time(block.end)}
                </span>
                <span className="min-w-0 text-[14px] leading-snug font-[630] break-words">
                  {block.name}
                  <small className={`mt-0.5 block text-[11px] font-normal ${block.onTime ? 'text-muted' : 'text-brick'}`}>
                    {meta}
                  </small>
                </span>
                <span className={`tag ${tagClass}`}>{sourceName(block)}</span>
              </div>
            );
          })
        ) : (
          <div className="px-0.5 py-5 text-[14px] leading-relaxed text-muted">
            <h3 className="mt-0 mb-1.5 text-[16px] font-semibold text-ink">
              {orders ? 'These jobs don’t fit the current constraints.' : 'All clear.'}
            </h3>
            <p className="m-0">
              {orders
                ? 'Change the power or working-time settings to see whether a plan becomes possible.'
                : state.completed.length
                  ? 'Everything for today is finished. Add another order if more work comes in.'
                  : 'Add the next customer order when it comes in.'}
            </p>
          </div>
        )}
      </div>

      {plan.unscheduled.length > 0 ? (
        <p className="mt-3 mb-0 flex items-start gap-2 rounded-lg bg-brick-soft px-3.5 py-3 text-[13px] leading-relaxed text-[#83312e]">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            <strong>Not scheduled:</strong> {plan.unscheduled.map((job) => job.name).join(', ')}. There is not enough
            compatible time and power.
          </span>
        </p>
      ) : null}

      {plan.late.length > 0 ? (
        <p className="mt-3 mb-0 flex items-start gap-2 rounded-lg bg-brick-soft px-3.5 py-3 text-[13px] leading-relaxed text-[#83312e]">
          <Clock3 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            <strong>After the deadline:</strong> {plan.late.map((block) => block.name).join(', ')}. Speak with these
            customers before confirming delivery.
          </span>
        </p>
      ) : null}

      {plan.conditional ? (
        <div className="mt-3.5 rounded-lg bg-sky-soft px-3.5 py-3 text-[13px] leading-relaxed text-sky">
          Jobs marked <strong>Expected grid</strong> depend on the expected grid window. That window is not an
          electricity forecast.
        </div>
      ) : null}

      {contingency ? <ContingencyDetails analysis={contingency} /> : null}
    </section>
  );
}
