/**
 * Shared domain and API contracts for PowerBatch.
 * The planner module is intentionally independent of React, Next.js and network code.
 */

export const SLOT_MINUTES = 5;
export const MAX_JOBS = 8;
export const MAX_HORIZON_MINUTES = 720;
export const DEFAULT_TIMEZONE = 'Africa/Lagos';

export type PowerSource = 'generator' | 'grid';
export type GridWindowStatus = 'assumed' | 'confirmed';
export type JobOrigin = 'manual' | 'ai';
export type JobRiskStatus = 'on_time' | 'late' | 'unscheduled';

export interface GridWindow {
  /** Minutes after midnight. */
  start: number;
  /** Minutes after midnight, exclusive end. */
  end: number;
  status: GridWindowStatus;
}

export interface EnergyConfig {
  /** Current operational planning time, minutes after midnight. */
  now: number;
  /** Opening time of the working day, minutes after midnight. */
  workStart: number;
  /** Closing time / end of the planning horizon, minutes after midnight. */
  workEnd: number;
  generator: boolean;
  /** Generator operating cost in kobo per hour. */
  generatorRate: number;
  /** Grid electricity operating cost in kobo per hour. */
  gridRate: number;
  /**
   * Known grid availability intervals. `confirmed` means observed/verified availability;
   * `assumed` means an expectation that must be confirmed before work can be recorded as finished.
   */
  windows: GridWindow[];
}

export interface Job {
  id: string;
  name: string;
  /** Raw production minutes. Planner rounds up to five-minute slots. */
  minutes: number;
  /** Earliest production start, minutes after midnight. */
  ready: number;
  /** Customer deadline, minutes after midnight. */
  due: number;
  customer?: string;
  jobType?: string;
  /** Number of copies or items ordered. This is not a page count. */
  quantity?: number;
  /** Pages in one copy/document when explicitly stated or supplied by the owner. */
  pagesPerDocument?: number;
  notes?: string;
  origin?: JobOrigin;
}

/**
 * Energy cost unit: rate (kobo/hour) multiplied by duration (minutes).
 * Convert to naira with costNaira(numerator) = numerator / 6000.
 */
export interface PlannedBlock extends Job {
  start: number;
  end: number;
  source: PowerSource;
  status: GridWindowStatus;
  /** Energy cost numerator, kobo/hour × minutes. */
  cost: number;
  onTime: boolean;
}

export interface CompletedJob extends Job {
  start: number;
  end: number;
  source: PowerSource;
  status: GridWindowStatus;
  cost: number;
  onTime: boolean;
  completedAt?: string;
}

export interface PlanMetrics {
  blocks: PlannedBlock[];
  unscheduled: Job[];
  late: PlannedBlock[];
  /** Number of jobs finished on time (completed + planned), includes completed history. */
  onTime: number;
  tardiness: number;
  /** Total energy cost numerator including completed history. */
  cost: number;
  /** Energy cost numerator for pending planned blocks only. */
  pendingCost: number;
  /** Total generator minutes including completed history. */
  gen: number;
  /** Total jobs: pending + completed. */
  total: number;
  /** Number of completed jobs. */
  done: number;
  /** True when any planned block relies on an assumed grid window. */
  conditional: boolean;
}

export interface PlannerState {
  jobs: Job[];
  completed: CompletedJob[];
  energy: EnergyConfig;
}

export interface OptimizeOptions {
  /** When false, assumed grid windows are ignored. Defaults to true. */
  allowAssumed?: boolean;
  /** When false, no job may use the generator. Defaults to true. */
  allowGenerator?: boolean;
  /** Generator power is only available to jobs starting at or after this minute. */
  generatorFrom?: number;
  /** Existing job ids whose on-time completion is prioritised ahead of everything else when feasible. */
  preserveOnTime?: string[];
}

export interface ComparisonResult {
  plan: PlanMetrics;
  immediate: PlanMetrics;
  safe: PlanMetrics;
  /** True when the plan and immediate baseline schedule the same pending jobs. */
  comparable: boolean;
  /** Immediate cost minus plan cost numerator, or null when not comparable. */
  saving: number | null;
}

export interface PlanSummary {
  onTime: number;
  total: number;
  pendingCount: number;
  scheduledCount: number;
  lateCount: number;
  unscheduledCount: number;
  /** Total energy cost numerator (including completed history). */
  cost: number;
  pendingCost: number;
  genMinutes: number;
  conditional: boolean;
}

export type AcceptanceOutcome = 'accept' | 'accept_conditional' | 'review' | 'cannot_meet';

export interface JobRiskChange {
  id: string;
  name: string;
  before: JobRiskStatus;
  after: JobRiskStatus;
  beforeEnd: number | null;
  afterEnd: number | null;
}

