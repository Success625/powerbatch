'use client';

import { CalendarClock, ShieldCheck, Sparkles } from 'lucide-react';
import { clock, formatCost } from '@/lib/format';
import type {
  AcceptanceAssessment,
  AlternativeDeadlinePlan,
  OrderNegotiation,
} from '@/lib/types';

function signedCost(numerator: number): string {
  if (numerator === 0) return formatCost(0);
  return `${numerator > 0 ? '+' : '−'}${formatCost(Math.abs(numerator))}`;
}

function sameDeadlineVector(a: AlternativeDeadlinePlan, b: AlternativeDeadlinePlan): boolean {
  const keys = new Set([...Object.keys(a.deadlines), ...Object.keys(b.deadlines)]);
  for (const key of keys) {
    if (a.deadlines[key] !== b.deadlines[key]) return false;
  }
  return true;
}

function planSummary(plan: AlternativeDeadlinePlan): string {
  if (plan.items.length === 1) return clock(plan.items[0].alternativeDue);
  const times = new Set(plan.items.map((item) => item.alternativeDue));
  if (times.size === 1) return clock(plan.items[0].alternativeDue);
  return plan.items.map((item) => `${clock(item.alternativeDue)}`).join(', ');
}

function DeadlineRows({ plan }: { plan: AlternativeDeadlinePlan }) {
  return (
    <ul className="mt-2 mb-0 grid list-none gap-1.5 p-0 text-[12px]">
      {plan.items.map((item) => (
        <li key={item.jobId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
          <span className="font-semibold text-ink">{item.name}</span>
          <span className="text-muted tabular-nums">
            {item.moved ? (
              <>
                <span className="line-through decoration-[#9b6b4a]">{clock(item.requestedDue)}</span>
                {' → '}
                <strong className="font-semibold text-ink">{clock(item.alternativeDue)}</strong>
              </>
            ) : (
              <>Keeps {clock(item.requestedDue)}</>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function PlanOption({
  plan,
  primary,
  onAdopt,
}: {
  plan: AlternativeDeadlinePlan;
  primary: boolean;
  onAdopt: () => void;
}) {
  const movedCount = plan.items.filter((item) => item.moved).length;
  const conditional = plan.scenario === 'conditional';
  const label =
    plan.items.length === 1
      ? conditional
        ? `Use conditional deadline · ${planSummary(plan)}`
        : `Use suggested deadline · ${planSummary(plan)}`
      : movedCount === 1
        ? conditional
          ? 'Use conditional deadlines'
          : 'Use suggested deadlines'
        : conditional
          ? 'Use conditional deadlines'
          : 'Use suggested deadlines';

  return (
    <div className={primary ? '' : 'mt-3 border-t border-black/10 pt-3'}>
      {!primary ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-leaf">
              <ShieldCheck size={14} aria-hidden="true" /> Confirmed-power option
            </span>
            <span className="text-[11px] text-muted">Works without the expected grid window</span>
          </div>
          <DeadlineRows plan={plan} />
        </>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <span className="text-muted">
          {plan.additionalCost !== null ? (
            <>
              Extra estimated energy cost:{' '}
              <strong className="font-semibold text-ink">{signedCost(plan.additionalCost)}</strong>
            </>
          ) : (
            'Included in the reassessed plan'
          )}
          {plan.additionalGeneratorMinutes > 0
            ? ` · +${plan.additionalGeneratorMinutes} min generator time`
            : ''}
        </span>
      </div>
      {primary ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-primary min-h-[38px] px-3 py-2 text-[12px]"
            onClick={onAdopt}
          >
            <CalendarClock size={15} aria-hidden="true" />
            {label}
          </button>
          <span className="text-[11px] leading-relaxed text-muted">
            Updates the draft only. You review the reassessed result before adding.
          </span>
        </div>
      ) : (
        <div className="mt-2">
          <button
            type="button"
            className="btn btn-subtle min-h-[36px] px-3 py-1.5 text-[12px]"
            onClick={onAdopt}
          >
            <ShieldCheck size={14} aria-hidden="true" />
            Use confirmed {plan.items.length === 1 ? 'deadline' : 'deadlines'} · {planSummary(plan)}
          </button>
        </div>
      )}
    </div>
  );
}

/** Deadline negotiation options shown inside the existing acceptance card. */
export function NegotiationCard({
  assessment,
  negotiation,
  adoptedNotice,
  onAdoptDeadline,
}: {
  assessment: AcceptanceAssessment;
  negotiation: OrderNegotiation;
  adoptedNotice?: string | null;
  onAdoptDeadline: (plan: AlternativeDeadlinePlan) => void;
}) {
  if (assessment.outcome === 'accept' || assessment.outcome === 'accept_conditional') return null;

  const recommended = negotiation.recommended;
  const hasMove = recommended?.items.some((item) => item.moved) ?? false;
  const batch = assessment.items.length > 1;

  if (!recommended || !hasMove) {
    return (
      <section
        className="mt-3.5 rounded-xl border border-[#e3c58f] bg-white/70 p-3.5"
        aria-label="Deadline negotiation"
      >
        <div className="flex items-start gap-2.5">
          <CalendarClock size={17} className="mt-0.5 shrink-0 text-amber" aria-hidden="true" />
          <div>
            <h3 className="m-0 text-[13px] font-bold text-ink">No later deadline fits today.</h3>
            <p className="mt-1 mb-0 text-[12px] leading-relaxed text-ink">
              {negotiation.noAlternativeReason ??
                'There is no later time within today’s working hours that protects every existing customer commitment.'}
            </p>
            <p className="mt-1.5 mb-0 text-[11px] leading-relaxed text-muted">
              No alternative time is offered or applied. You can adjust the order, power settings or discuss another
              day with the customer.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const conditionalRecommended = recommended.scenario === 'conditional';
  const confirmedOption =
    negotiation.confirmed &&
    negotiation.confirmed.items.some((item) => item.moved) &&
    !sameDeadlineVector(negotiation.confirmed, recommended)
      ? negotiation.confirmed
      : null;
  const delayedCount = recommended.delayedExisting.length;

  return (
    <section
      className={`mt-3.5 rounded-xl border p-3.5 ${
        conditionalRecommended ? 'border-[#c4d3e6] bg-[#f5f8fc]' : 'border-[#b8d3bf] bg-white/75'
      }`}
      aria-label="Deadline negotiation"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-bold ${
            conditionalRecommended ? 'bg-sky text-white' : 'bg-leaf text-white'
          }`}
        >
          {conditionalRecommended ? (
            <Sparkles size={13} aria-hidden="true" />
          ) : (
            <ShieldCheck size={13} aria-hidden="true" />
          )}
          {conditionalRecommended ? 'Conditional alternative' : 'Confirmed alternative'}
        </span>
        {conditionalRecommended ? (
          <span className="text-[11px] font-semibold text-sky">Depends on expected grid power</span>
        ) : (
          <span className="text-[11px] font-semibold text-leaf">Works on confirmed power</span>
        )}
      </div>

      <h3 className="mt-2.5 mb-1 text-[15px] leading-snug font-bold text-ink">
        {assessment.outcome === 'review'
          ? batch
            ? 'Offer later deadlines that keep existing orders safe.'
            : 'Offer a later time that keeps existing orders safe.'
          : conditionalRecommended
            ? 'A later time may work if the expected grid arrives.'
            : batch
              ? 'Offer later deadlines that still protect every commitment.'
              : 'Offer the earliest later time that protects existing orders.'}
      </h3>
      <p className="mt-1 mb-0 text-[12px] leading-relaxed text-muted">
        Existing customer deadlines stay protected
        {delayedCount > 0 ? `; ${delayedCount} existing ${delayedCount === 1 ? 'job finishes' : 'jobs finish'} later but still on time` : ''}
        . {conditionalRecommended ? 'This time is not guaranteed — it depends on the expected grid window.' : 'These times were validated on confirmed power alone.'}
      </p>

      <DeadlineRows plan={recommended} />

      <PlanOption plan={recommended} primary onAdopt={() => onAdoptDeadline(recommended)} />

      {conditionalRecommended && confirmedOption ? (
        <PlanOption plan={confirmedOption} primary={false} onAdopt={() => onAdoptDeadline(confirmedOption)} />
      ) : null}

      {adoptedNotice ? (
        <p
          className="mt-3 mb-0 rounded-lg bg-leaf-soft px-3 py-2 text-[12px] leading-relaxed text-leaf"
          role="status"
        >
          {adoptedNotice}
        </p>
      ) : null}
    </section>
  );
}
