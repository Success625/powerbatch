import { z } from 'zod';
import { validate } from './planner';
import { isValidISODate, todayISOInTimezone } from './format';
import type {
  CompletedJob,
  EnergyConfig,
  GridWindow,
  Job,
  PrinterSettings,
  WorkspaceEvent,
  WorkspaceEventType,
  WorkspaceState,
} from './types';
import { DEFAULT_TIMEZONE, MAX_JOBS, WORKSPACE_VERSION } from './types';

export { WORKSPACE_VERSION };
export const STORAGE_KEY = 'powerbatch-workspace-v3';
export const DEFAULT_PRINTER: PrinterSettings = { throughputPagesPerHour: 600, setupMinutes: 5 };

const gridWindowSchema = z.object({
  start: z.number().int().min(0).max(1440),
  end: z.number().int().min(0).max(1440),
  status: z.enum(['assumed', 'confirmed']),
});

const energySchema = z.object({
  now: z.number().int().min(0).max(1440),
  workStart: z.number().int().min(0).max(1440),
  workEnd: z.number().int().min(0).max(1440),
  generator: z.boolean(),
  generatorRate: z.number().int().min(0).max(100_000_000),
  gridRate: z.number().int().min(0).max(100_000_000),
  windows: z.array(gridWindowSchema).max(12),
});

const jobFields = {
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(100),
  minutes: z.number().int().min(1).max(720),
  ready: z.number().int().min(0).max(1440),
  due: z.number().int().min(0).max(1440),
  customer: z.string().max(100).optional(),
  jobType: z.string().max(60).optional(),
  quantity: z.number().int().min(1).max(1_000_000).optional(),
  pagesPerDocument: z.number().int().min(1).max(5000).optional(),
  notes: z.string().max(500).optional(),
  origin: z.enum(['manual', 'ai']).optional(),
};

const jobSchema = z.object(jobFields);
const completedSchema = z.object({
  ...jobFields,
  start: z.number().int().min(0).max(1440),
  end: z.number().int().min(0).max(1440),
  source: z.enum(['generator', 'grid']),
  status: z.enum(['assumed', 'confirmed']),
  cost: z.number().int().min(0),
  onTime: z.boolean(),
  completedAt: z.string().max(40).optional(),
});

const eventSchema = z.object({
  id: z.string().min(1).max(120),
  type: z.enum([
    'job_completed',
    'grid_confirmed',
    'grid_missed',
    'grid_went_off',
    'jobs_added',
    'job_updated',
    'job_removed',
    'settings_saved',
    'reset',
    'workspace_started',
  ]),
  at: z.number().int().min(0).max(1440),
  message: z.string().min(1).max(240),
});

const printerSchema = z.object({
  throughputPagesPerHour: z.number().int().min(1).max(200_000),
  setupMinutes: z.number().int().min(0).max(240),
});

const workspaceSchema = z.object({
  version: z.literal(WORKSPACE_VERSION),
  sample: z.boolean(),
  businessName: z.string().min(1).max(80),
  operationalDate: z.string().refine(isValidISODate, 'Invalid operational date'),
  timezone: z.string().min(1).max(60),
  printer: printerSchema,
  jobs: z.array(jobSchema).max(MAX_JOBS),
  completed: z.array(completedSchema).max(100),
  energy: energySchema,
  events: z.array(eventSchema).max(50),
});

/** Validate a workspace for persistence or use. Throws an Error with user-facing copy. */
export function validateWorkspace(value: unknown): WorkspaceState {
  const parsed = workspaceSchema.safeParse(value);
  if (!parsed.success) throw new Error('The saved workspace is incomplete or in an unsupported format.');
  validate(parsed.data);
  return parsed.data as WorkspaceState;
}

/** Parse a versioned workspace from localStorage. Throws for invalid or outdated data. */
export function parseStoredWorkspace(raw: string): WorkspaceState {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('Saved workspace is not valid JSON.');
  }
  if (!data || typeof data !== 'object' || (data as { version?: unknown }).version !== WORKSPACE_VERSION) {
    throw new Error('Saved workspace version is outdated.');
  }
  return validateWorkspace(data);
}

export function serializeWorkspace(state: WorkspaceState): string {
  return JSON.stringify(validateWorkspace(state));
}

/** Reproducible synthetic demonstration workspace (Tanke Print Studio, fictional). */
export function createSeed(operationalDate = todayISOInTimezone()): WorkspaceState {
  const date = isValidISODate(operationalDate) ? operationalDate : todayISOInTimezone();
  return {
    version: WORKSPACE_VERSION,
    sample: true,
    businessName: 'Tanke Print Studio',
    operationalDate: date,
    timezone: DEFAULT_TIMEZONE,
    printer: { ...DEFAULT_PRINTER },
    jobs: [
      {
        id: 'a',
        name: 'Urgent documents',
        minutes: 30,
        ready: 540,
        due: 600,
        jobType: 'Document printing',
        origin: 'manual',
      },
      {
        id: 'b',
        name: 'Project handouts',
        minutes: 40,
        ready: 540,
        due: 750,
        jobType: 'Printing',
        origin: 'manual',
      },
      {
        id: 'c',
        name: 'Bulk photocopies',
        minutes: 20,
        ready: 540,
        due: 780,
        jobType: 'Photocopying',
        origin: 'manual',
      },
    ],
    completed: [],
    energy: {
      now: 540,
      workStart: 540,
      workEnd: 1020,
      generator: true,
      generatorRate: 180_000,
      gridRate: 30_000,
      windows: [{ start: 660, end: 720, status: 'assumed' }],
    },
    events: [],
  };
}

/**
 * Clear demo orders and history so the owner can use their own shop.
 * Keeps the configured business details, hours, power settings and printer assumptions.
 */
export function createFreshWorkspace(state: WorkspaceState): WorkspaceState {
  const base: WorkspaceState = {
    ...state,
    sample: false,
    jobs: [],
    completed: [],
    events: state.events.slice(-19),
  };
  return validateWorkspace(
    appendEvent(base, 'workspace_started', state.energy.now, 'Started a fresh workspace.'),
  );
}

export function createId(prefix = 'id'): string {
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}

export function appendEvent(
  state: WorkspaceState,
  type: WorkspaceEventType,
  at: number,
  message: string,
): WorkspaceState {
  const event: WorkspaceEvent = {
    id: createId('evt'),
    type,
    at,
    message,
  };
  return {
    ...state,
    events: [...state.events.slice(-19), event],
  };
}

export function normalizeWindows(windows: GridWindow[]): GridWindow[] {
  return [...windows].sort((a, b) => a.start - b.start || a.end - b.end);
}

export function updatePrinterSettings(state: WorkspaceState, printer: PrinterSettings): WorkspaceState {
  return validateWorkspace({ ...state, printer });
}

export function emptyEnergy(): EnergyConfig {
  return {
    now: 540,
    workStart: 540,
    workEnd: 1020,
    generator: true,
    generatorRate: 180_000,
    gridRate: 30_000,
    windows: [],
  };
}

export function jobFromCompleted(record: CompletedJob): Job {
  const { start: _start, end: _end, source: _source, status: _status, cost: _cost, onTime: _onTime, completedAt: _at, ...job } = record;
  return job;
}