export interface EarliestCompletion {
  start: number;
  end: number;
  source: PowerSource;
  status: GridWindowStatus;
  conditional: boolean;
  onTime: boolean;
}

export interface ProposedOrderResult {
  jobId: string;
  name: string;
  /** Customer's requested deadline, preserved even when the order is unscheduled. */
  requestedDue: number;
  scheduled: boolean;
  onTime: boolean;
  conditional: boolean;
  block: PlannedBlock | null;
  earliest: EarliestCompletion | null;
}

export interface AcceptanceAssessment {
  outcome: AcceptanceOutcome;
  headline: string;
  explanation: string;
  reasons: string[];
  existing: PlanSummary;
  existingSafe: PlanSummary;
  withOrder: PlanSummary;
  safeWithOrder: PlanSummary;
  /** Whether the current plan already depends on an assumed grid window. */
  existingConditional: boolean;
  /** Pending existing jobs that were already late or unscheduled before the new order. */
  existingIssues: { late: string[]; unscheduled: string[] };
  /** Existing jobs that were on time before and are late/unscheduled after adding the order. */
  newlyAtRisk: JobRiskChange[];
  /** Existing jobs that become more at risk because of the new order (including already-late jobs pushed out). */
  worsenedExisting: JobRiskChange[];
  /** Existing scheduled jobs whose completion moves later while their risk status does not worsen. */
  delayedExisting: JobRiskChange[];
  items: ProposedOrderResult[];
  /** Net energy cost change numerator in the conditional plan (null if no proposed job is scheduled there). */
  additionalCost: number | null;
  /** Net energy cost change numerator in the confirmed-only plan (null if no proposed job is scheduled there). */
  safeAdditionalCost: number | null;
  dependsOnAssumed: boolean;
}

/* ---------- Deadline negotiation contracts ---------- */

export interface AlternativeDeadlineItem {
  jobId: string;
  name: string;
  requestedDue: number;
  /** Earliest validated five-minute deadline that can be offered; never earlier than requestedDue. */
  alternativeDue: number;
  /** True when alternativeDue is later than the customer's requested deadline. */
  moved: boolean;
  /** Actual completion time of this order in the validated alternative plan. */
  completion: number;
  block: PlannedBlock;
}

export interface AlternativeDeadlinePlan {
  /** `confirmed` holds on confirmed power alone; `conditional` relies on the expected grid window. */
  scenario: 'confirmed' | 'conditional';
  conditional: boolean;
  items: AlternativeDeadlineItem[];
  /** Validated new deadline for every proposed order, keyed by job id. */
  deadlines: Record<string, number>;
  /** Existing workload under the same power scenario before adding the proposed orders. */
  existing: PlanSummary;
  withAlternative: PlanSummary;
  /** withAlternative.cost - existing.cost (same scenario, includes completed history in both). */
  additionalCost: number | null;
  /** withAlternative.genMinutes - existing.genMinutes. */
  additionalGeneratorMinutes: number;
  /** Existing deadlines that remain met but finish later in the validated plan. */
  delayedExisting: JobRiskChange[];
  /** Jobs planned on the assumed grid in this alternative, if any. */
  assumedJobNames: string[];
  /** Deterministic plain-language reasons and trade-offs. */
  reasons: string[];
}

export interface OrderNegotiation {
  /** Earliest validated alternative that needs no expected grid window. */
  confirmed: AlternativeDeadlinePlan | null;
  /** Earliest validated alternative that genuinely depends on the expected grid window. */
  conditional: AlternativeDeadlinePlan | null;
  /** Earliest alternative overall (ties prefer confirmed), or null when none exists. */
  recommended: AlternativeDeadlinePlan | null;
  /** True when the recommended alternative actually moves at least one proposed deadline later. */
  needed: boolean;
  /** Honest explanation when no alternative fits within today's working hours. */
  noAlternativeReason: string | null;
}

/* ---------- Power contingency contracts ---------- */

export type InterventionStatus =
  | 'available'
  | 'not_required'
  | 'not_applicable'
  | 'existing_infeasible'
  | 'no_fallback_power'
  | 'fallback_cannot_protect';

export interface LatestSafeIntervention {
  status: InterventionStatus;
  /** Latest five-minute slot (minutes after midnight) to start generator backup; null unless available. */
  minutes: number | null;
  /** Deterministic plain-language instruction or explanation. */
  explanation: string;
  /** Explicit assumptions behind the calculation. */
  assumptions: string[];
  /** Plan with the generator available only from `minutes` onward, when status is available. */
  atLimit: PlanSummary | null;
  /** Plan using confirmed sources alone with no generator, when evaluated. */
  withoutGenerator: PlanSummary | null;
}

