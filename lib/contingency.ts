/**
 * Deterministic power-contingency analysis and latest-safe generator intervention timing.
 * Pure module: no React, Next.js, network, storage or AI calls.
 * All scheduling and feasibility decisions come from the real planner optimizer.
 */
import type {
  ContingencyAnalysis,
  ContingencyJobRisk,
  JobRiskStatus,
  LatestSafeIntervention,
  PlanMetrics,
  PlannerState,
} from './types';
import { SLOT_MINUTES } from './types';
import { optimize, summarizePlan, validate } from './planner';
import { clock, formatCost, minutesLabel, pluralize } from './format';

const SLOT = SLOT_MINUTES;

const roundUpToSlot = (minutes: number): number => Math.ceil(minutes / SLOT) * SLOT;
const roundDownToSlot = (minutes: number): number => Math.floor(minutes / SLOT) * SLOT;

function listNames(names: string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  if (quoted.length <= 1) return quoted.join('');
  if (quoted.length === 2) return `${quoted[0]} and ${quoted[1]}`;
  return `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}

function joinClauses(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

interface JobRiskState {
  status: JobRiskStatus;
  end: number | null;
}

const UNSCHEDULED: JobRiskState = { status: 'unscheduled', end: null };

function statusByJob(plan: PlanMetrics): Map<string, JobRiskState> {
  const map = new Map<string, JobRiskState>();
  for (const block of plan.blocks) {
    map.set(block.id, { status: block.onTime ? 'on_time' : 'late', end: block.end });
  }
  for (const job of plan.unscheduled) {
    map.set(job.id, UNSCHEDULED);
  }
  return map;
}

function protectsAllPending(plan: PlanMetrics): boolean {
  return plan.late.length === 0 && plan.unscheduled.length === 0;
}

function jobRisks(
  state: PlannerState,
  recommended: PlanMetrics,
  fallback: PlanMetrics,
): ContingencyJobRisk[] {
  const recommendedMap = statusByJob(recommended);
  const fallbackMap = statusByJob(fallback);
  return state.jobs.map((job) => {
    const before = recommendedMap.get(job.id) ?? UNSCHEDULED;
    const after = fallbackMap.get(job.id) ?? UNSCHEDULED;
    return {
      id: job.id,
      name: job.name,
      recommendedStatus: before.status,
      fallbackStatus: after.status,
      recommendedEnd: before.end,
      fallbackEnd: after.end,
    };
  });
}

function describePlanRisk(state: PlannerState, plan: PlanMetrics): string {
  const statuses = statusByJob(plan);
  const details: string[] = [];
  for (const job of state.jobs) {
    const risk = statuses.get(job.id) ?? UNSCHEDULED;
    if (risk.status === 'late') {
      details.push(
        risk.end !== null
          ? `"${job.name}" (late, finishes ${clock(risk.end)})`
          : `"${job.name}" (late)`,
      );
    } else if (risk.status === 'unscheduled') {
      details.push(`"${job.name}" (unscheduled)`);
    }
  }
  return details.length > 0 ? details.join(', ') : 'none';
}

function describeFallbackRisk(risks: ContingencyJobRisk[]): string {
  return joinClauses(
    risks.map((risk) => {
      if (risk.fallbackStatus === 'unscheduled') return `"${risk.name}" may be unscheduled`;
      if (risk.fallbackEnd !== null) {
        return `"${risk.name}" may be late (finishes ${clock(risk.fallbackEnd)})`;
      }
      return `"${risk.name}" may be late`;
    }),
  );
}

function existingIssueClauses(state: PlannerState, recommended: PlanMetrics): string[] {
  const parts: string[] = [];
  for (const block of recommended.late) {
    parts.push(`"${block.name}" is already late`);
  }
  for (const job of recommended.unscheduled) {
    parts.push(`"${job.name}" is already unscheduled`);
  }
  for (const record of state.completed) {
    if (!record.onTime || record.end > record.due) {
      parts.push(`completed job "${record.name}" missed its deadline`);
    }
  }
  return parts;
}

function signedDelta(delta: number, format: (value: number) => string): string {
  if (delta === 0) return 'no change';
  return `${delta > 0 ? '+' : '-'}${format(Math.abs(delta))}`;
}

function assumptionsFor(minutes: number | null, preface?: string): string[] {
  const list: string[] = [];
  if (preface) list.push(preface);
  list.push('The expected grid window fails entirely while confirmed grid windows remain available.');
  list.push(
    minutes === null
      ? 'Generator power is assumed available from the computed switch time onward at the configured hourly rate and is not used for pending jobs before that time; any such time is computed only for pending jobs in this planning state.'
      : `The generator is available from ${clock(minutes)} onward at the configured hourly rate and is not used for pending jobs before ${clock(minutes)}; this time is computed only for pending jobs in this planning state.`,
  );
  list.push(
    'All pending jobs in this planning state must finish on time within working hours on 5-minute slots.',
  );
  list.push('Completed work stays recorded and is not replanned.');
  list.push('One machine runs one job at a time with constant grid and generator rates.');
  list.push(
    'No start-up, switching or fuel costs beyond the configured generator hourly rate are included.',
  );
  return list;
}

function computeIntervention(
  state: PlannerState,
  recommended: PlanMetrics,
  precomputedFallback?: PlanMetrics,
): LatestSafeIntervention {
  const { energy } = state;
  const currentSlot = roundUpToSlot(energy.now);

  if (!recommended.conditional) {
    return {
      status: 'not_applicable',
      minutes: null,
      explanation:
        'The recommended plan does not depend on an expected grid window, so there is no contingency switch time to calculate.',
      assumptions: assumptionsFor(
        null,
        'No expected grid window is relied on by the recommended plan, so no generator switch time is calculated.',
      ),
      atLimit: null,
      withoutGenerator: null,
    };
  }

  const issues = existingIssueClauses(state, recommended);
  if (recommended.late.length > 0 || recommended.unscheduled.length > 0 || issues.length > 0) {
    const issueText = issues.length > 0 ? issues.join('; ') : 'some work is already late or unscheduled';
    return {
      status: 'existing_infeasible',
      minutes: null,
      explanation: `The current workload is already infeasible: ${issueText}. No safe generator switch time can be given for pending jobs in this state.`,
      assumptions: assumptionsFor(
        null,
        'The current workload is already infeasible, so no generator switch time is calculated.',
      ),
      atLimit: null,
      withoutGenerator: null,
    };
  }

  // Confirmed grid sources alone, with the generator switched off.
  const withoutGeneratorPlan = optimize(state, { allowAssumed: false, allowGenerator: false });
  const withoutGenerator = summarizePlan(withoutGeneratorPlan);
  if (protectsAllPending(withoutGeneratorPlan)) {
    return {
      status: 'not_required',
      minutes: null,
      explanation:
        'Confirmed grid power alone can schedule every pending job on time, so no generator switch is needed.',
      assumptions: assumptionsFor(null),
      atLimit: null,
      withoutGenerator,
    };
  }

  if (!energy.generator) {
    return {
      status: 'no_fallback_power',
      minutes: null,
      explanation: `The generator is marked unavailable, and confirmed grid power alone cannot protect every pending deadline. At risk: ${describePlanRisk(state, withoutGeneratorPlan)}.`,
      assumptions: assumptionsFor(null),
      atLimit: null,
      withoutGenerator,
    };
  }

  const fallback = precomputedFallback ?? optimize(state, { allowAssumed: false });
  if (!protectsAllPending(fallback)) {
    return {
      status: 'fallback_cannot_protect',
      minutes: null,
      explanation: `Even with the generator available now, confirmed power cannot protect every pending deadline if the expected grid fails. At risk: ${describePlanRisk(state, fallback)}. No safe generator switch time is available.`,
      assumptions: assumptionsFor(null),
      atLimit: null,
      withoutGenerator,
    };
  }

  // Latest five-minute slot whose generator availability protects every pending deadline.
  // Feasibility is monotone in T because delaying availability cannot improve the plan.
  const first = currentSlot;
  const last = roundDownToSlot(energy.workEnd);
  if (first > last) {
    return {
      status: 'fallback_cannot_protect',
      minutes: null,
      explanation: `Even with the generator available now, confirmed power cannot protect every pending deadline if the expected grid fails. At risk: ${describePlanRisk(state, fallback)}. No safe generator switch time is available.`,
      assumptions: assumptionsFor(null),
      atLimit: null,
      withoutGenerator,
    };
  }

  let low = 0;
  let high = Math.floor((last - first) / SLOT);
  let bestMinutes = first;
  // The fallback optimizer starts at currentSlot; generatorFrom: first behaves identically.
  let bestPlan = fallback;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = first + mid * SLOT;
    const plan =
      candidate === first
        ? bestPlan
        : optimize(state, { allowAssumed: false, generatorFrom: candidate });
    if (protectsAllPending(plan)) {
      bestMinutes = candidate;
      bestPlan = plan;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  if (!protectsAllPending(bestPlan)) {
    return {
      status: 'fallback_cannot_protect',
      minutes: null,
      explanation: `Even with the generator available now, confirmed power cannot protect every pending deadline if the expected grid fails. At risk: ${describePlanRisk(state, fallback)}. No safe generator switch time is available.`,
      assumptions: assumptionsFor(null),
      atLimit: null,
      withoutGenerator,
    };
  }

  const explanation =
    bestMinutes <= currentSlot
      ? `Start the generator now to protect your customer deadlines; the latest safe start time is ${clock(bestMinutes)}.`
      : `If the expected grid has not arrived by ${clock(bestMinutes)}, start the generator to protect your customer deadlines.`;

  return {
    status: 'available',
    minutes: bestMinutes,
    explanation,
    assumptions: assumptionsFor(bestMinutes),
    atLimit: summarizePlan(bestPlan),
    withoutGenerator,
  };
}

/** Latest five-minute time to start confirmed generator backup and protect all pending deadlines. */
export function latestSafeIntervention(state: PlannerState): LatestSafeIntervention {
  validate(state);
  const recommended = optimize(state);
  return computeIntervention(state, recommended);
}

/**
 * Compare the recommended plan (expected grid window available) with the confirmed-only
 * fallback where the expected window fails. Returns null when no expected window is relied on.
 */
export function analyzeContingency(state: PlannerState): ContingencyAnalysis | null {
  validate(state);
  const recommended = optimize(state);
  if (!recommended.conditional) return null;
  const fallback = optimize(state, { allowAssumed: false });

  const costDelta = fallback.cost - recommended.cost;
  const generatorMinutesDelta = fallback.gen - recommended.gen;
  const onTimeDelta = fallback.onTime - recommended.onTime;

  const expectedJobNames = [
    ...new Set(
      recommended.blocks
        .filter((block) => block.status === 'assumed')
        .map((block) => block.name),
    ),
  ];

  const risks = jobRisks(state, recommended, fallback);
  const fallbackAtRisk = risks.filter((risk) => risk.fallbackStatus !== 'on_time');
  const newlyAtRisk = fallbackAtRisk.filter((risk) => risk.recommendedStatus === 'on_time');
  const intervention = computeIntervention(state, recommended, fallback);

  const fallbackRiskDetail =
    fallbackAtRisk.length === 0
      ? 'none'
      : fallbackAtRisk
          .map((risk) => {
            if (risk.fallbackStatus === 'unscheduled') return `"${risk.name}" (unscheduled)`;
            if (risk.fallbackEnd !== null) {
              return `"${risk.name}" (late, finishes ${clock(risk.fallbackEnd)})`;
            }
            return `"${risk.name}" (late)`;
          })
          .join(', ');

  const comparison = [
    `Estimated energy cost: ${formatCost(recommended.cost)} if the expected grid arrives, ${formatCost(fallback.cost)} if it fails (${signedDelta(costDelta, formatCost)}).`,
    `Generator runtime: ${minutesLabel(recommended.gen)} in the recommended plan, ${minutesLabel(fallback.gen)} if it fails (${signedDelta(generatorMinutesDelta, minutesLabel)}).`,
    `Deadlines protected: ${recommended.onTime} of ${pluralize(recommended.total, 'job')} on time if the expected grid arrives, ${fallback.onTime} of ${pluralize(fallback.total, 'job')} on time if it fails.`,
    `Jobs at risk if the expected grid fails: ${fallbackRiskDetail}.`,
    `Recommended intervention: ${intervention.explanation}`,
  ];

  const costPhrase =
    costDelta === 0
      ? `stays at ${formatCost(recommended.cost)}`
      : costDelta > 0
        ? `rises by ${formatCost(costDelta)} from ${formatCost(recommended.cost)} to ${formatCost(fallback.cost)}`
        : `falls by ${formatCost(Math.abs(costDelta))} from ${formatCost(recommended.cost)} to ${formatCost(fallback.cost)}`;
  const generatorPhrase =
    generatorMinutesDelta === 0
      ? `stays at ${minutesLabel(recommended.gen)}`
      : generatorMinutesDelta > 0
        ? `rises by ${minutesLabel(generatorMinutesDelta)} from ${minutesLabel(recommended.gen)} to ${minutesLabel(fallback.gen)}`
        : `falls by ${minutesLabel(Math.abs(generatorMinutesDelta))} from ${minutesLabel(recommended.gen)} to ${minutesLabel(fallback.gen)}`;

  const riskClause =
    fallbackAtRisk.length > 0
      ? `, but ${describeFallbackRisk(fallbackAtRisk)}`
      : intervention.status === 'existing_infeasible'
        ? ', but the current workload is already infeasible'
        : `, but all ${pluralize(fallback.total, 'job')} still finish on time`;

  let interventionClause: string;
  switch (intervention.status) {
    case 'available':
      interventionClause =
        intervention.minutes !== null && intervention.minutes <= roundUpToSlot(state.energy.now)
          ? `start the generator now (${clock(intervention.minutes)})`
          : intervention.minutes !== null
            ? `the latest safe generator start is ${clock(intervention.minutes)}`
            : intervention.explanation;
      break;
    case 'not_required':
      interventionClause =
        'no generator switch is needed because confirmed grid power alone can protect every pending deadline';
      break;
    case 'no_fallback_power':
      interventionClause =
        'the generator is unavailable, so no safe generator switch time is available';
      break;
    case 'fallback_cannot_protect':
      interventionClause = 'no generator switch time can protect every pending deadline';
      break;
    case 'existing_infeasible': {
      const issues = existingIssueClauses(state, recommended);
      interventionClause =
        issues.length > 0
          ? `no safe generator switch time exists because ${joinClauses(issues)}`
          : 'no safe generator switch time exists because existing work is already infeasible';
      break;
    }
    case 'not_applicable':
    default:
      interventionClause = 'no contingency switch time applies';
      break;
  }

  const summary = `The recommended plan relies on the expected grid for ${listNames(expectedJobNames)}; if it fails, estimated energy cost ${costPhrase} and generator runtime ${generatorPhrase}${riskClause}; ${interventionClause}.`;

  return {
    material: true,
    recommended: summarizePlan(recommended),
    fallback: summarizePlan(fallback),
    costDelta,
    generatorMinutesDelta,
    onTimeDelta,
    expectedJobNames,
    fallbackAtRisk,
    newlyAtRisk,
    comparison,
    intervention,
    summary,
  };
}
