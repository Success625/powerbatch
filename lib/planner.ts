/**
 * Pure deterministic scheduler and operational helpers for PowerBatch.
 * All times are integer minutes after midnight; energy rates are integer kobo/hour.
 * No React, Next.js, network or storage code belongs in this module.
 */
import type {
  AcceptanceAssessment,
  AcceptanceOutcome,
  ComparisonResult,
  CompletedJob,
  EarliestCompletion,
  EnergyConfig,
  GridWindow,
  GridWindowStatus,
  Job,
  JobRiskChange,
  JobRiskStatus,
  OptimizeOptions,
  PlannedBlock,
  PlannerState,
  PlanMetrics,
  PlanSummary,
  PowerSource,
  ProposedOrderResult,
} from './types';
import { MAX_HORIZON_MINUTES, MAX_JOBS, SLOT_MINUTES } from './types';
import { clock } from './format';

export { costNaira } from './format';

const SLOT = SLOT_MINUTES;
const roundUp = (minutes: number): number => Math.ceil(minutes / SLOT) * SLOT;
const integer = Number.isInteger;

/** Production duration rounded up to the next five-minute slot. */
export function duration(job: Pick<Job, 'minutes'>): number {
  return roundUp(job.minutes);
}

/* ---------- Validation ---------- */

function isValidJobCore(job: unknown): job is Job {
  if (!job || typeof job !== 'object') return false;
  const j = job as Job;
  return (
    typeof j.id === 'string' &&
    j.id.trim().length > 0 &&
    typeof j.name === 'string' &&
    j.name.trim().length > 0 &&
    j.name.trim().length <= 100 &&
    integer(j.minutes) &&
    j.minutes >= 1 &&
    j.minutes <= 720 &&
    integer(j.ready) &&
    j.ready >= 0 &&
    j.ready <= 1440 &&
    integer(j.due) &&
    j.due >= 0 &&
    j.due <= 1440 &&
    j.due >= j.ready
  );
}

function hasValidMetadata(job: Job): boolean {
  if (job.customer !== undefined && (typeof job.customer !== 'string' || job.customer.length > 100)) {
    return false;
  }
  if (job.jobType !== undefined && (typeof job.jobType !== 'string' || job.jobType.length > 60)) {
    return false;
  }
  if (job.quantity !== undefined && (!integer(job.quantity) || job.quantity < 1 || job.quantity > 1_000_000)) {
    return false;
  }
  if (
    job.pagesPerDocument !== undefined &&
    (!integer(job.pagesPerDocument) || job.pagesPerDocument < 1 || job.pagesPerDocument > 5000)
  ) {
    return false;
  }
  if (job.notes !== undefined && (typeof job.notes !== 'string' || job.notes.length > 500)) {
    return false;
  }
  if (job.origin !== undefined && job.origin !== 'manual' && job.origin !== 'ai') {
    return false;
  }
  return true;
}