export interface ContingencyJobRisk {
  id: string;
  name: string;
  recommendedStatus: JobRiskStatus;
  fallbackStatus: JobRiskStatus;
  recommendedEnd: number | null;
  fallbackEnd: number | null;
}

export interface ContingencyAnalysis {
  material: true;
  recommended: PlanSummary;
  fallback: PlanSummary;
  /** fallback.cost - recommended.cost (energy cost numerator). */
  costDelta: number;
  /** fallback.genMinutes - recommended.genMinutes. */
  generatorMinutesDelta: number;
  /** fallback.onTime - recommended.onTime. */
  onTimeDelta: number;
  /** Jobs relying on the expected grid window in the recommended plan. */
  expectedJobNames: string[];
  /** Pending jobs at risk if the expected window fails. */
  fallbackAtRisk: ContingencyJobRisk[];
  /** Pending jobs that were on time in the recommended plan but at risk in the fallback. */
  newlyAtRisk: ContingencyJobRisk[];
  /** Deterministic comparison lines suitable for progressive-disclosure UI. */
  comparison: string[];
  intervention: LatestSafeIntervention;
  /** One-sentence business-language summary. */
  summary: string;
}

/* ---------- AI extraction contracts ---------- */

export interface DraftTime {
  /** Resolved calendar date in YYYY-MM-DD, or null when the message does not make it clear. */
  date: string | null;
  /** Minutes after midnight (0–1439), or null when no clear time was stated. */
  minutes: number | null;
  /** The original phrase from the message, for owner review. */
  raw: string | null;
}

export interface ExtractedOrderDraft {
  name: string | null;
  customerName: string | null;
  jobType: string | null;
  /** Copies or items explicitly ordered; never a page count. */
  quantity: number | null;
  /** Pages in one document/copy when explicitly stated; never guessed from copies. */
  pagesPerDocument: number | null;
  /** Only populated when the message explicitly states production duration. */
  durationMinutes: number | null;
  deadline: DraftTime | null;
  earliestStart: DraftTime | null;
  notes: string | null;
}

export type DraftMissingField = 'name' | 'duration' | 'deadline';

export interface OrderDraft extends ExtractedOrderDraft {
  /** Deterministically derived from missing values; never trusted from the model. */
  missingFields: DraftMissingField[];
  /** Human clarification prompt derived from missing fields. */
  clarification: string | null;
}

export interface ExtractionContext {
  businessName: string;
  /** Operational date in YYYY-MM-DD. */
  date: string;
  now: number;
  workStart: number;
  workEnd: number;
  timezone: string;
}

export interface ExtractionRequest {
  message: string;
  context: ExtractionContext;
}

export interface ExtractionResponse {
  orders: OrderDraft[];
}

export type ApiErrorCode =
  | 'not_configured'
  | 'access_denied'
  | 'invalid_request'
  | 'rate_limited'
  | 'quota_unavailable'
  | 'extraction_failed'
  | 'ai_unavailable';

export type RateLimitScope = 'visitor' | 'global';

export interface ApiErrorBody {
  error: ApiErrorCode;
  message: string;
  /** Present on `rate_limited`: which AI quota was exhausted. */
  scope?: RateLimitScope;
  /** Present on `rate_limited`: whole seconds until retry is possible. */
  retryAfterSeconds?: number;
  /** Present on `rate_limited`: ISO instant when retry becomes possible. */
  retryAt?: string;
}

/* ---------- Workspace persistence contracts ---------- */

export type WorkspaceEventType =
  | 'job_completed'
  | 'grid_confirmed'
  | 'grid_missed'
  | 'grid_went_off'
  | 'jobs_added'
  | 'job_updated'
  | 'job_removed'
  | 'settings_saved'
  | 'reset'
  | 'workspace_started';

export interface WorkspaceEvent {
  id: string;
  type: WorkspaceEventType;
  /** Operational time when the event occurred, minutes after midnight. */
  at: number;
  message: string;
}

export const WORKSPACE_VERSION = 3 as const;

export interface PrinterSettings {
  /** Estimated output speed of the shop's main printer/photocopier in pages per hour. */
  throughputPagesPerHour: number;
  /** Setup allowance in minutes added to each estimated job. */
  setupMinutes: number;
}

export interface WorkspaceState extends PlannerState {
  version: typeof WORKSPACE_VERSION;
  sample: boolean;
  businessName: string;
  /** The calendar day this workspace plans for (YYYY-MM-DD). */
  operationalDate: string;
  timezone: string;
  /** Assumptions used only to estimate production time; the owner can always override. */
  printer: PrinterSettings;
  events: WorkspaceEvent[];
}
