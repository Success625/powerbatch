'use client';

import { AlertTriangle, CheckCircle2, Clock3, XCircle } from 'lucide-react';
import { clock, formatCost, minutesLabel, pluralize } from '@/lib/format';
import { sourceName } from '@/lib/story';
import { CustomerReplyAssistant } from './CustomerReplyAssistant';
import { NegotiationCard } from './NegotiationCard';
import type {
  AcceptanceAssessment,
  AcceptanceOutcome,
  AlternativeDeadlinePlan,
  OrderNegotiation,
} from '@/lib/types';

const outcomeMeta: Record<
  AcceptanceOutcome,
  { label: string; wrapper: string; badge: string; icon: typeof CheckCircle2 }
> = {
  accept: {
    label: 'Can accept',
    wrapper: 'border-[#b8d3bf] bg-[#f1f8f1]',
    badge: 'bg-leaf text-white',
    icon: CheckCircle2,
  },
  accept_conditional: {
    label: 'If grid arrives',
    wrapper: 'border-[#c4d3e6] bg-[#f2f6fb]',
    badge: 'bg-sky text-white',
    icon: Clock3,
  },
  review: {
    label: 'Needs review',
    wrapper: 'border-[#e3c58f] bg-[#fdf6e8]',
    badge: 'bg-amber text-white',
    icon: AlertTriangle,
  },
  cannot_meet: {
    label: 'Cannot meet deadline',
    wrapper: 'border-[#e4b5b0] bg-[#fdf1ef]',
    badge: 'bg-brick text-white',
    icon: XCircle,
  },
};

function signedCost(numerator: number): string {
  if (numerator === 0) return formatCost(0);
  return `${numerator > 0 ? '+' : '−'}${formatCost(Math.abs(numerator))}`;
}

