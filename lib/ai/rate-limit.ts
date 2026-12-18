/**
 * Minimal in-memory safeguards for the public AI intake endpoint.
 * State is per server instance only (no database or shared store).
 */

export interface RateLimitConfig {
  /** Maximum requests allowed per client key inside the sliding window. */
  maxRequests: number;
  /** Sliding window length in seconds. */
  windowSeconds: number;
  /** Maximum allowed requests across all keys per UTC calendar day. */
  dailyCap: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  reason?: 'rate' | 'daily';
}

const DEFAULT_MAX = 8;
const DEFAULT_WINDOW_SECONDS = 600;
const DEFAULT_DAILY_CAP = 120;

const MAX_REQUESTS_BOUNDS = { min: 1, max: 100 } as const;
const WINDOW_SECONDS_BOUNDS = { min: 1, max: 86_400 } as const;
const DAILY_CAP_BOUNDS = { min: 1, max: 10_000 } as const;

const DAY_MS = 86_400_000;
const MAX_TRACKED_KEYS = 1000;
const MAX_KEY_LENGTH = 200;

/** Per-key sliding-window timestamps in epoch milliseconds. */
const hitsByKey = new Map<string, number[]>();
/** Accepted request timestamps for the current UTC day, across all keys. */
let dailyHits: number[] = [];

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
 * Reads rate-limit configuration from env at call time.
 * Values are clamped to safe bounds so a bad env value cannot disable protection.
 */
export function getRateLimitConfig(env: Record<string, string | undefined> = process.env): RateLimitConfig {
  return {
    maxRequests: readClampedInt(env.AI_RATE_LIMIT_MAX, DEFAULT_MAX, MAX_REQUESTS_BOUNDS),
    windowSeconds: readClampedInt(env.AI_RATE_LIMIT_WINDOW_SECONDS, DEFAULT_WINDOW_SECONDS, WINDOW_SECONDS_BOUNDS),
    dailyCap: readClampedInt(env.AI_DAILY_REQUEST_CAP, DEFAULT_DAILY_CAP, DAILY_CAP_BOUNDS),
  };
}

function normalizeKey(key: string): string {
  const trimmed = typeof key === 'string' ? key.trim() : '';
  return trimmed ? trimmed.slice(0, MAX_KEY_LENGTH) : 'anonymous';
}

/** Removes keys whose most recent hit has expired from the sliding window. */
function pruneStaleKeys(cutoff: number): void {
  for (const [key, hits] of hitsByKey) {
    const latest = hits.length > 0 ? hits[hits.length - 1] : 0;
    if (latest <= cutoff) hitsByKey.delete(key);
  }
}

/** Clears all in-memory limiter state. Intended for tests only. */
export function resetRateLimitsForTests(): void {
  hitsByKey.clear();
  dailyHits = [];
}

/**
 * Checks the per-key sliding window and the global UTC daily cap.
 * Only allowed requests consume quota. Memory is bounded by pruning expired
 * timestamps, stale keys, and evicting the oldest tracked key at the key cap.
 */
export function checkRateLimit(key: string, now: number = Date.now()): RateLimitResult {
  const config = getRateLimitConfig();
  const currentTime = Number.isFinite(now) ? now : Date.now();
  const normalizedKey = normalizeKey(key);
  const windowMs = config.windowSeconds * 1000;
  const cutoff = currentTime - windowMs;

  const existing = hitsByKey.get(normalizedKey) ?? [];
  const recent = existing.filter((timestamp) => timestamp > cutoff);
  if (recent.length === 0) {
    if (existing.length > 0) hitsByKey.delete(normalizedKey);
  } else if (recent.length !== existing.length) {
    hitsByKey.set(normalizedKey, recent);
  }

  if (recent.length >= config.maxRequests) {
    const oldest = recent[0] ?? currentTime;
    const retryAfterSeconds = Math.max(
      1,
      Math.min(config.windowSeconds, Math.ceil((oldest + windowMs - currentTime) / 1000)),
    );
    return { allowed: false, retryAfterSeconds, reason: 'rate' };
  }

  const dayStart = Math.floor(currentTime / DAY_MS) * DAY_MS;
  const dayEnd = dayStart + DAY_MS;
  if (dailyHits.length > 0) {
    dailyHits = dailyHits.filter((timestamp) => timestamp >= dayStart && timestamp < dayEnd);
  }
  if (dailyHits.length >= config.dailyCap) {
    const retryAfterSeconds = Math.max(1, Math.ceil((dayEnd - currentTime) / 1000));
    return { allowed: false, retryAfterSeconds, reason: 'daily' };
  }

  // Bound the number of tracked keys before adding a new one.
  if (!hitsByKey.has(normalizedKey) && hitsByKey.size >= MAX_TRACKED_KEYS) {
    pruneStaleKeys(cutoff);
    while (hitsByKey.size >= MAX_TRACKED_KEYS) {
      const oldestKey = hitsByKey.keys().next().value;
      if (oldestKey === undefined) break;
      hitsByKey.delete(oldestKey);
    }
  }

  const activeHits = hitsByKey.get(normalizedKey) ?? recent;
  activeHits.push(currentTime);
  hitsByKey.set(normalizedKey, activeHits);
  dailyHits.push(currentTime);

  return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Best-effort client key for rate limiting: first x-forwarded-for entry,
 * then x-real-ip, then a shared 'anonymous' bucket.
 */
export function clientKeyFromRequest(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first.slice(0, 100);
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 100);
  return 'anonymous';
}
