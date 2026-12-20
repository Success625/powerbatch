/**
 * Trusted client identification for AI quota accounting.
 *
 * On Vercel, platform headers are overwritten at the edge and cannot be spoofed
 * by callers (see Vercel request-header docs); x-vercel-forwarded-for is preferred
 * because it survives an upstream proxy overwriting x-forwarded-for. Off Vercel,
 * forwarded headers are ignored unless the operator explicitly configures a
 * trusted reverse proxy. Raw identifiers are never stored in Redis or returned.
 */
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

export type ClientIdentitySource = 'vercel' | 'trusted-proxy' | 'local' | 'unknown';

export interface ClientIdentity {
  /** Normalised public IP, or a shared fallback bucket when no trusted IP exists. */
  identifier: string;
  source: ClientIdentitySource;
}

type Env = Record<string, string | undefined>;

function normalizeIp(raw: string | null): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  if (!candidate || candidate.length > 100) return null;
  // Tolerate bracketed or zone-qualified IPv6 forms; reject ports and garbage.
  if (candidate.startsWith('[') && candidate.endsWith(']')) candidate = candidate.slice(1, -1);
  const zoneIndex = candidate.indexOf('%');
  if (zoneIndex > 0) candidate = candidate.slice(0, zoneIndex);
  const version = isIP(candidate);
  if (version === 0) return null;
  return candidate.toLowerCase();
}

function firstValidIp(headerValue: string | null): string | null {
  if (!headerValue) return null;
  for (const part of headerValue.split(',')) {
    const ip = normalizeIp(part);
    if (ip) return ip;
  }
  return null;
}

function lastValidIp(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const parts = headerValue.split(',');
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const ip = normalizeIp(parts[index]);
    if (ip) return ip;
  }
  return null;
}

/** Derive a client identity using only headers controlled by the hosting platform. */
export function getClientIdentity(request: Request, env: Env = process.env): ClientIdentity {
  if (env.VERCEL === '1') {
    // Vercel overwrites these headers at the edge and does not forward
    // client-supplied values. Prefer Vercel's own header in case a proxy in
    // front of Vercel rewrote x-forwarded-for.
    for (const name of ['x-vercel-forwarded-for', 'x-forwarded-for', 'x-real-ip']) {
      const ip = firstValidIp(request.headers.get(name));
      if (ip) return { identifier: ip, source: 'vercel' };
    }
    // Missing/invalid platform headers share one bucket so callers cannot bypass
    // the per-visitor quota by sending malformed forwarding headers.
    return { identifier: 'unknown', source: 'unknown' };
  }

  if (env.AI_TRUST_PROXY_HEADERS === '1') {
    // Opt-in for self-hosted deployments behind a reverse proxy that overwrites
    // x-forwarded-for (or appends the proxy-observed client at the right).
    const ip = lastValidIp(request.headers.get('x-forwarded-for'));
    if (ip) return { identifier: ip, source: 'trusted-proxy' };
    return { identifier: 'unknown', source: 'unknown' };
  }

  // Local development/preview without a trusted proxy: ignore all caller-supplied
  // forwarding headers. All local requests share one bucket, which cannot be spoofed.
  return { identifier: 'local', source: 'local' };
}

/** Raw trusted identifier for dependency injection/tests; never send this to storage or logs. */
export function clientKeyFromRequest(request: Request, env: Env = process.env): string {
  return getClientIdentity(request, env).identifier;
}

/**
 * Opaque, non-reversible visitor key stored in the quota database.
 * HMAC-SHA256 with an optional server-side salt, truncated to 32 base64url chars.
 */
export function hashClientIdentifier(identifier: string, env: Env = process.env): string {
  const normalized = (typeof identifier === 'string' ? identifier.trim() : '').slice(0, 128) || 'unknown';
  const salt = (env.AI_QUOTA_HASH_SALT ?? '').trim() || 'powerbatch-ai-quota-v1';
  return createHmac('sha256', salt).update(normalized, 'utf8').digest('base64url').slice(0, 32);
}
