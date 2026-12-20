/**
 * Distributed AI extraction quota store.
 *
 * Both implementations evaluate the visitor rolling window and the global WAT
 * daily cap as one atomic decision and only consume quota when allowed.
 * Callers must pass opaque identifiers (hashed visitor id and request id);
 * this module never logs or persists raw IPs or customer messages.
 */

import {
  QuotaStoreError,
  quotaDayBounds,
  type QuotaConsumeInput,
  type QuotaDecision,
  type QuotaScope,
  type QuotaStore,
} from './quota-types';

export const DEFAULT_QUOTA_KEY_PREFIX = 'pb:ai:v1:';

/**
 * Single atomic Redis Lua script for Upstash.
 *
 * KEYS[1] = visitor rolling-window sorted set
 * KEYS[2] = global daily counter
 * ARGV[1] = nowMs
 * ARGV[2] = windowMs
 * ARGV[3] = maxRequests
 * ARGV[4] = dailyCap
 * ARGV[5] = dayEndMs
 * ARGV[6] = requestId
 *
 * Returns { allowedFlag, scopeOrOk, retryMsOrZero, count }.
 */
export const UPSTASH_QUOTA_SCRIPT: string = `
local visitorKey = KEYS[1]
local globalKey = KEYS[2]

local nowMs = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local maxRequests = tonumber(ARGV[3])
local dailyCap = tonumber(ARGV[4])
local dayEndMs = tonumber(ARGV[5])
local requestId = ARGV[6]

local cutoff = nowMs - windowMs
redis.call('ZREMRANGEBYSCORE', visitorKey, '-inf', cutoff)

local visitorCount = redis.call('ZCARD', visitorKey)
if visitorCount >= maxRequests then
  local oldest = redis.call('ZRANGE', visitorKey, 0, 0, 'WITHSCORES')
  local oldestScore = nowMs
  if oldest and #oldest >= 2 then
    oldestScore = tonumber(oldest[2])
  end
  local retryMs = oldestScore + windowMs - nowMs
  if retryMs < 1 then
    retryMs = 1
  end
  return {0, 'visitor', retryMs, visitorCount}
end

local globalCount = tonumber(redis.call('GET', globalKey) or '0')
if not globalCount then
  globalCount = 0
end
if globalCount >= dailyCap then
  local retryMs = dayEndMs - nowMs
  if retryMs < 1 then
    retryMs = 1
  end
  return {0, 'global', retryMs, globalCount}
end

redis.call('ZADD', visitorKey, nowMs, requestId)
redis.call('PEXPIRE', visitorKey, windowMs + 1000)

local newGlobalCount = redis.call('INCR', globalKey)
local globalTtl = redis.call('PTTL', globalKey)
if globalTtl < 0 then
  redis.call('PEXPIREAT', globalKey, dayEndMs)
end

return {1, 'ok', 0, newGlobalCount}
`.trim();

export interface UpstashQuotaStoreOptions {
  url: string;
  token: string;
  keyPrefix?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface ValidatedConsumeInput {
  visitorHash: string;
  requestId: string;
  nowMs: number;
  maxRequests: number;
  windowMs: number;
  dailyCap: number;
  dayKey: string;
  dayEndMs: number;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0;
}

function validateConsumeInput(input: QuotaConsumeInput): ValidatedConsumeInput {
  if (!input || typeof input !== 'object') {
    throw new TypeError('Quota input is required.');
  }

  const { visitorHash, requestId, nowMs, config } = input;

  if (typeof visitorHash !== 'string' || visitorHash.trim().length === 0) {
    throw new TypeError('visitorHash must be a non-empty string.');
  }
  if (typeof requestId !== 'string' || requestId.trim().length === 0) {
    throw new TypeError('requestId must be a non-empty string.');
  }
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
    throw new RangeError('nowMs must be a finite number.');
  }
  if (!config || typeof config !== 'object') {
    throw new TypeError('Quota configuration is required.');
  }