/** Validate a planner state and return it unchanged. Throws user-facing Errors. */
export function validate(state: PlannerState): PlannerState {
  if (
    !state ||
    typeof state !== 'object' ||
    !Array.isArray(state.jobs) ||
    !Array.isArray(state.completed) ||
    !state.energy ||
    typeof state.energy !== 'object' ||
    Array.isArray(state.energy)
  ) {
    throw new Error('The saved plan is incomplete.');
  }

  const e = state.energy;
  if (
    !integer(e.workStart) ||
    !integer(e.workEnd) ||
    e.workStart < 0 ||
    e.workStart > 1440 ||
    e.workEnd < 0 ||
    e.workEnd > 1440 ||
    e.workStart >= e.workEnd ||
    e.workEnd - e.workStart > MAX_HORIZON_MINUTES
  ) {
    throw new Error('Choose a working day of up to 12 hours today.');
  }
  if (!integer(e.now) || e.now < 0 || e.now > 1440 || e.now < e.workStart || e.now > e.workEnd) {
    throw new Error("Current time must be a valid time within today's working hours.");
  }
  if (![e.generatorRate, e.gridRate].every((n) => integer(n) && n >= 0 && n <= 100_000_000)) {
    throw new Error('Enter valid, non-negative hourly energy costs.');
  }
  if (typeof e.generator !== 'boolean' || !Array.isArray(e.windows)) {
    throw new Error('Check the power settings.');
  }

  for (const w of e.windows) {
    if (!w || typeof w !== 'object' || !integer(w.start) || !integer(w.end)) {
      throw new Error('Grid windows must have valid, non-overlapping times.');
    }
  }
  const sortedWindows = [...e.windows].sort((a, b) => a.start - b.start || a.end - b.end);
  let previousEnd = -1;
  for (const w of sortedWindows) {
    if (
      w.start < 0 ||
      w.end > 1440 ||
      w.end <= w.start ||
      w.start < previousEnd ||
      (w.status !== 'assumed' && w.status !== 'confirmed')
    ) {
      throw new Error('Grid windows must have valid, non-overlapping times.');
    }
    previousEnd = w.end;
  }

  if (state.jobs.length > MAX_JOBS) {
    throw new Error('This version supports up to eight pending jobs. Finish or remove one before adding another.');
  }

  const ids = new Set<string>();
  for (const job of state.jobs) {
    if (!isValidJobCore(job)) {
      throw new Error('Check each job: a name, valid duration and deadline after its ready time are required.');
    }
    if (!hasValidMetadata(job)) {
      throw new Error('Check each job: optional order details are invalid.');
    }
    if (ids.has(job.id)) {
      throw new Error('Each job needs a unique ID; check for duplicates.');
    }
    ids.add(job.id);
  }

  for (const record of state.completed) {
    if (!isValidJobCore(record)) {
      throw new Error('Completed work must be a valid recorded job from the past.');
    }
    if (!hasValidMetadata(record)) {
      throw new Error('Check each completed job: optional order details are invalid.');
    }
    if (ids.has(record.id)) {
      throw new Error('Each job needs a unique ID; check for duplicates.');
    }
    const c = record as CompletedJob;
    if (
      !integer(c.start) ||
      !integer(c.end) ||
      c.start < 0 ||
      c.end <= c.start ||
      c.end > e.now ||
      !integer(c.cost) ||
      c.cost < 0 ||
      (c.source !== 'generator' && c.source !== 'grid') ||
      c.status !== 'confirmed' ||
      typeof c.onTime !== 'boolean'
    ) {
      throw new Error('Completed work must be a confirmed record from the past with accurate timing and cost.');
    }
    ids.add(c.id);
  }

  return state;
}

/* ---------- Scheduler core ---------- */

interface PathState {
  blocks: PlannedBlock[];
  /** Number of named commitments kept on time; zero unless preserveOnTime is requested. */
  preserved: number;
  onTime: number;
  tardiness: number;
  cost: number;
  gen: number;
}

const emptyPath = (): PathState => ({ blocks: [], preserved: 0, onTime: 0, tardiness: 0, cost: 0, gen: 0 });

function sourceBlock(
  job: Job,
  start: number,
  source: PowerSource,
  status: GridWindowStatus,
  rate: number,
): PlannedBlock {
  const length = duration(job);
  const end = start + length;
  return {
    ...job,
    start,
    end,
    source,
    status,
    cost: rate * length,
    onTime: end <= job.due,
  };
}

function options(
  job: Job,
  start: number,
  energy: EnergyConfig,
  allowAssumed: boolean,
  allowGenerator = true,
  generatorFrom = 0,
): PlannedBlock[] {
  const length = duration(job);
  const end = start + length;
  if (start < job.ready || end > energy.workEnd || end > 1440) return [];
  const sources: PlannedBlock[] = [];
  if (energy.generator && allowGenerator && start >= generatorFrom) {
    sources.push(sourceBlock(job, start, 'generator', 'confirmed', energy.generatorRate));
  }
  const window = energy.windows.find(
    (w) =>
      w.start <= start &&
      w.end >= end &&
      (w.status === 'confirmed' || (w.status === 'assumed' && allowAssumed)),
  );
  if (window) {
    sources.push(sourceBlock(job, start, 'grid', window.status, energy.gridRate));
  }
  return sources;
}

