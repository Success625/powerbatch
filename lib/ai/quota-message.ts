import { clock } from '../format';
import {
  QUOTA_DAY_MS,
  QUOTA_WAT_OFFSET_MS,
  quotaDayKey,
  type QuotaScope,
  type QuotaStoreConfig,
} from './quota-types';

export interface QuotaExhaustedDetails {
  scope: QuotaScope;
  retryAfterSeconds: number;
  retryAt?: string;
  config: Pick<QuotaStoreConfig, 'maxRequests' | 'dailyCap'>;
  nowMs: number;
}

function formatWatTime(epochMs: number): string {
  // Round up to the next whole minute so the displayed retry time is never early.
  const roundedMs = Math.ceil(epochMs / 60_000) * 60_000;
  const shifted = roundedMs + QUOTA_WAT_OFFSET_MS;
  const minuteOfDay = Math.floor(((shifted % QUOTA_DAY_MS) + QUOTA_DAY_MS) % QUOTA_DAY_MS / 60_000);
  return `${clock(minuteOfDay % 1440)} WAT`;
}

/**
 * Natural, actionable feedback when an AI quota is exhausted. Mentions the
 * effective limit, when retry is possible, and how to continue without AI.
 */
export function quotaExhaustedMessage(details: QuotaExhaustedDetails): string {
  const { scope, config, nowMs } = details;
  const retryAfterSeconds = Math.max(1, Math.ceil(details.retryAfterSeconds || 1));
  const parsedRetryAt = details.retryAt ? Date.parse(details.retryAt) : Number.NaN;
  const retryAtMs = Number.isFinite(parsedRetryAt) ? parsedRetryAt : nowMs + retryAfterSeconds * 1000;
  const retryClock = formatWatTime(retryAtMs);
  const manual =
    'or enter this order manually below — scheduling, negotiation and offline use still work without AI.';

  if (scope === 'global') {
    const count = config.dailyCap;
    const noun = count === 1 ? 'extraction' : 'extractions';
    return `The shared AI quota for today (${count} ${noun}) has been used. Try again after ${retryClock}, ${manual}`;
  }

  const count = config.maxRequests;
  const noun = count === 1 ? 'extraction' : 'extractions';
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  const minuteLabel = minutes === 1 ? 'minute' : 'minutes';
  const sameDay = quotaDayKey(nowMs) === quotaDayKey(retryAtMs);
  const when = sameDay ? `at ${retryClock}` : `tomorrow at ${retryClock}`;
  return `You’ve used all ${count} AI ${noun} for this hour. Try again in about ${minutes} ${minuteLabel}, ${when}, ${manual}`;
}