  const { maxRequests, windowSeconds, dailyCap } = config;
  if (!isPositiveInteger(maxRequests)) {
    throw new RangeError('maxRequests must be a positive integer.');
  }
  if (!isPositiveInteger(windowSeconds)) {
    throw new RangeError('windowSeconds must be a positive integer.');
  }
  if (!isPositiveInteger(dailyCap)) {
    throw new RangeError('dailyCap must be a positive integer.');
  }

  const windowMs = windowSeconds * 1000;
  if (!Number.isFinite(windowMs)) {
    throw new RangeError('windowSeconds is too large.');
  }

  const bounds = quotaDayBounds(nowMs);
  return {
    visitorHash,
    requestId,
    nowMs,
    maxRequests,
    windowMs,
    dailyCap,
    dayKey: bounds.dayKey,
    dayEndMs: bounds.dayEndMs,
  };
}

function blockedDecision(scope: QuotaScope, nowMs: number, retryMs: number): QuotaDecision {
  const safeRetryMs = Math.max(1, retryMs);
  return {
    allowed: false,
    scope,
    retryAfterSeconds: Math.max(1, Math.ceil(safeRetryMs / 1000)),
    retryAt: new Date(nowMs + safeRetryMs).toISOString(),
  };
}

function normalizeKeyPrefix(keyPrefix?: string): string {
  const raw = typeof keyPrefix === 'string' && keyPrefix.length > 0 ? keyPrefix : DEFAULT_QUOTA_KEY_PREFIX;
  return raw.endsWith(':') ? raw : `${raw}:`;
}

function normalizeEndpoint(url: string): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return '';
  return trimmed.replace(/\/+$/, '');
}

function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * In-process quota store with the same semantics as the Redis script.
 * Intended for local development (NODE_ENV !== 'production') and tests only;
 * state is per instance and is not shared between server instances.
 */
