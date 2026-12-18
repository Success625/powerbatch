import { clock } from './format';
import type {
  AcceptanceAssessment,
  AlternativeDeadlinePlan,
  OrderNegotiation,
  ProposedOrderResult,
} from './types';

export type CustomerReplyId =
  | 'accept'
  | 'conditional'
  | 'alternative'
  | 'conditional-alternative'
  | 'confirmed-alternative'
  | 'decline';

export interface CustomerReply {
  id: CustomerReplyId;
  label: string;
  text: string;
}

const ACTION_START =
  /^(print|printing|photocopy|photocopying|copy|copies|bind|binding|laminate|lamination|scan|scanning|design|designing|type|typeset|finish|finishing)\b/i;

function lowerFirst(text: string): string {
  if (!text) return text;
  if (/^[A-Z]{2}/.test(text)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Natural customer-facing noun for one order, e.g. "your project document" or "your order". */
export function customerNoun(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || ACTION_START.test(trimmed)) return 'your order';
  return `your ${lowerFirst(trimmed)}`;
}

function joinNatural(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function quotedName(name: string): string {
  return `“${name.trim()}”`;
}

function batchLabel(count: number): string {
  if (count === 2) return 'both orders';
  if (count === 3) return 'all three orders';
  return `all ${count} orders`;
}

function acceptedTime(item: ProposedOrderResult): number {
  return item.block ? item.block.due : 0;
}

function requestedTime(item: ProposedOrderResult): number {
  return item.requestedDue;
}

function acceptedReply(assessment: AcceptanceAssessment): CustomerReply {
  const items = assessment.items;
  let text: string;
  if (items.length === 1) {
    const item = items[0];
    text = `Yes, I can have ${customerNoun(item.name)} ready by ${clock(acceptedTime(item))}.`;
  } else {
    const times = new Set(items.map((item) => acceptedTime(item)));
    if (times.size === 1) {
      text = `Yes, I can have ${batchLabel(items.length)} ready by ${clock(items[0] ? acceptedTime(items[0]) : 0)}.`;
    } else {
      text = `Yes, I can have ${joinNatural(
        items.map((item) => `${quotedName(item.name)} ready by ${clock(acceptedTime(item))}`),
      )}.`;
    }
  }
  return { id: 'accept', label: 'Ready to send', text };
}

function conditionalAcceptedReply(
  assessment: AcceptanceAssessment,
  confirmed: AlternativeDeadlinePlan | null,
): CustomerReply {
  const items = assessment.items;
  const confirmedMoves = confirmed?.items.some((item) => item.moved) ?? false;
  let text: string;

  if (items.length === 1) {
    const item = items[0];
    const noun = customerNoun(item.name);
    const due = acceptedTime(item);
    if (confirmed && confirmedMoves) {
      const fallback = confirmed.items[0];
      text = `I may be able to have ${noun} ready by ${clock(
        due,
      )}, but that depends on power availability. If the expected electricity doesn’t come on, I can have it ready by ${clock(
        fallback.alternativeDue,
      )}. Would that work for you?`;
    } else {
      text = `I may be able to have ${noun} ready by ${clock(
        due,
      )}, but that depends on power availability. I can confirm a later time.`;
    }
  } else if (confirmed && confirmedMoves) {
    const dueTimes = new Set(items.map(acceptedTime));
    const mayPhrase =
      dueTimes.size === 1
        ? `I may be able to have ${batchLabel(items.length)} ready by ${clock(acceptedTime(items[0]))}`
        : `I may be able to have ${joinNatural(
            items.map((item) => `${quotedName(item.name)} ready by ${clock(acceptedTime(item))}`),
          )}`;
    text = `${mayPhrase}, but that depends on power availability. If the expected electricity doesn’t come on, I can have ${joinNatural(
      confirmed.items.map(
        (item) => `${items.length > 1 ? quotedName(item.name) + ' ' : ''}ready by ${clock(item.alternativeDue)}`,
      ),
    )}. Would that work for you?`;
  } else {
    text = `I may be able to have ${batchLabel(items.length)} ready by their requested times, but that depends on power availability. I can confirm a later time.`;
  }
  return { id: 'conditional', label: 'Conditional reply', text };
}

function alternativeItemsPhrase(plan: AlternativeDeadlinePlan): string {
  const items = plan.items;
  if (items.length === 1) {
    return `${customerNoun(items[0].name)} ready by ${clock(items[0].alternativeDue)}`;
  }
  return joinNatural(items.map((item) => `${quotedName(item.name)} ready by ${clock(item.alternativeDue)}`));
}

function alternativeReply(assessment: AcceptanceAssessment, plan: AlternativeDeadlinePlan): string {
  const items = assessment.items;
  const reviewConflict = assessment.outcome === 'review';
  const single = items.length === 1;
  const requested = single ? clock(plan.items[0].requestedDue) : 'their requested times';
  const readyPhrase = alternativeItemsPhrase(plan);

  if (single) {
    const noun = customerNoun(plan.items[0].name);
    return reviewConflict
      ? `I can’t finish ${noun} by ${requested} without delaying another customer’s order, but I can have it ready by ${clock(
          plan.items[0].alternativeDue,
        )}. Would that work for you?`
      : `I won’t be able to finish ${noun} by ${requested}, but I can have it ready by ${clock(
          plan.items[0].alternativeDue,
        )}. Would that work for you?`;
  }
  const batch = batchLabel(items.length);
  return reviewConflict
    ? `I can’t finish ${batch} by the requested times without delaying another customer’s order, but I can have ${readyPhrase}. Would that work for you?`
    : `I won’t be able to finish ${batch} by the requested times, but I can have ${readyPhrase}. Would that work for you?`;
}

function conditionalAlternativeReply(
  assessment: AcceptanceAssessment,
  conditional: AlternativeDeadlinePlan,
  confirmed: AlternativeDeadlinePlan | null,
): string {
  const items = assessment.items;
  const single = items.length === 1;
  const reviewConflict = assessment.outcome === 'review';
  const requested = single ? clock(conditional.items[0].requestedDue) : 'the requested times';
  const conditionalReady = alternativeItemsPhrase(conditional);

  let lead: string;
  if (single) {
    const noun = customerNoun(conditional.items[0].name);
    lead = reviewConflict
      ? `I can’t finish ${noun} by ${requested} without delaying another customer’s order. I may be able to have it ready by ${clock(
          conditional.items[0].alternativeDue,
        )} if the expected electricity comes on.`
      : `I won’t be able to finish ${noun} by ${requested}. I may be able to have it ready by ${clock(
          conditional.items[0].alternativeDue,
        )} if the expected electricity comes on.`;
  } else {
    const batch = batchLabel(items.length);
    lead = reviewConflict
      ? `I can’t finish ${batch} by ${requested} without delaying another customer’s order. I may be able to have ${conditionalReady} if the expected electricity comes on.`
      : `I won’t be able to finish ${batch} by ${requested}. I may be able to have ${conditionalReady} if the expected electricity comes on.`;
  }

  const confirmedMoves = confirmed?.items.some((item) => item.moved) ?? false;
  if (confirmed && confirmedMoves) {
    const fallbackPhrase = single
      ? `it ready by ${clock(confirmed.items[0].alternativeDue)}`
      : alternativeItemsPhrase(confirmed);
    return `${lead} If it doesn’t, I can have ${fallbackPhrase}. Would that work for you?`;
  }
  return `${lead} Otherwise I can’t promise a time today; I can confirm once power is available. Would that work for you?`;
}

function confirmedFallbackReply(assessment: AcceptanceAssessment, confirmed: AlternativeDeadlinePlan): CustomerReply {
  const items = assessment.items;
  const text =
    items.length === 1
      ? `I can have ${customerNoun(confirmed.items[0].name)} ready by ${clock(
          confirmed.items[0].alternativeDue,
        )}. Would that work for you?`
      : `I can have ${alternativeItemsPhrase(confirmed)}. Would that work for you?`;
  return { id: 'confirmed-alternative', label: 'If you need a confirmed time', text };
}

function declineReply(assessment: AcceptanceAssessment): CustomerReply {
  const items = assessment.items;
  const reviewConflict = assessment.outcome === 'review';
  let text: string;
  if (items.length === 1) {
    const item = items[0];
    const noun = customerNoun(item.name);
    const due = clock(requestedTime(item));
    if (reviewConflict) {
      text = `I’m sorry, I can’t finish ${noun} by ${due} without delaying another customer’s order, and I don’t have another time today that I can promise. Could we look at another day?`;
    } else {
      text = `I’m sorry, I can’t finish ${noun} by ${due}. I don’t have another time today that I can promise. Could we look at another day?`;
    }
  } else {
    text = reviewConflict
      ? `I’m sorry, I can’t fit ${batchLabel(items.length)} in today without delaying another customer’s order, and I don’t have another time today that I can promise. Could we look at another day?`
      : `I’m sorry, I can’t fit ${batchLabel(items.length)} in today without missing a deadline, and I don’t have another time today that I can promise. Could we look at another day?`;
  }
  return { id: 'decline', label: 'Unable to fit today', text };
}

function deadlineVectorsDiffer(a: AlternativeDeadlinePlan, b: AlternativeDeadlinePlan): boolean {
  const keys = new Set([...Object.keys(a.deadlines), ...Object.keys(b.deadlines)]);
  for (const key of keys) {
    if (a.deadlines[key] !== b.deadlines[key]) return true;
  }
  return false;
}

/**
 * Deterministic, customer-facing draft replies built only from validated assessment and
 * negotiation results. The owner edits or copies them; nothing is sent automatically.
 */
export function customerReplies(
  assessment: AcceptanceAssessment,
  negotiation: OrderNegotiation | null = null,
): CustomerReply[] {
  if (assessment.items.length === 0) return [];

  if (assessment.outcome === 'accept') {
    return [acceptedReply(assessment)];
  }

  if (assessment.outcome === 'accept_conditional') {
    const confirmed =
      negotiation?.confirmed && negotiation.confirmed.items.some((item) => item.moved)
        ? negotiation.confirmed
        : null;
    return [conditionalAcceptedReply(assessment, confirmed)];
  }

  const recommended = negotiation?.recommended ?? null;
  const hasMove = recommended?.items.some((item) => item.moved) ?? false;
  if (!recommended || !hasMove) {
    return [declineReply(assessment)];
  }

  if (recommended.scenario === 'conditional') {
    const confirmed =
      negotiation?.confirmed &&
      negotiation.confirmed.items.some((item) => item.moved) &&
      deadlineVectorsDiffer(negotiation.confirmed, recommended)
        ? negotiation.confirmed
        : null;
    const replies: CustomerReply[] = [
      {
        id: 'conditional-alternative',
        label: 'Conditional alternative reply',
        text: conditionalAlternativeReply(assessment, recommended, confirmed),
      },
    ];
    if (confirmed) replies.push(confirmedFallbackReply(assessment, confirmed));
    return replies;
  }

  return [
    {
      id: 'alternative',
      label: 'Suggested reply',
      text: alternativeReply(assessment, recommended),
    },
  ];
}
