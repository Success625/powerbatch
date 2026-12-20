/**
 * Shared contracts for the distributed AI extraction quota.
 * Pure types and West Africa Time (UTC+1, no DST) day helpers; no I/O.
 */

export const QUOTA_DAY_MS = 86_400_000;
/** Africa/Lagos is UTC+1 all year (no daylight saving). */
export const QUOTA_WAT_OFFSET_MS = 3_600_000;

/** Limits applied atomically per request. */
export interface QuotaStoreConfig {
  /** Maximum allowed extractions per visitor inside the rolling window. */
  maxRequests: number;
  /** Rolling visitor window in seconds. */
  windowSeconds: number;
  /** Maximum allowed extractions across all visitors per WAT calendar day. */
  dailyCap: number;
}

export type QuotaScope = 'visitor' | 'global';

export interface QuotaDecision {
  allowed: boolean;
  /** Which limit blocked the request; absent when allowed. */
  scope?: QuotaScope;
  /** Whole seconds until retry is possible; 0 when allowed. */
  retryAfterSeconds: number;
  /** Exact ISO instant when retry becomes possible; present when blocked. */
  retryAt?: string;
}

export interface QuotaConsumeInput {
  /** Opaque hashed visitor identifier; never a raw IP or customer data. */
  visitorHash: string;
  /** Current epoch milliseconds. */
  nowMs: number;
  /** Unique per request so concurrent hits cannot overwrite each other. */
  requestId: string;
  config: QuotaStoreConfig;
}

export interface QuotaStore {
  /**
   * Atomically check the visitor rolling window and global daily quota, then
   * consume one request from both only if allowed.
   */
  consume(input: QuotaConsumeInput): Promise<QuotaDecision>;
}

export type QuotaStoreErrorCode = 'not_configured' | 'unavailable' | 'timeout' | 'invalid_response';

/** Safe store error: never carries credentials, URLs, visitor identifiers or messages. */
export class QuotaStoreError extends Error {
  readonly code: QuotaStoreErrorCode;

  constructor(code: QuotaStoreErrorCode, message = 'AI quota store is unavailable.') {
    super(message);
    this.name = 'QuotaStoreError';
    this.code = code;
  }
}

export interface QuotaDayBounds {
  /** Calendar date in West Africa Time, YYYY-MM-DD. */
  dayKey: string;
  /** Epoch milliseconds of 00:00 WAT on that date. */
  dayStartMs: number;
  /** Epoch milliseconds of the next 00:00 WAT. */
  dayEndMs: number;
}

/** West Africa Time calendar-day boundaries for a given epoch millisecond. */
export function quotaDayBounds(nowMs: number): QuotaDayBounds {
  const current = Number.isFinite(nowMs) ? nowMs : Date.now();
  const shifted = current + QUOTA_WAT_OFFSET_MS;
  const shiftedDayStart = Math.floor(shifted / QUOTA_DAY_MS) * QUOTA_DAY_MS;
  const dayStartMs = shiftedDayStart - QUOTA_WAT_OFFSET_MS;
  const dayEndMs = dayStartMs + QUOTA_DAY_MS;
  const dayKey = new Date(shiftedDayStart).toISOString().slice(0, 10);
  return { dayKey, dayStartMs, dayEndMs };
}

export function quotaDayKey(nowMs: number): string {
  return quotaDayBounds(nowMs).dayKey;
}

export function quotaDayEndMs(nowMs: number): number {
  return quotaDayBounds(nowMs).dayEndMs;
}