export function createMemoryQuotaStore(): QuotaStore {
  const visitorHits = new Map<string, Map<string, number>>();
  const globalCounts = new Map<string, number>();

  return {
    async consume(input: QuotaConsumeInput): Promise<QuotaDecision> {
      const validated = validateConsumeInput(input);
      const cutoff = validated.nowMs - validated.windowMs;

      let hits = visitorHits.get(validated.visitorHash);
      if (hits) {
        for (const [member, score] of hits) {
          if (score <= cutoff) hits.delete(member);
        }
        if (hits.size === 0) {
          visitorHits.delete(validated.visitorHash);
          hits = undefined;
        }
      }

      const activeHits = hits ?? new Map<string, number>();
      const visitorCount = activeHits.size;
      if (visitorCount >= validated.maxRequests) {
        let oldest = Number.POSITIVE_INFINITY;
        for (const score of activeHits.values()) {
          if (score < oldest) oldest = score;
        }
        if (!Number.isFinite(oldest)) oldest = validated.nowMs;
        const retryMs = Math.max(1, oldest + validated.windowMs - validated.nowMs);
        return blockedDecision('visitor', validated.nowMs, retryMs);
      }

      const globalCount = globalCounts.get(validated.dayKey) ?? 0;
      if (globalCount >= validated.dailyCap) {
        const retryMs = Math.max(1, validated.dayEndMs - validated.nowMs);
        return blockedDecision('global', validated.nowMs, retryMs);
      }

      activeHits.set(validated.requestId, validated.nowMs);
      visitorHits.set(validated.visitorHash, activeHits);
      globalCounts.set(validated.dayKey, globalCount + 1);

      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

function parseNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAbortLike(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: unknown }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

function parseUpstashDecision(payload: unknown, nowMs: number): QuotaDecision {
  if (!isRecord(payload)) {
    throw new QuotaStoreError('invalid_response');
  }

  if ('error' in payload && payload.error !== null && payload.error !== undefined && payload.error !== '') {
    throw new QuotaStoreError('unavailable');
  }

  const result = payload.result;
  if (!Array.isArray(result) || result.length !== 4) {
    throw new QuotaStoreError('invalid_response');
  }

  const flag = parseNumber(result[0]);
  const scopeOrOk = result[1];
  const retryMs = parseNumber(result[2]);
  const count = parseNumber(result[3]);

  if (flag !== 1 && flag !== 0) {
    throw new QuotaStoreError('invalid_response');
  }
  if (retryMs === null || count === null || !Number.isInteger(count) || count < 0) {
    throw new QuotaStoreError('invalid_response');
  }

  if (flag === 1) {
    if (scopeOrOk !== 'ok' || retryMs !== 0) {
      throw new QuotaStoreError('invalid_response');
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (scopeOrOk !== 'visitor' && scopeOrOk !== 'global') {
    throw new QuotaStoreError('invalid_response');
  }
  if (!(retryMs > 0)) {
    throw new QuotaStoreError('invalid_response');
  }

  return blockedDecision(scopeOrOk, nowMs, retryMs);
}

/**
 * Upstash Redis REST driver. Every consume is one EVAL round trip so the
 * visitor window and global daily cap are checked and consumed atomically.
 */
export function createUpstashQuotaStore(options: UpstashQuotaStoreOptions): QuotaStore {
  const endpoint = normalizeEndpoint(options?.url);
  const token = typeof options?.token === 'string' ? options.token.trim() : '';
  if (!endpoint || !token) {
    throw new QuotaStoreError('not_configured');
  }

  const keyPrefix = normalizeKeyPrefix(options.keyPrefix);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : 3000;

  return {
    async consume(input: QuotaConsumeInput): Promise<QuotaDecision> {
      const validated = validateConsumeInput(input);

      const visitorKey = `${keyPrefix}visitor:${validated.visitorHash}`;
      const globalKey = `${keyPrefix}global:${validated.dayKey}`;
      const command = [
        'EVAL',
        UPSTASH_QUOTA_SCRIPT,
        '2',
        visitorKey,
        globalKey,
        String(validated.nowMs),
        String(validated.windowMs),
        String(validated.maxRequests),
        String(validated.dailyCap),
        String(validated.dayEndMs),
        validated.requestId,
      ];

      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new QuotaStoreError('timeout'));
        }, timeoutMs);
      });

      try {
        const operation = (async (): Promise<QuotaDecision> => {
          const response = await fetchImpl(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(command),
            cache: 'no-store',
            signal: controller.signal,
          });

          if (!response?.ok) {
            throw new QuotaStoreError('unavailable');
          }

          let payload: unknown;
          try {
            payload = await response.json();
          } catch (error) {
            if (controller.signal.aborted || isAbortLike(error)) {
              throw new QuotaStoreError('timeout');
            }
            throw new QuotaStoreError('invalid_response');
          }

          return parseUpstashDecision(payload, validated.nowMs);
        })();

        return await Promise.race([operation, timeoutPromise]);
      } catch (error) {
        if (error instanceof QuotaStoreError) throw error;
        if (controller.signal.aborted || isAbortLike(error)) {
          throw new QuotaStoreError('timeout');
        }
        throw new QuotaStoreError('unavailable');
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    },
  };
}

/**
 * Resolves Upstash REST credentials from env at call time.
 * Prefers UPSTASH_REDIS_REST_URL/TOKEN, then Vercel Marketplace KV_REST_API_URL/TOKEN.
 */
export function resolveUpstashConfig(
  env: Record<string, string | undefined> = process.env,
): { url: string; token: string } | null {
  const readPair = (urlKey: string, tokenKey: string): { url: string; token: string } | null => {
    const rawUrl = env?.[urlKey];
    const rawToken = env?.[tokenKey];
    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    const token = typeof rawToken === 'string' ? rawToken.trim() : '';
    if (!url || !token || !isHttpUrl(url)) return null;
    return { url: url.replace(/\/+$/, ''), token };
  };

  return readPair('UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN')
    ?? readPair('KV_REST_API_URL', 'KV_REST_API_TOKEN');
}