function append(path: PathState, block: PlannedBlock, preserveIds?: Set<string>): PathState {
  const length = block.end - block.start;
  return {
    blocks: [...path.blocks, block],
    preserved: path.preserved + (block.onTime && preserveIds?.has(block.id) ? 1 : 0),
    onTime: path.onTime + (block.onTime ? 1 : 0),
    tardiness: path.tardiness + Math.max(0, block.end - block.due),
    cost: path.cost + block.cost,
    gen: path.gen + (block.source === 'generator' ? length : 0),
  };
}

/**
 * Lexicographic: named preserved commitments (when requested), on-time count, work scheduled,
 * tardiness, cost, earliest finish, stable ties.
 */
function better(a: PathState, b: PathState | undefined): boolean {
  if (!b) return true;
  const lastEnd = (p: PathState) => (p.blocks.length ? p.blocks[p.blocks.length - 1].end : 0);
  const av = [a.preserved, a.onTime, a.blocks.length, -a.tardiness, -a.cost, -lastEnd(a)];
  const bv = [b.preserved, b.onTime, b.blocks.length, -b.tardiness, -b.cost, -lastEnd(b)];
  for (let i = 0; i < av.length; i++) {
    if (av[i] !== bv[i]) return av[i] > bv[i];
  }
  for (let i = 0; i < a.blocks.length; i++) {
    const x = a.blocks[i];
    const y = b.blocks[i];
    if (x.due !== y.due) return x.due < y.due;
    if (x.start !== y.start) return x.start < y.start;
    if (x.id !== y.id) return x.id < y.id;
  }
  return false;
}

function finalize(path: PathState, state: PlannerState): PlanMetrics {
  const included = new Set(path.blocks.map((b) => b.id));
  const history = state.completed;
  const historyCost = history.reduce((n, c) => n + c.cost, 0);
  const historyGen = history.reduce((n, c) => n + (c.source === 'generator' ? c.end - c.start : 0), 0);
  const historyOnTime = history.filter((c) => c.end <= c.due).length;
  return {
    blocks: path.blocks,
    unscheduled: state.jobs.filter((j) => !included.has(j.id)),
    late: path.blocks.filter((b) => !b.onTime),
    onTime: path.onTime + historyOnTime,
    tardiness: path.tardiness,
    cost: path.cost + historyCost,
    pendingCost: path.cost,
    gen: path.gen + historyGen,
    total: state.jobs.length + history.length,
    done: history.length,
    conditional: path.blocks.some((b) => b.status === 'assumed'),
  };
}

