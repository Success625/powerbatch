/**
 * Pure deterministic deadline negotiation for one order or a batch.
 * Every offered deadline is validated by rerunning the real planner optimizer
 * while preserving existing on-time commitments. No React, Next.js, network or LLM code.
 */
import type {
  AlternativeDeadlineItem,
  AlternativeDeadlinePlan,
  Job,
  JobRiskChange,
  JobRiskStatus,
  OrderNegotiation,
  PlanMetrics,
  PlannerState,
  PlannedBlock,
} from './types';
import { SLOT_MINUTES } from './types';
import { optimize, summarizePlan, validate } from './planner';
import { clock, formatCost } from './format';

const SLOT = SLOT_MINUTES;
/** Latest minute in a day; deadlines cannot extend past midnight into another day. */
const DAY_END_MINUTES = 1440;

type Scenario = AlternativeDeadlinePlan['scenario'];

interface ScenarioResult {
  dues: Record<string, number>;
  plan: PlanMetrics;
}

const RISK_RANK: Record<JobRiskStatus, number> = {
  on_time: 2,
  late: 1,
  unscheduled: 0,
};

function blockMap(blocks: PlannedBlock[]): Map<string, PlannedBlock> {
  return new Map(blocks.map((block) => [block.id, block]));
}

function riskStatus(blocks: Map<string, PlannedBlock>, id: string): JobRiskStatus {
  const block = blocks.get(id);
  if (!block) return 'unscheduled';
  return block.onTime ? 'on_time' : 'late';
}

