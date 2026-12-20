/**
 * Distributed AI extraction quota policy and store resolution.
 *
 * Production uses an atomic Upstash Redis Lua script shared by every serverless
 * instance. When Redis is not configured in production, quota consumption fails
 * closed (AI intake returns a safe manual-fallback response). Local development
 * without Redis uses an in-process store so AI can still be tested locally.
 */
import { randomUUID } from 'node:crypto';
import { hashClientIdentifier } from './client-identity';
import {
  createMemoryQuotaStore,
  createUpstashQuotaStore,
  resolveUpstashConfig,
} from './quota-store';
import {
  QuotaStoreError,
  type QuotaDecision,
  type QuotaStore,
  type QuotaStoreConfig,
} from './quota-types';

export type RateLimitConfig = QuotaStoreConfig;
export type RateLimitResult = QuotaDecision;
export type { QuotaDecision, QuotaScope, QuotaStore } from './quota-types';

const DEFAULT_MAX_REQUESTS = 3;
const DEFAULT_WINDOW_SECONDS = 3600;
const DEFAULT_DAILY_CAP = 30;

const MAX_REQUESTS_BOUNDS = { min: 1, max: 100 } as const;
const WINDOW_SECONDS_BOUNDS = { min: 1, max: 86_400 } as const;
const DAILY_CAP_BOUNDS = { min: 1, max: 10_000 } as const;

type Env = Record<string, string | undefined>;

function readClampedInt(
  value: string | undefined,
  fallback: number,
  bounds: { min: number; max: number },
): number {
  if (typeof value !== 'string' || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(bounds.max, Math.max(bounds.min, Math.trunc(parsed)));
}

/**
 * Reads quota configuration from env at call time. Values are clamped to safe
 * bounds so a bad env value cannot disable protection.
 */
export function getRateLimitConfig(env: Env = process.env): RateLimitConfig {
  return {
    maxRequests: readClampedInt(env.AI_RATE_LIMIT_MAX, DEFAULT_MAX_REQUESTS, MAX_REQUESTS_BOUNDS),
    windowSeconds: readClampedInt(
      env.AI_RATE_LIMIT_WINDOW_SECONDS,
      DEFAULT_WINDOW_SECONDS,
      WINDOW_SECONDS_BOUNDS,
    ),
    dailyCap: readClampedInt(env.AI_DAILY_REQUEST_CAP, DEFAULT_DAILY_CAP, DAILY_CAP_BOUNDS),
  };
}

let devMemoryStore: QuotaStore | null = null;

/** Clears the local-development memory store. Intended for tests only. */
export function resetRateLimitsForTests(): void {
  devMemoryStore = null;
}

function isLocalDevelopment(env: Env): boolean {
  const nodeEnv = env.NODE_ENV ?? process.env.NODE_ENV;
  const vercel = env.VERCEL ?? process.env.VERCEL;
  return nodeEnv !== 'production' && vercel !== '1';
}

/** Resolve the configured distributed store, a local dev store, or fail closed. */
export function getDefaultQuotaStore(env: Env = process.env): QuotaStore {
  const upstash = resolveUpstashConfig(env);
  if (upstash) return createUpstashQuotaStore(upstash);
  if (isLocalDevelopment(env)) {
    if (!devMemoryStore) devMemoryStore = createMemoryQuotaStore();
    return devMemoryStore;
  }
  throw new QuotaStoreError('not_configured', 'AI quota storage is not configured.');
}

export interface ConsumeAiQuotaInput {
  /** Raw trusted client identifier (e.g. Vercel client IP); hashed before storage. */
  visitorIdentifier: string;
  nowMs?: number;
  requestId?: string;
  config?: RateLimitConfig;
  env?: Env;
  store?: QuotaStore;
}

/**
 * Hash the visitor identifier and atomically consume one extraction against the
 * visitor rolling window and global daily quota. Store failures throw
 * QuotaStoreError so callers can fail closed without leaking details.
 */
export async function consumeAiQuota(input: ConsumeAiQuotaInput): Promise<QuotaDecision> {
  const env = input.env ?? process.env;
  const store = input.store ?? getDefaultQuotaStore(env);
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const config = input.config ?? getRateLimitConfig(env);
  const visitorHash = hashClientIdentifier(input.visitorIdentifier, env);
  const requestId = input.requestId?.trim() || randomUUID();
  return store.consume({ visitorHash, nowMs, requestId, config });
}