/** Exact bounded DP at five-minute resolution for at most eight pending jobs. */
export function optimize(state: PlannerState, opts: OptimizeOptions = {}): PlanMetrics {
  validate(state);
  const {
    allowAssumed = true,
    allowGenerator = true,
    generatorFrom = 0,
    preserveOnTime = [],
  } = opts;
  const preserveIds = preserveOnTime.length > 0 ? new Set(preserveOnTime) : undefined;
  const { jobs, energy } = state;
  const first = roundUp(energy.now);
  const last = Math.floor(energy.workEnd / SLOT) * SLOT;
  if (first > last || jobs.length === 0) return finalize(emptyPath(), state);

  const count = (last - first) / SLOT;
  const rows: Array<Map<number, PathState>> = Array.from({ length: count + 1 }, () => new Map());
  rows[0].set(0, emptyPath());
  let best = rows[0].get(0)!;
  const add = (i: number, mask: number, path: PathState) => {
    const old = rows[i].get(mask);
    if (better(path, old)) rows[i].set(mask, path);
  };

  for (let i = 0; i <= count; i++) {
    const at = first + i * SLOT;
    for (const [mask, path] of rows[i]) {
      if (better(path, best)) best = path;
      if (i < count) add(i + 1, mask, path);
      for (let j = 0; j < jobs.length; j++) {
        if (mask & (1 << j)) continue;
        for (const block of options(
          jobs[j],
          at,
          energy,
          allowAssumed,
          allowGenerator,
          generatorFrom,
        )) {
          const next = (block.end - first) / SLOT;
          if (next <= count) add(next, mask | (1 << j), append(path, block, preserveIds));
        }
      }
    }
  }

  return finalize(best, state);
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function baselineSourceRank(block: PlannedBlock): number {
  if (block.source === 'grid' && block.status === 'confirmed') return 0;
  if (block.source === 'generator') return 1;
  return 2; // assumed grid
}

/** Immediate-work policy: earliest-due ready job, cheapest permissible source, no deliberate waiting. */
export function baseline(
  state: PlannerState,
  { allowAssumed = true }: { allowAssumed?: boolean } = {},
): PlanMetrics {
  validate(state);
  const jobs = [...state.jobs].sort((a, b) => a.due - b.due || compareIds(a.id, b.id));
  const { energy } = state;
  let at = roundUp(energy.now);
  let path = emptyPath();
  const remaining = new Set(jobs.map((j) => j.id));

  while (at < energy.workEnd && remaining.size > 0) {
    let selected: PlannedBlock | null = null;
    for (const job of jobs) {
      if (!remaining.has(job.id)) continue;
      const sources = options(job, at, energy, allowAssumed).sort(
        (a, b) => a.cost - b.cost || baselineSourceRank(a) - baselineSourceRank(b),
      );
      if (sources.length > 0) {
        selected = sources[0];
        break;
      }
    }
    if (!selected) {
      at += SLOT;
      continue;
    }
    remaining.delete(selected.id);
    path = append(path, selected);
    at = selected.end;
  }

  return finalize(path, state);
}

function sameJobSet(a: PlanMetrics, b: PlanMetrics): boolean {
  if (a.blocks.length !== b.blocks.length) return false;
  const bIds = new Set(b.blocks.map((block) => block.id));
  return a.blocks.every((block) => bIds.has(block.id));
}

export function compare(state: PlannerState): ComparisonResult {
  const plan = optimize(state);
  const immediate = baseline(state);
  const safe = plan.conditional ? optimize(state, { allowAssumed: false }) : plan;
  const comparable = sameJobSet(plan, immediate);
  return {
    plan,
    immediate,
    safe,
    comparable,
    saving: comparable ? immediate.cost - plan.cost : null,
  };
}

/* ---------- Operational transitions ---------- */

export function complete(state: PlannerState, block: PlannedBlock): PlannerState {
  const plan = optimize(state);
  const first = plan.blocks[0];
  if (
    !first ||
    !block ||
    first.id !== block.id ||
    first.start !== block.start ||
    first.end !== block.end ||
    first.source !== block.source ||
    first.status === 'assumed' ||
    block.status === 'assumed' ||
    first.start > roundUp(state.energy.now)
  ) {
    throw new Error('Only the next ready, confirmed-power job can be marked finished.');
  }
  const completedJob: CompletedJob = { ...first };
  const next: PlannerState = {
    ...state,
    jobs: state.jobs.filter((job) => job.id !== first.id),
    completed: [...state.completed, completedJob],
    energy: { ...state.energy, now: first.end },
  };
  return validate(next);
}

export function updateExpectedGrid(
  state: PlannerState,
  outcome: 'confirmed' | 'unavailable',
): PlannerState {
  validate(state);
  if (outcome !== 'confirmed' && outcome !== 'unavailable') {
    throw new Error('Choose whether the expected grid window arrived or failed.');
  }
  const { energy } = state;
  let index = -1;
  for (let i = 0; i < energy.windows.length; i++) {
    const w = energy.windows[i];
    if (w.status !== 'assumed' || w.end <= energy.now) continue;
    if (
      index === -1 ||
      w.start < energy.windows[index].start ||
      (w.start === energy.windows[index].start && w.end < energy.windows[index].end)
    ) {
      index = i;
    }
  }
  if (index === -1) {
    throw new Error('There is no future expected grid window to update.');
  }
  const window = energy.windows[index];
  const now = Math.max(energy.now, window.start);
  const windows: GridWindow[] = [];
  for (let i = 0; i < energy.windows.length; i++) {
    const w = energy.windows[i];
    if (i === index) {
      if (outcome === 'confirmed') windows.push({ ...w, status: 'confirmed' });
    } else {
      windows.push(w);
    }
  }
  return validate({ ...state, energy: { ...energy, now, windows } });
}

export function gridWentOff(state: PlannerState): PlannerState {
  validate(state);
  const { energy } = state;
  const now = energy.now;
  const coversNow = (w: GridWindow) => w.status === 'confirmed' && w.start <= now && now < w.end;
  if (!energy.windows.some(coversNow)) {
    throw new Error('Grid power is not currently confirmed.');
  }
  const windows: GridWindow[] = [];
  for (const w of energy.windows) {
    if (!coversNow(w)) {
      windows.push(w);
      continue;
    }
    if (w.start < now) {
      windows.push({ ...w, end: now });
    }
    // A window starting exactly now becomes zero-length and is dropped.
  }
  return validate({ ...state, energy: { ...energy, windows } });
}

export function currentGridEnd(state: PlannerState): number | null {
  const { now, windows } = state.energy;
  let latest: number | null = null;
  for (const w of windows) {
    if (w.status === 'confirmed' && w.start <= now && now < w.end) {
      latest = latest === null ? w.end : Math.max(latest, w.end);
    }
  }
  return latest;
}

export function earliestCompletion(
  state: PlannerState,
  job: Job,
  { allowAssumed = true }: { allowAssumed?: boolean } = {},
): EarliestCompletion | null {
  const { energy } = state;
  const length = duration(job);
  if (!Number.isFinite(length) || length <= 0) return null;
  let start = roundUp(Math.max(energy.now, job.ready));
  while (start + length <= energy.workEnd && start + length <= 1440) {
    const end = start + length;
    const covering = energy.windows.filter((w) => w.start <= start && w.end >= end);
    if (covering.some((w) => w.status === 'confirmed')) {
      return { start, end, source: 'grid', status: 'confirmed', conditional: false, onTime: end <= job.due };
    }
    if (energy.generator) {
      return { start, end, source: 'generator', status: 'confirmed', conditional: false, onTime: end <= job.due };
    }
    if (allowAssumed && covering.some((w) => w.status === 'assumed')) {
      return { start, end, source: 'grid', status: 'assumed', conditional: true, onTime: end <= job.due };
    }
    start += SLOT;
  }
  return null;
}

export function summarizePlan(plan: PlanMetrics): PlanSummary {
  return {
    onTime: plan.onTime,
    total: plan.total,
    pendingCount: plan.total - plan.done,
    scheduledCount: plan.blocks.length,
    lateCount: plan.late.length,
    unscheduledCount: plan.unscheduled.length,
    cost: plan.cost,
    pendingCost: plan.pendingCost,
    genMinutes: plan.gen,
    conditional: plan.conditional,
  };
}

/* ---------- Order acceptance assessment ---------- */

function listNames(names: string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  if (quoted.length <= 1) return quoted.join('');
  if (quoted.length === 2) return `${quoted[0]} and ${quoted[1]}`;
  return `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}

function sourceLabel(block: PlannedBlock): string {
  if (block.source === 'generator') return 'generator power';
  return block.status === 'assumed' ? 'the expected grid window' : 'confirmed grid power';
}

function riskLabel(status: JobRiskStatus): string {
  return status === 'on_time' ? 'on time' : status === 'late' ? 'late' : 'unscheduled';
}

function describeRiskChange(change: JobRiskChange): string {
  return `"${change.name}" go from ${riskLabel(change.before)} to ${riskLabel(change.after)}`;
}

/** Deterministic "can I accept this order?" check for one order or a batch. */
export function assessOrder(state: PlannerState, proposed: Job | Job[]): AcceptanceAssessment {
  const proposedJobs = Array.isArray(proposed) ? proposed : proposed ? [proposed] : [];
  if (proposedJobs.length === 0) throw new Error('Add an order to check.');
  validate(state);
  const withState: PlannerState = { ...state, jobs: [...state.jobs, ...proposedJobs] };
  validate(withState);

  const existing = optimize(state);
  const existingSafe = optimize(state, { allowAssumed: false });
  const withOrder = optimize(withState);
  const safeWithOrder = optimize(withState, { allowAssumed: false });

  const blockMap = (plan: PlanMetrics): Map<string, PlannedBlock> =>
    new Map(plan.blocks.map((block) => [block.id, block]));
  const existingBlocks = blockMap(existing);
  const existingSafeBlocks = blockMap(existingSafe);
  const withBlocks = blockMap(withOrder);
  const safeBlocks = blockMap(safeWithOrder);

  const items: ProposedOrderResult[] = proposedJobs.map((job) => {
    const block = withBlocks.get(job.id) ?? null;
    return {
      jobId: job.id,
      name: job.name,
      requestedDue: job.due,
      scheduled: block !== null,
      onTime: block !== null && block.onTime,
      conditional: block !== null && block.status === 'assumed',
      block,
      earliest: earliestCompletion(state, job, { allowAssumed: true }),
    };
  });

  const riskOf = (blocks: Map<string, PlannedBlock>, id: string): { status: JobRiskStatus; end: number | null } => {
    const block = blocks.get(id);
    if (!block) return { status: 'unscheduled', end: null };
    return { status: block.onTime ? 'on_time' : 'late', end: block.end };
  };
  const rank: Record<JobRiskStatus, number> = { on_time: 2, late: 1, unscheduled: 0 };

  const newlyAtRisk: JobRiskChange[] = [];
  const worsenedExisting: JobRiskChange[] = [];
  const delayedExisting: JobRiskChange[] = [];
  const safeWorsened: JobRiskChange[] = [];

  for (const job of state.jobs) {
    const before = riskOf(existingBlocks, job.id);
    const after = riskOf(withBlocks, job.id);
    const change: JobRiskChange = {
      id: job.id,
      name: job.name,
      before: before.status,
      after: after.status,
      beforeEnd: before.end,
      afterEnd: after.end,
    };
    if (before.status === 'on_time' && after.status !== 'on_time') newlyAtRisk.push(change);
    if (rank[after.status] < rank[before.status]) worsenedExisting.push(change);
    if (
      before.end !== null &&
      after.end !== null &&
      after.end > before.end &&
      rank[after.status] >= rank[before.status]
    ) {
      delayedExisting.push(change);
    }

    const safeBefore = riskOf(existingSafeBlocks, job.id);
    const safeAfter = riskOf(safeBlocks, job.id);
    if (rank[safeAfter.status] < rank[safeBefore.status]) {
      safeWorsened.push({
        id: job.id,
        name: job.name,
        before: safeBefore.status,
        after: safeAfter.status,
        beforeEnd: safeBefore.end,
        afterEnd: safeAfter.end,
      });
    }
  }

  const existingIssues = {
    late: existing.late.map((block) => block.name),
    unscheduled: existing.unscheduled.map((job) => job.name),
  };

  const allProposedOnTime = items.every((item) => item.scheduled && item.onTime);
  const allProposedOnTimeSafe = items.every((item) => {
    const block = safeBlocks.get(item.jobId);
    return !!block && block.onTime;
  });

  let outcome: AcceptanceOutcome;
  if (!allProposedOnTime) outcome = 'cannot_meet';
  else if (worsenedExisting.length > 0) outcome = 'review';
  else if (allProposedOnTimeSafe && safeWorsened.length === 0) outcome = 'accept';
  else outcome = 'accept_conditional';

  const anyProposedScheduled = items.some((item) => item.scheduled);
  const anyProposedScheduledSafe = items.some((item) => safeBlocks.has(item.jobId));
  const additionalCost = anyProposedScheduled ? withOrder.cost - existing.cost : null;
  const safeAdditionalCost = anyProposedScheduledSafe ? safeWithOrder.cost - existingSafe.cost : null;
  // "accept" means confirmed power can meet the proposed deadlines without worsening existing work,
  // even if the cheapest schedule also happens to use the expected grid window.
  const dependsOnAssumed = outcome === 'accept_conditional';

  const count = items.length;
  const isBatch = count > 1;
  const subject = isBatch ? 'these orders' : 'this order';
  const meetingCount = items.filter((item) => item.scheduled && item.onTime).length;
  const proposedById = new Map(proposedJobs.map((job) => [job.id, job]));
  const assumedBlocks = withOrder.blocks.filter((block) => block.status === 'assumed');
  const assumedNames = [...new Set(assumedBlocks.map((block) => block.name))];
  const conditionalPlanLine =
    assumedBlocks.length > 0
      ? `The plan relies on the expected grid window for ${listNames(assumedNames)}.`
      : null;

  let headline: string;
  let explanation: string;
  const reasons: string[] = [];

  if (outcome === 'cannot_meet') {
    headline = isBatch
      ? "No — these orders can't meet their requested deadlines."
      : "No — this can't meet the requested deadline.";
    if (isBatch) {
      explanation =
        meetingCount === 0
          ? `None of the ${count} proposed orders can meet their deadlines in this plan.`
          : `${meetingCount} of ${count} proposed orders can meet their deadlines in this plan; the rest cannot.`;
      reasons.push(`${meetingCount} of ${count} proposed orders can meet their deadlines in this plan.`);
    } else {
      const job = proposedById.get(items[0].jobId);
      explanation = `There is no feasible schedule that finishes "${items[0].name}" by its ${clock(
        job ? job.due : items[0].block ? items[0].block.due : 0,
      )} deadline.`;
    }
    for (const item of items) {
      if (item.scheduled && item.onTime) continue;
      const job = proposedById.get(item.jobId);
      const due = item.block ? item.block.due : job ? job.due : 0;
      if (item.block && !item.block.onTime) {
        if (item.earliest && !item.earliest.onTime) {
          reasons.push(
            `Earliest finish for "${item.name}" is ${clock(item.earliest.end)}, after the ${clock(due)} deadline.`,
          );
        } else if (item.earliest) {
          reasons.push(
            `The current plan finishes "${item.name}" at ${clock(item.block.end)}, after the ${clock(
              due,
            )} deadline; the earliest possible finish is ${clock(item.earliest.end)}.`,
          );
        } else {
          reasons.push(
            `The current plan finishes "${item.name}" at ${clock(item.block.end)}, after the ${clock(due)} deadline.`,
          );
        }
      } else if (!item.block) {
        if (item.earliest && !item.earliest.onTime) {
          reasons.push(
            `Earliest finish for "${item.name}" is ${clock(item.earliest.end)}, after the ${clock(due)} deadline.`,
          );
        } else if (item.earliest) {
          reasons.push(
            `"${item.name}" is left out of the current plan; on its own, its earliest finish is ${clock(
              item.earliest.end,
            )}, before the ${clock(due)} deadline.`,
          );
        } else {
          reasons.push(
            `"${item.name}" cannot be scheduled with the available power before ${clock(
              state.energy.workEnd,
            )}; its deadline is ${clock(due)}.`,
          );
        }
      }
    }
    if (conditionalPlanLine) reasons.push(conditionalPlanLine);
  } else if (outcome === 'review') {
    headline = 'Needs your review before you accept.';
    const affected = listNames(worsenedExisting.map((change) => change.name));
    if (isBatch) {
      explanation = `All ${count} proposed orders can meet their deadlines in this plan, but adding them puts existing work at risk: ${affected}.`;
      reasons.push(`${meetingCount} of ${count} proposed orders can meet their deadlines in this plan.`);
    } else {
      explanation = `"${items[0].name}" can meet its deadline in this plan, but adding it puts existing work at risk: ${affected}.`;
    }
    for (const change of worsenedExisting) {
      reasons.push(`Adding ${subject} would make ${describeRiskChange(change)}.`);
    }
    if (conditionalPlanLine) reasons.push(conditionalPlanLine);
  } else if (outcome === 'accept') {
    headline = isBatch ? `Yes — these ${count} orders fit today.` : 'Yes — this order fits today.';
    explanation = isBatch
      ? `All ${count} proposed orders fit on time without worsening existing work, and the plan also holds on confirmed power.`
      : `"${items[0].name}" fits on time without worsening existing work, and the plan also holds on confirmed power.`;
    if (isBatch) {
      reasons.push(`${meetingCount} of ${count} proposed orders can meet their deadlines in this plan.`);
    }
    for (const item of items) {
      if (!item.block) continue;
      reasons.push(
        `"${item.name}" finishes at ${clock(item.block.end)} using ${sourceLabel(item.block)}, before its ${clock(
          item.block.due,
        )} deadline.`,
      );
    }
    reasons.push('This also works using only confirmed power.');
    if (conditionalPlanLine && assumedBlocks.length > 0) {
      reasons.push(
        `The cheapest plan uses the expected grid window for ${listNames(
          assumedNames,
        )}; a confirmed-power alternative also meets the proposed deadlines.`,
      );
    }
  } else {
    headline = 'Yes, if the expected grid window arrives.';
    if (isBatch) {
      explanation = `All ${count} proposed orders can meet their deadlines using the expected grid window, but the plan does not hold on confirmed power alone.`;
      reasons.push(
        `${meetingCount} of ${count} proposed orders can meet their deadlines using the expected grid window.`,
      );
    } else {
      explanation = `"${items[0].name}" can meet its deadline using the expected grid window, but the plan does not hold on confirmed power alone.`;
    }
    if (conditionalPlanLine) reasons.push(conditionalPlanLine);
    else reasons.push('This acceptance depends on the expected grid window; confirm it when it arrives.');
    for (const item of items) {
      const safeBlock = safeBlocks.get(item.jobId);
      if (!safeBlock) {
        reasons.push(`On confirmed power, "${item.name}" cannot be scheduled.`);
      } else if (!safeBlock.onTime) {
        reasons.push(
          `On confirmed power, "${item.name}" would finish at ${clock(safeBlock.end)}, after the ${clock(
            safeBlock.due,
          )} deadline.`,
        );
      } else if (item.block) {
        reasons.push(
          `"${item.name}" finishes at ${clock(item.block.end)} using ${sourceLabel(item.block)}, before its ${clock(
            item.block.due,
          )} deadline.`,
        );
      }
    }
    for (const change of safeWorsened) {
      reasons.push(`On confirmed power, adding ${subject} would make ${describeRiskChange(change)}.`);
    }
  }

  if (existingIssues.late.length > 0) {
    reasons.push(`Already late before ${subject}: ${listNames(existingIssues.late)}.`);
  }
  if (existingIssues.unscheduled.length > 0) {
    reasons.push(`Already unscheduled before ${subject}: ${listNames(existingIssues.unscheduled)}.`);
  }
  if (existing.conditional && !withOrder.conditional) {
    reasons.push('The existing plan relied on an expected grid window, but the updated plan does not.');
  }

  return {
    outcome,
    headline,
    explanation,
    reasons,
    existing: summarizePlan(existing),
    existingSafe: summarizePlan(existingSafe),
    withOrder: summarizePlan(withOrder),
    safeWithOrder: summarizePlan(safeWithOrder),
    existingConditional: existing.conditional,
    existingIssues,
    newlyAtRisk,
    worsenedExisting,
    delayedExisting,
    items,
    additionalCost,
    safeAdditionalCost,
    dependsOnAssumed,
  };
}