export function AssessmentCard({
  assessment,
  negotiation = null,
  adoptedNotice = null,
  onAdoptDeadline,
}: {
  assessment: AcceptanceAssessment;
  negotiation?: OrderNegotiation | null;
  adoptedNotice?: string | null;
  onAdoptDeadline?: (plan: AlternativeDeadlinePlan) => void;
}) {
  const meta = outcomeMeta[assessment.outcome];
  const Icon = meta.icon;
  const count = assessment.items.length;
  const usesConfirmedDelta =
    assessment.outcome === 'accept' && assessment.safeAdditionalCost !== null;
  const primaryExtra = usesConfirmedDelta
    ? assessment.safeAdditionalCost
    : assessment.additionalCost;
  const costBefore = usesConfirmedDelta ? assessment.existingSafe.cost : assessment.existing.cost;
  const costAfter = usesConfirmedDelta ? assessment.safeWithOrder.cost : assessment.withOrder.cost;
  const extraLabel =
    assessment.outcome === 'accept'
      ? 'Estimated extra energy cost'
      : assessment.outcome === 'accept_conditional'
        ? 'Extra estimated energy cost if the grid arrives'
        : assessment.outcome === 'cannot_meet'
          ? 'Extra energy cost if added anyway'
          : 'Net change in estimated energy cost';
  const orderPhrase = count > 1 ? 'these orders' : 'this order';

  return (
    <section className={`rounded-xl border p-4 ${meta.wrapper}`} aria-label="Order acceptance assessment">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-bold ${meta.badge}`}>
          <Icon size={13} aria-hidden="true" />
          {meta.label}
        </span>
        {assessment.dependsOnAssumed ? (
          <span className="text-[11px] font-semibold text-sky">Depends on expected grid power</span>
        ) : assessment.outcome === 'accept' ? (
          <span className="text-[11px] font-semibold text-leaf">Works on confirmed power</span>
        ) : null}
        {assessment.existingConditional && assessment.outcome !== 'cannot_meet' ? (
          <span className="text-[11px] font-semibold text-muted">Existing plan still uses expected grid power</span>
        ) : null}
        {assessment.outcome === 'accept' && assessment.withOrder.conditional ? (
          <span className="text-[11px] font-semibold text-muted">
            Cheapest plan uses expected grid; confirmed power also works
          </span>
        ) : null}
      </div>

      <h3 className="mt-2.5 mb-1 text-[17px] leading-snug font-bold text-ink">{assessment.headline}</h3>
      {assessment.reasons.length > 0 ? (
        <ul className="mt-2 mb-0 grid list-disc gap-1 pl-5 text-[13px] leading-relaxed text-ink">
          {assessment.reasons.map((reason, index) => (
            <li key={index}>{reason}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 mb-0 text-[13px] leading-relaxed text-muted">{assessment.explanation}</p>
      )}

      {assessment.items.length > 0 ? (
        <div className="mt-3.5 grid gap-1.5">
          {assessment.items.map((item) => (
            <div
              key={item.jobId}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-white/70 px-3 py-2 text-[12px]"
            >
              <span className="font-semibold text-ink">{item.name}</span>
              <span className="text-muted">
                {item.scheduled && item.block ? (
                  <>
                    {item.onTime ? 'On time' : 'After deadline'} · {clock(item.block.start)}–{clock(item.block.end)} on{' '}
                    {sourceName(item.block).toLowerCase()}
                  </>
                ) : item.earliest ? (
                  <>
                    Not scheduled · earliest possible {clock(item.earliest.start)}–{clock(item.earliest.end)}
                  </>
                ) : (
                  'Not scheduled'
                )}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <dl className="mt-4 grid gap-3 border-t border-black/10 pt-3.5 text-[12px] sm:grid-cols-2">
        <div>
          <dt className="font-semibold text-muted">On-time orders</dt>
          <dd className="mt-0.5 mb-0 text-[13px] font-semibold text-ink">
            {assessment.withOrder.onTime}/{assessment.withOrder.total} with {orderPhrase}
            <span className="block text-[11px] font-normal text-muted">
              Before: {assessment.existing.onTime}/{assessment.existing.total}
            </span>
          </dd>
        </div>

        {primaryExtra !== null && assessment.outcome !== 'cannot_meet' ? (
          <div>
            <dt className="font-semibold text-muted">{extraLabel}</dt>
            <dd className="mt-0.5 mb-0 text-[13px] font-semibold text-ink">
              {signedCost(primaryExtra)}
              <span className="block text-[11px] font-normal text-muted">
                {usesConfirmedDelta ? 'Confirmed-power estimate' : 'Plan energy estimate'} {formatCost(costBefore)} →{' '}
                {formatCost(costAfter)}
                {assessment.worsenedExisting.length > 0 ? ' — not a like-for-like saving while existing work is dropped.' : ''}
              </span>
            </dd>
          </div>
        ) : null}

        {count === 1 && assessment.items[0]?.earliest ? (
          <div>
            <dt className="font-semibold text-muted">Earliest feasible completion</dt>
            <dd className="mt-0.5 mb-0 text-[13px] font-semibold text-ink">
              {clock(assessment.items[0].earliest.start)}–{clock(assessment.items[0].earliest.end)}
              <span className="block text-[11px] font-normal text-muted">
                {sourceName(assessment.items[0].earliest).toLowerCase()}
                {assessment.items[0].earliest.conditional ? ' (if expected window arrives)' : ''} ·{' '}
                {minutesLabel(assessment.items[0].earliest.end - assessment.items[0].earliest.start)}
              </span>
            </dd>
          </div>
        ) : null}

        <div className="sm:col-span-2">
          <dt className="font-semibold text-muted">Effect on existing jobs</dt>
          <dd className="mt-0.5 mb-0 text-[13px] leading-relaxed text-ink">
            {assessment.worsenedExisting.length > 0 ? (
              <>
                <span className="font-semibold">
                  {pluralize(assessment.worsenedExisting.length, 'existing job')} would be worse off:
                </span>{' '}
                {assessment.worsenedExisting
                  .map((change) => `${change.name} (${change.after === 'unscheduled' ? 'not scheduled' : 'late'})`)
                  .join(', ')}
                .
              </>
            ) : assessment.delayedExisting.length > 0 ? (
              <>
                Existing deadlines are still met, but{' '}
                {assessment.delayedExisting
                  .map(
                    (change) =>
                      `${change.name} finishes later (${change.beforeEnd != null ? clock(change.beforeEnd) : '—'} → ${
                        change.afterEnd != null ? clock(change.afterEnd) : '—'
                      })`,
                  )
                  .join('; ')}
                .
              </>
            ) : (
              'No existing deadlines are affected.'
            )}
            {assessment.existingIssues.late.length + assessment.existingIssues.unscheduled.length > 0 ? (
              <span className="block text-[11px] text-muted">
                Already at risk before this order:{' '}
                {[...assessment.existingIssues.late, ...assessment.existingIssues.unscheduled].join(', ')}. This was
                not caused by the new order.
              </span>
            ) : null}
          </dd>
        </div>
      </dl>

      {negotiation && onAdoptDeadline && assessment.outcome !== 'accept' && assessment.outcome !== 'accept_conditional' ? (
        <NegotiationCard
          assessment={assessment}
          negotiation={negotiation}
          adoptedNotice={adoptedNotice}
          onAdoptDeadline={onAdoptDeadline}
        />
      ) : adoptedNotice ? (
        <p
          className="mt-3.5 mb-0 rounded-lg bg-leaf-soft px-3 py-2 text-[12px] leading-relaxed text-leaf"
          role="status"
        >
          {adoptedNotice}
        </p>
      ) : null}

      <CustomerReplyAssistant assessment={assessment} negotiation={negotiation} />
    </section>
  );
}