function listNames(names: string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  if (quoted.length <= 1) return quoted.join('');
  if (quoted.length === 2) return `${quoted[0]} and ${quoted[1]}`;
  return `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}

function ceilSlot(minutes: number): number {
  return Math.ceil(minutes / SLOT) * SLOT;
}

function candidateState(
  state: PlannerState,
  proposedJobs: Job[],
  dues: Record<string, number>,
): PlannerState {
  return {
    ...state,
    jobs: [...state.jobs, ...proposedJobs.map((job) => ({ ...job, due: dues[job.id] }))],
  };
}

function assumedJobNames(plan: PlanMetrics): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const block of plan.blocks) {
    if (block.status !== 'assumed' || seen.has(block.name)) continue;
    seen.add(block.name);
    names.push(block.name);
  }
  return names;
}

/**
 * Find the earliest validated deadlines for one order or batch within today's horizon.
 * Deadlines are minimised lexicographically in input draft order; existing jobs that were
 * on time in the existing recommended plan must stay on time and no existing job may worsen.
 */
export function negotiateOrder(
  state: PlannerState,
  proposed: Job | Job[],
): OrderNegotiation {
  const proposedJobs = Array.isArray(proposed) ? proposed : proposed ? [proposed] : [];
  if (proposedJobs.length === 0) throw new Error('Add an order to check.');
  validate(state);
  validate({ ...state, jobs: [...state.jobs, ...proposedJobs] });

  const existingOverall = optimize(state);
  const existingOverallBlocks = blockMap(existingOverall.blocks);
  const baselineRisk = new Map<string, JobRiskStatus>();
  for (const job of state.jobs) {
    baselineRisk.set(job.id, riskStatus(existingOverallBlocks, job.id));
  }
  const baselineOnTimeIds = state.jobs
    .filter((job) => baselineRisk.get(job.id) === 'on_time')
    .map((job) => job.id);
  const baselineOnTimeNames = state.jobs
    .filter((job) => baselineRisk.get(job.id) === 'on_time')
    .map((job) => job.name);
  const baselineLateNames = existingOverall.late.map((block) => block.name);
  const baselineUnscheduledNames = existingOverall.unscheduled.map((job) => job.name);
  const isBatch = proposedJobs.length > 1;
  const subject = isBatch ? 'these orders' : 'this order';

  const horizonEnd = Math.min(state.energy.workEnd, DAY_END_MINUTES);
  const lastSlot = Math.floor(horizonEnd / SLOT) * SLOT;
  const relaxedDues: Record<string, number> = {};
  const requestedDues: Record<string, number> = {};
  for (const job of proposedJobs) {
    requestedDues[job.id] = job.due;
    relaxedDues[job.id] = Math.max(job.due, lastSlot);
  }

  const validatePlan = (plan: PlanMetrics): boolean => {
    const blocks = blockMap(plan.blocks);
    for (const job of proposedJobs) {
      const block = blocks.get(job.id);
      if (!block || !block.onTime) return false;
    }
    for (const job of state.jobs) {
      const before = baselineRisk.get(job.id)!;
      const after = riskStatus(blocks, job.id);
      if (RISK_RANK[after] < RISK_RANK[before]) return false;
    }
    return true;
  };

  const checkPlan = (
    allowAssumed: boolean,
    dues: Record<string, number>,
  ): PlanMetrics | null => {
    const plan = optimize(candidateState(state, proposedJobs, dues), {
      allowAssumed,
      preserveOnTime: baselineOnTimeIds,
    });
    return validatePlan(plan) ? plan : null;
  };

  const cleanBaseline = existingOverall.late.length === 0;

  function searchScenario(allowAssumed: boolean): ScenarioResult | null {
    const cache = new Map<string, PlanMetrics>();
    const keyOf = (dues: Record<string, number>): string =>
      proposedJobs.map((job) => dues[job.id]).join(',');
    const getPlan = (dues: Record<string, number>): PlanMetrics => {
      const key = keyOf(dues);
      const cached = cache.get(key);
      if (cached) return cached;
      const plan = optimize(candidateState(state, proposedJobs, dues), {
        allowAssumed,
        preserveOnTime: baselineOnTimeIds,
      });
      cache.set(key, plan);
      return plan;
    };
    const evaluate = (dues: Record<string, number>): PlanMetrics | null => {
      const plan = getPlan(dues);
      return validatePlan(plan) ? plan : null;
    };

    // Keep every requested deadline when they can all be met together.
    const requestedPlan = evaluate(requestedDues);
    if (requestedPlan) {
      return { dues: { ...requestedDues }, plan: requestedPlan };
    }

    const currentDues: Record<string, number> = { ...relaxedDues };
    let currentPlan: PlanMetrics | null = null;

    for (let index = 0; index < proposedJobs.length; index++) {
      const job = proposedJobs[index];
      const requestedAttempt: Record<string, number> = { ...currentDues, [job.id]: job.due };
      const attemptPlan = getPlan(requestedAttempt);

      // Keep this order's requested deadline if earlier locked orders still allow it.
      if (validatePlan(attemptPlan)) {
        currentDues[job.id] = job.due;
        currentPlan = attemptPlan;
        continue;
      }

      // When existing work has no late blocks, the attempt plan's only late block is
      // this order and tardiness minimisation makes its completion the earliest feasible
      // deadline for this step. The later full-vector validation still reruns optimize.
      if (cleanBaseline) {
        const attemptBlocks = blockMap(attemptPlan.blocks);
        const currentBlock = attemptBlocks.get(job.id);
        const otherProposedPlanned = proposedJobs.every(
          (other) => other.id === job.id || attemptBlocks.get(other.id)?.onTime === true,
        );
        const existingOkay = state.jobs.every(
          (existingJob) =>
            RISK_RANK[riskStatus(attemptBlocks, existingJob.id)] >=
            RISK_RANK[baselineRisk.get(existingJob.id)!],
        );
        if (
          currentBlock &&
          !currentBlock.onTime &&
          attemptPlan.late.length === 1 &&
          attemptPlan.late[0].id === job.id &&
          otherProposedPlanned &&
          existingOkay
        ) {
          currentDues[job.id] = currentBlock.end;
          currentPlan = attemptPlan;
          continue;
        }
      }

      // Early-exit when even all relaxed proposed deadlines cannot fit alongside
      // the existing commitments (or when the first order's probe was not usable).
      if (!currentPlan) {
        const relaxedPlan = evaluate(currentDues);
        if (!relaxedPlan) return null;
        currentPlan = relaxedPlan;
      }

      const demonstratedCompletion = blockMap(currentPlan.blocks).get(job.id)?.end;
      let highSlot = lastSlot;
      if (
        demonstratedCompletion !== undefined &&
        demonstratedCompletion <= lastSlot
      ) {
        highSlot = demonstratedCompletion;
      }
      const firstAlignedSlot =
        job.due % SLOT === 0 ? job.due + SLOT : ceilSlot(job.due);
      if (firstAlignedSlot > lastSlot) return null;
      if (firstAlignedSlot > highSlot) highSlot = lastSlot;
      if (firstAlignedSlot > highSlot) return null;

      const evaluateAt = (slotMinutes: number): PlanMetrics | null =>
        evaluate({ ...currentDues, [job.id]: slotMinutes });

      const lowIndex = firstAlignedSlot / SLOT;
      const highIndex = highSlot / SLOT;
      let bestPlan = evaluateAt(highSlot);
      if (!bestPlan) {
        // The previously validated relaxed plan still fits this order as-is.
        const fallbackPlan = evaluate(currentDues);
        if (!fallbackPlan) return null;
        currentPlan = fallbackPlan;
        continue;
      }

      let lo = lowIndex;
      let hi = highIndex;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        const midPlan = evaluateAt(mid * SLOT);
        if (midPlan) {
          hi = mid;
          bestPlan = midPlan;
        } else {
          lo = mid + 1;
        }
      }
      const chosenDue = lo * SLOT;
      const chosenPlan = evaluateAt(chosenDue) ?? bestPlan;
      if (!chosenPlan) return null;
      currentDues[job.id] = chosenDue;
      currentPlan = chosenPlan;
    }

    // Explicitly revalidate the complete deadline vector together with the real scheduler.
    const finalPlan = evaluate(currentDues);
    if (!finalPlan) return null;
    return { dues: { ...currentDues }, plan: finalPlan };
  }

  const compareDeadlines = (
    a: Record<string, number>,
    b: Record<string, number>,
  ): number => {
    for (const job of proposedJobs) {
      const delta = a[job.id] - b[job.id];
      if (delta !== 0) return delta;
    }
    return 0;
  };

  const hasAssumedPower = state.energy.windows.some(
    (window) => window.status === 'assumed' && window.end > state.energy.now,
  );

  let confirmedResult = searchScenario(false);
  let conditionalResult: ScenarioResult | null = null;

  const confirmedKeepsAllRequested =
    confirmedResult !== null &&
    proposedJobs.every((job) => confirmedResult!.dues[job.id] === job.due);
  // With the generator available, every minute of the working horizon already has a
  // confirmed source, so an expected grid window can never make a deadline feasible earlier.
  if (hasAssumedPower && !state.energy.generator && !confirmedKeepsAllRequested) {
    conditionalResult = searchScenario(true);
  }

  // A plan that happens to use no assumed blocks is not conditional: re-check it on confirmed power.
  if (conditionalResult && !conditionalResult.plan.conditional) {
    const promotedPlan = checkPlan(false, conditionalResult.dues);
    if (promotedPlan) {
      if (
        !confirmedResult ||
        compareDeadlines(conditionalResult.dues, confirmedResult.dues) < 0
      ) {
        confirmedResult = { dues: { ...conditionalResult.dues }, plan: promotedPlan };
      }
    }
    conditionalResult = null;
  }

  // Conditional is only kept when it is genuinely earlier than any confirmed alternative.
  if (
    conditionalResult &&
    confirmedResult &&
    compareDeadlines(conditionalResult.dues, confirmedResult.dues) >= 0
  ) {
    conditionalResult = null;
  }

  const buildAlternative = (
    scenario: Scenario,
    result: ScenarioResult,
    flags: { hasConfirmed: boolean; earlierConditional: boolean },
  ): AlternativeDeadlinePlan => {
    const allowAssumed = scenario === 'conditional';
    const existingPlan = optimize(state, { allowAssumed });
    const existing = summarizePlan(existingPlan);
    const withAlternative = summarizePlan(result.plan);
    const additionalCost = withAlternative.cost - existing.cost;
    const additionalGeneratorMinutes = withAlternative.genMinutes - existing.genMinutes;
    const blocks = blockMap(result.plan.blocks);

    const items: AlternativeDeadlineItem[] = proposedJobs.map((job) => {
      const block = blocks.get(job.id)!;
      const alternativeDue = result.dues[job.id];
      return {
        jobId: job.id,
        name: job.name,
        requestedDue: job.due,
        alternativeDue,
        moved: alternativeDue > job.due,
        completion: block.end,
        block,
      };
    });

    const deadlines: Record<string, number> = {};
    for (const job of proposedJobs) deadlines[job.id] = result.dues[job.id];

    const existingBlocks = blockMap(existingPlan.blocks);
    const delayedExisting: JobRiskChange[] = [];
    for (const job of state.jobs) {
      const before = existingBlocks.get(job.id);
      const after = blocks.get(job.id);
      if (!before || !after) continue;
      if (!before.onTime || !after.onTime) continue;
      if (after.end <= before.end) continue;
      delayedExisting.push({
        id: job.id,
        name: job.name,
        before: 'on_time',
        after: 'on_time',
        beforeEnd: before.end,
        afterEnd: after.end,
      });
    }

    const assumedNames = assumedJobNames(result.plan);
    const reasons: string[] = [];

    for (const item of items) {
      if (item.moved) {
        reasons.push(
          `"${item.name}" moves from the requested ${clock(item.requestedDue)} deadline to ${clock(
            item.alternativeDue,
          )} (finishes at ${clock(item.completion)}).`,
        );
      } else {
        reasons.push(
          `"${item.name}" keeps its requested ${clock(item.requestedDue)} deadline (finishes at ${clock(
            item.completion,
          )}).`,
        );
      }
    }

    for (const change of delayedExisting) {
      reasons.push(
        `"${change.name}" stays on time but finishes later, at ${clock(change.afterEnd!)} instead of ${clock(
          change.beforeEnd!,
        )}.`,
      );
    }

    if (baselineOnTimeNames.length > 0) {
      reasons.push(
        `Existing on-time commitments are preserved: ${listNames(baselineOnTimeNames)} ${
          baselineOnTimeNames.length === 1 ? 'stays' : 'stay'
        } on time in this alternative.`,
      );
    } else {
      reasons.push(
        'Existing commitments are preserved: no existing job was on time in the original plan, and none is made worse.',
      );
    }
    if (baselineLateNames.length > 0) {
      reasons.push(`Already late before ${subject}: ${listNames(baselineLateNames)}.`);
    }
    if (baselineUnscheduledNames.length > 0) {
      reasons.push(`Already unscheduled before ${subject}: ${listNames(baselineUnscheduledNames)}.`);
    }

    const scenarioLabel = scenario === 'confirmed' ? 'confirmed-power' : 'expected-grid';
    if (additionalCost > 0) {
      reasons.push(
        `Energy cost is ${formatCost(additionalCost)} higher than the existing ${scenarioLabel} plan.`,
      );
    } else if (additionalCost < 0) {
      reasons.push(
        `Energy cost is ${formatCost(-additionalCost)} lower than the existing ${scenarioLabel} plan.`,
      );
    } else {
      reasons.push(`Energy cost is unchanged from the existing ${scenarioLabel} plan.`);
    }
    if (additionalGeneratorMinutes > 0) {
      reasons.push(
        `Generator use is ${additionalGeneratorMinutes} minute${
          additionalGeneratorMinutes === 1 ? '' : 's'
        } higher than the existing workload.`,
      );
    } else if (additionalGeneratorMinutes < 0) {
      const lower = -additionalGeneratorMinutes;
      reasons.push(
        `Generator use is ${lower} minute${lower === 1 ? '' : 's'} lower than the existing workload.`,
      );
    } else {
      reasons.push('Generator use is unchanged from the existing workload.');
    }

    if (scenario === 'confirmed') {
      reasons.push('This alternative works on confirmed power alone.');
      if (flags.earlierConditional) {
        reasons.push(
          'An earlier conditional alternative depends on the expected grid window, which is not guaranteed.',
        );
      }
    } else {
      const names = assumedNames.length > 0 ? ` for ${listNames(assumedNames)}` : '';
      reasons.push(
        `This alternative is conditional: it depends on the expected grid window${names}; that window is not guaranteed and must be confirmed when it arrives.`,
      );
      if (!flags.hasConfirmed) {
        reasons.push('No confirmed-power alternative fits today.');
      } else {
        reasons.push('A confirmed-power alternative exists, but it needs later deadlines.');
      }
    }

    return {
      scenario,
      conditional: scenario === 'conditional',
      items,
      deadlines,
      existing,
      withAlternative,
      additionalCost,
      additionalGeneratorMinutes,
      delayedExisting,
      assumedJobNames: assumedNames,
      reasons,
    };
  };

  const confirmed = confirmedResult
    ? buildAlternative('confirmed', confirmedResult, {
        hasConfirmed: true,
        earlierConditional: conditionalResult !== null,
      })
    : null;
  const conditional = conditionalResult
    ? buildAlternative('conditional', conditionalResult, {
        hasConfirmed: confirmedResult !== null,
        earlierConditional: false,
      })
    : null;
  const recommended = conditional ?? confirmed;

  const needed = recommended !== null && recommended.items.some((item) => item.moved);

  let noAlternativeReason: string | null = null;
  if (recommended === null) {
    const aloneState: PlannerState = {
      ...state,
      jobs: proposedJobs.map((job) => ({
        ...job,
        due: Math.max(job.due, lastSlot),
      })),
    };
    const alonePlan = optimize(aloneState);
    const aloneBlocks = blockMap(alonePlan.blocks);
    const allAloneScheduled = proposedJobs.every((job) => aloneBlocks.has(job.id));
    const closeTime = clock(state.energy.workEnd);
    if (!allAloneScheduled) {
      noAlternativeReason = isBatch
        ? `These orders cannot all fit even alone within today's working hours with the available power (work closes at ${closeTime}).`
        : `"${proposedJobs[0].name}" cannot fit even alone within today's working hours with the available power (work closes at ${closeTime}).`;
    } else {
      const gridNote = alonePlan.conditional ? ' using the expected grid window' : '';
      noAlternativeReason = isBatch
        ? `These orders fit alone within today's working hours on their own${gridNote}, but only by displacing existing work; no deadline up to ${closeTime} keeps existing commitments on time alongside them.`
        : `"${proposedJobs[0].name}" fits alone within today's working hours on its own${gridNote}, but only by displacing existing work; no deadline up to ${closeTime} keeps existing commitments on time alongside it.`;
    }
  }

  return {
    confirmed,
    conditional,
    recommended,
    needed,
    noAlternativeReason,
  };
}
