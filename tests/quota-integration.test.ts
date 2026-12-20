import test from 'node:test';
import assert from 'node:assert/strict';
import { createExtractHandler } from '../app/api/extract-orders/route';
import {
  clientKeyFromRequest,
  getClientIdentity,
  hashClientIdentifier,
} from '../lib/ai/client-identity';
import {
  consumeAiQuota,
  getRateLimitConfig,
  resetRateLimitsForTests,
} from '../lib/ai/rate-limit';
import {
  createMemoryQuotaStore,
  resolveUpstashConfig,
} from '../lib/ai/quota-store';
import {
  QuotaStoreError,
  quotaDayBounds,
  type QuotaConsumeInput,
  type QuotaStore,
} from '../lib/ai/quota-types';
import type { ApiErrorBody, ExtractionContext } from '../lib/types';

const CONTEXT: ExtractionContext = {
  businessName: 'Tanke Print Studio',
  date: '2026-12-18',
  now: 540,
  workStart: 540,
  workEnd: 1020,
  timezone: 'Africa/Lagos',
};

function jsonRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://powerbatch.vercel.app/api/extract-orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function validBody(message = 'Print 20 copies of my 2-page flyer by noon.') {
  return { message, context: CONTEXT };
}

async function withEnv<T>(
  overrides: Record<string, string | undefined>,
  fn: () => T | Promise<T>,
): Promise<T> {
  const saved = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    saved.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function headersObject(headers: Record<string, string>): Request {
  return new Request('https://powerbatch.vercel.app/api/extract-orders', {
    method: 'POST',
    headers,
  });
}

/* ---------- Trusted client identification and opaque hashing ---------- */

test('on Vercel, trusted platform headers identify the visitor while spoofed headers are ignored', () => {
  const both = new Request('https://powerbatch.vercel.app/api/extract-orders', {
    method: 'POST',
    headers: {
      'x-vercel-forwarded-for': '203.0.113.7',
      'x-forwarded-for': '198.51.100.4',
      'x-real-ip': '192.0.2.9',
      'cf-connecting-ip': '1.1.1.1',
      forwarded: 'for=5.6.7.8',
    },
  });
  assert.deepEqual(getClientIdentity(both, { VERCEL: '1' }), {
    identifier: '203.0.113.7',
    source: 'vercel',
  });

  // If x-forwarded-for was overwritten upstream, Vercel's own header still wins.
  const forwardedOnly = new Request('https://powerbatch.vercel.app/api/extract-orders', {
    method: 'POST',
    headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' },
  });
  assert.deepEqual(getClientIdentity(forwardedOnly, { VERCEL: '1' }), {
    identifier: '203.0.113.7',
    source: 'vercel',
  });

  // IPv6 is normalised and invalid/missing platform values share one safe bucket.
  const ipv6 = headersObject({ 'x-vercel-forwarded-for': '2001:DB8::1' });
  assert.deepEqual(getClientIdentity(ipv6, { VERCEL: '1' }), {
    identifier: '2001:db8::1',
    source: 'vercel',
  });
  const garbage = headersObject({ 'x-vercel-forwarded-for': 'not-an-ip', 'x-forwarded-for': 'also-bad' });
  assert.deepEqual(getClientIdentity(garbage, { VERCEL: '1' }), {
    identifier: 'unknown',
    source: 'unknown',
  });
  const onlySpoofHeaders = headersObject({
    forwarded: 'for=5.6.7.8',
    'cf-connecting-ip': '1.1.1.1',
    'x-client-ip': '9.9.9.9',
  });
  assert.deepEqual(getClientIdentity(onlySpoofHeaders, { VERCEL: '1' }), {
    identifier: 'unknown',
    source: 'unknown',
  });
});

test('off Vercel, client headers are ignored unless trusted-proxy mode is explicitly enabled', () => {
  const spoofed = headersObject({
    'x-vercel-forwarded-for': '5.6.7.8',
    'x-forwarded-for': '1.2.3.4, 9.9.9.9',
    'x-real-ip': '8.8.8.8',
    forwarded: 'for=4.4.4.4',
    'cf-connecting-ip': '3.3.3.3',
  });
  assert.deepEqual(getClientIdentity(spoofed, {}), { identifier: 'local', source: 'local' });
  assert.deepEqual(getClientIdentity(spoofed, { NODE_ENV: 'production' }), {
    identifier: 'local',
    source: 'local',
  });
  assert.equal(clientKeyFromRequest(spoofed, {}), 'local');

  // Self-hosted deployments with a trusted proxy that overwrites X-Forwarded-For
  // can opt in; the right-most value is the proxy-observed client.
  assert.deepEqual(getClientIdentity(spoofed, { AI_TRUST_PROXY_HEADERS: '1' }), {
    identifier: '9.9.9.9',
    source: 'trusted-proxy',
  });
  const overwritten = headersObject({ 'x-forwarded-for': '203.0.113.20' });
  assert.deepEqual(getClientIdentity(overwritten, { AI_TRUST_PROXY_HEADERS: '1' }), {
    identifier: '203.0.113.20',
    source: 'trusted-proxy',
  });
  const invalidProxy = headersObject({ 'x-forwarded-for': 'not-an-ip' });
  assert.deepEqual(getClientIdentity(invalidProxy, { AI_TRUST_PROXY_HEADERS: '1' }), {
    identifier: 'unknown',
    source: 'unknown',
  });
});

test('visitor identifiers are hashed deterministically and raw IPs are never stored', () => {
  const a = hashClientIdentifier('203.0.113.7', { AI_QUOTA_HASH_SALT: 'salt-a' });
  const again = hashClientIdentifier('203.0.113.7', { AI_QUOTA_HASH_SALT: 'salt-a' });
  const otherSalt = hashClientIdentifier('203.0.113.7', { AI_QUOTA_HASH_SALT: 'salt-b' });
  const otherIp = hashClientIdentifier('203.0.113.8', { AI_QUOTA_HASH_SALT: 'salt-a' });
  assert.equal(a, again);
  assert.notEqual(a, otherSalt);
  assert.notEqual(a, otherIp);
  assert.ok(a.length >= 32);
  assert.ok(!a.includes('203.0.113.7'));
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  const fallback = hashClientIdentifier('203.0.113.7', {});
  assert.ok(fallback.length >= 32);
  assert.ok(!fallback.includes('203.0.113.7'));
});

/* ---------- Config, WAT day, quota consumption ---------- */

test('rate limit defaults are 3 per visitor per rolling hour and 30 global per WAT day', () => {
  assert.deepEqual(getRateLimitConfig({}), { maxRequests: 3, windowSeconds: 3600, dailyCap: 30 });
  assert.deepEqual(
    getRateLimitConfig({
      AI_RATE_LIMIT_MAX: '5',
      AI_RATE_LIMIT_WINDOW_SECONDS: '900',
      AI_DAILY_REQUEST_CAP: '40',
    }),
    { maxRequests: 5, windowSeconds: 900, dailyCap: 40 },
  );
  // WAT is UTC+1 all year: 22:59 UTC is 23:59 WAT; 23:00 UTC is 00:00 next day.
  const before = quotaDayBounds(Date.UTC(2026, 11, 18, 22, 59, 0));
  assert.equal(before.dayKey, '2026-12-18');
  assert.equal(before.dayEndMs, Date.UTC(2026, 11, 18, 23, 0, 0));
  const midnight = quotaDayBounds(Date.UTC(2026, 11, 18, 23, 0, 0));
  assert.equal(midnight.dayKey, '2026-12-19');
  assert.equal(midnight.dayStartMs, Date.UTC(2026, 11, 18, 23, 0, 0));
  assert.equal(midnight.dayEndMs, Date.UTC(2026, 11, 19, 23, 0, 0));
});

test('consumeAiQuota hashes the visitor, passes config/time to the store and generates unique request IDs', async () => {
  const seen: QuotaConsumeInput[] = [];
  const store: QuotaStore = {
    async consume(input) {
      seen.push(input);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
  const env = { AI_QUOTA_HASH_SALT: 'salt-test', AI_RATE_LIMIT_MAX: '3', AI_RATE_LIMIT_WINDOW_SECONDS: '3600', AI_DAILY_REQUEST_CAP: '30' };
  const now = Date.UTC(2026, 11, 18, 9, 0, 0);
  await consumeAiQuota({ visitorIdentifier: '203.0.113.7', nowMs: now, env, store });
  await consumeAiQuota({ visitorIdentifier: '203.0.113.7', nowMs: now + 1, env, store });
  assert.equal(seen.length, 2);
  assert.equal(seen[0].visitorHash, hashClientIdentifier('203.0.113.7', env));
  assert.ok(!JSON.stringify(seen[0]).includes('203.0.113.7'));
  assert.deepEqual(seen[0].config, { maxRequests: 3, windowSeconds: 3600, dailyCap: 30 });
  assert.equal(seen[0].nowMs, now);
  assert.equal(seen[1].nowMs, now + 1);
  assert.notEqual(seen[0].requestId, seen[1].requestId);
  assert.ok(seen[0].requestId.length >= 16);
  assert.equal('message' in (seen[0] as unknown as Record<string, unknown>), false);
});

test('production without a configured quota store fails closed; local non-production uses memory', async () => {
  await assert.rejects(
    () =>
      consumeAiQuota({
        visitorIdentifier: '203.0.113.7',
        nowMs: Date.UTC(2026, 11, 18, 9, 0, 0),
        env: { NODE_ENV: 'production', VERCEL: '1' },
      }),
    (error: unknown) => {
      assert.ok(error instanceof QuotaStoreError);
      assert.equal(error.code, 'not_configured');
      assert.ok(!error.message.includes('203.0.113.7'));
      return true;
    },
  );

  assert.equal(resolveUpstashConfig({ NODE_ENV: 'production' }), null);
  assert.deepEqual(
    resolveUpstashConfig({ KV_REST_API_URL: 'https://example.upstash.io/', KV_REST_API_TOKEN: ' token ' }),
    { url: 'https://example.upstash.io', token: 'token' },
  );
  assert.deepEqual(
    resolveUpstashConfig({
      KV_REST_API_URL: 'https://kv.example',
      KV_REST_API_TOKEN: 'kv-token',
      UPSTASH_REDIS_REST_URL: 'https://direct.example',
      UPSTASH_REDIS_REST_TOKEN: 'direct-token',
    }),
    { url: 'https://direct.example', token: 'direct-token' },
  );

  resetRateLimitsForTests();
  try {
    await withEnv(
      {
        NODE_ENV: 'test',
        VERCEL: undefined,
        UPSTASH_REDIS_REST_URL: undefined,
        UPSTASH_REDIS_REST_TOKEN: undefined,
        KV_REST_API_URL: undefined,
        KV_REST_API_TOKEN: undefined,
        AI_RATE_LIMIT_MAX: '3',
        AI_RATE_LIMIT_WINDOW_SECONDS: '3600',
        AI_DAILY_REQUEST_CAP: '30',
      },
      async () => {
        const now = Date.UTC(2026, 11, 18, 9, 0, 0);
        for (let i = 0; i < 3; i++) {
          const decision = await consumeAiQuota({ visitorIdentifier: 'local-visitor', nowMs: now + i });
          assert.equal(decision.allowed, true);
        }
        const blocked = await consumeAiQuota({ visitorIdentifier: 'local-visitor', nowMs: now + 10 });
        assert.equal(blocked.allowed, false);
        assert.equal(blocked.scope, 'visitor');
        // A different visitor still has an independent bucket locally.
        const other = await consumeAiQuota({ visitorIdentifier: 'another-local', nowMs: now + 11 });
        assert.equal(other.allowed, true);
      },
    );
  } finally {
    resetRateLimitsForTests();
  }
});

/* ---------- Handler integration: fail-closed, retry feedback, ordering ---------- */

test('handler returns helpful visitor and global quota feedback with Retry-After and no extraction', async () => {
  const now = Date.UTC(2026, 11, 18, 9, 0, 0); // 10:00 am WAT
  let extractCalls = 0;
  const visitorHandler = createExtractHandler({
    extract: async () => {
      extractCalls += 1;
      return { orders: [] };
    },
    now: () => now,
    checkLimit: async () => ({
      allowed: false,
      scope: 'visitor',
      retryAfterSeconds: 2700,
      retryAt: new Date(now + 2700_000).toISOString(),
    }),
  });
  const visitorResponse = await visitorHandler(jsonRequest(validBody()));
  assert.equal(visitorResponse.status, 429);
  assert.equal(visitorResponse.headers.get('retry-after'), '2700');
  assert.equal(visitorResponse.headers.get('cache-control'), 'no-store');
  const visitorBody = (await visitorResponse.json()) as ApiErrorBody;
  assert.equal(visitorBody.error, 'rate_limited');
  assert.equal(visitorBody.scope, 'visitor');
  assert.equal(visitorBody.retryAfterSeconds, 2700);
  assert.equal(visitorBody.retryAt, new Date(now + 2700_000).toISOString());
  assert.match(visitorBody.message, /3 AI extractions/i);
  assert.match(visitorBody.message, /10:45 am WAT/);
  assert.match(visitorBody.message, /45 minutes/i);
  assert.match(visitorBody.message, /manually/i);
  assert.match(visitorBody.message, /scheduling, negotiation and offline/i);
  assert.equal(extractCalls, 0);

  const globalHandler = createExtractHandler({
    extract: async () => {
      extractCalls += 1;
      return { orders: [] };
    },
    now: () => now,
    checkLimit: async () => ({
      allowed: false,
      scope: 'global',
      retryAfterSeconds: 39_600,
      retryAt: new Date(Date.UTC(2026, 11, 18, 23, 0, 0)).toISOString(),
    }),
  });
  const globalResponse = await globalHandler(jsonRequest(validBody()));
  assert.equal(globalResponse.status, 429);
  assert.equal(globalResponse.headers.get('retry-after'), '39600');
  const globalBody = (await globalResponse.json()) as ApiErrorBody;
  assert.equal(globalBody.error, 'rate_limited');
  assert.equal(globalBody.scope, 'global');
  assert.match(globalBody.message, /shared AI quota for today/i);
  assert.match(globalBody.message, /30 extractions/i);
  assert.match(globalBody.message, /12:00 am WAT/);
  assert.match(globalBody.message, /manually/i);
  assert.equal(extractCalls, 0);
});

test('handler fails closed with manual fallback when the quota store errors or throws', async () => {
  let extractCalls = 0;
  const secret = 'https://secret-upstash.example/token-123';
  const handler = createExtractHandler({
    extract: async () => {
      extractCalls += 1;
      return { orders: [] };
    },
    checkLimit: async () => {
      throw new QuotaStoreError('unavailable', `upstream ${secret}`);
    },
  });
  const response = await handler(jsonRequest(validBody()));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const text = await response.text();
  assert.ok(!text.includes(secret), 'store credentials/URLs must not leak');
  const body = JSON.parse(text) as ApiErrorBody;
  assert.equal(body.error, 'quota_unavailable');
  assert.match(body.message, /limits[^.]*checked|usage limit/i);
  assert.match(body.message, /manually/i);
  assert.match(body.message, /scheduling, negotiation and offline/i);
  assert.equal(extractCalls, 0);

  // Default production handler with no Redis configured also fails closed.
  await withEnv(
    {
      NODE_ENV: 'production',
      VERCEL: '1',
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
      KV_REST_API_URL: undefined,
      KV_REST_API_TOKEN: undefined,
      AI_DEMO_ACCESS_CODE: undefined,
    },
    async () => {
      const productionHandler = createExtractHandler({
        extract: async () => {
          extractCalls += 1;
          return { orders: [] };
        },
      });
      const productionResponse = await productionHandler(jsonRequest(validBody()));
      assert.equal(productionResponse.status, 503);
      const productionBody = (await productionResponse.json()) as ApiErrorBody;
      assert.equal(productionBody.error, 'quota_unavailable');
      assert.equal(extractCalls, 0);
    },
  );
});

test('invalid requests, missing API key and access-code failures do not consume AI quota', async () => {
  let limitCalls = 0;
  const countingLimit = async () => {
    limitCalls += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  };

  const validationHandler = createExtractHandler({
    extract: async () => ({ orders: [] }),
    checkLimit: countingLimit,
  });
  assert.equal((await validationHandler(jsonRequest({ message: '', context: CONTEXT }))).status, 400);
  assert.equal(limitCalls, 0);

  const noKeyHandler = createExtractHandler({
    hasApiKey: () => false,
    checkLimit: countingLimit,
  });
  assert.equal((await noKeyHandler(jsonRequest(validBody()))).status, 503);
  assert.equal(limitCalls, 0);

  const gatedExtract = async () => ({ orders: [] });
  const gatedHandler = createExtractHandler({
    env: { OPENAI_API_KEY: 'sk-test-key', AI_DEMO_ACCESS_CODE: 'emergency-code' },
    extract: gatedExtract,
    checkLimit: countingLimit,
  });
  assert.equal((await gatedHandler(jsonRequest(validBody()))).status, 401);
  assert.equal(
    (await gatedHandler(jsonRequest(validBody(), { 'x-demo-access-code': 'wrong' }))).status,
    401,
  );
  assert.equal(limitCalls, 0);
  const allowed = await gatedHandler(
    jsonRequest(validBody(), { 'x-demo-access-code': 'emergency-code' }),
  );
  assert.equal(allowed.status, 200);
  assert.equal(limitCalls, 1);
});

test('handler end-to-end enforces 3 per visitor per hour and the shared 30/day cap through the real store contract', async () => {
  const store = createMemoryQuotaStore();
  const now = Date.UTC(2026, 11, 18, 9, 0, 0);
  let requestCounter = 0;
  const handler = createExtractHandler({
    env: { AI_DAILY_REQUEST_CAP: '4' },
    extract: async () => ({ orders: [] }),
    now: () => now,
    clientKey: (request) => request.headers.get('x-test-visitor') ?? 'unknown',
    checkLimit: (clientKey) =>
      consumeAiQuota({
        visitorIdentifier: clientKey,
        nowMs: now,
        requestId: `req-${++requestCounter}`,
        config: { maxRequests: 3, windowSeconds: 3600, dailyCap: 4 },
        env: { AI_QUOTA_HASH_SALT: 'test-salt' },
        store,
      }),
  });

  for (let i = 0; i < 3; i++) {
    const response = await handler(jsonRequest(validBody(), { 'x-test-visitor': 'visitor-a' }));
    assert.equal(response.status, 200, `visitor-a request ${i + 1}`);
  }
  const blockedVisitor = await handler(jsonRequest(validBody(), { 'x-test-visitor': 'visitor-a' }));
  assert.equal(blockedVisitor.status, 429);
  const blockedVisitorBody = (await blockedVisitor.json()) as ApiErrorBody;
  assert.equal(blockedVisitorBody.scope, 'visitor');

  // A different visitor gets the one remaining global slot; the next is globally blocked.
  const visitorB = await handler(jsonRequest(validBody(), { 'x-test-visitor': 'visitor-b' }));
  assert.equal(visitorB.status, 200);
  const globallyBlocked = await handler(jsonRequest(validBody(), { 'x-test-visitor': 'visitor-c' }));
  assert.equal(globallyBlocked.status, 429);
  const globalBody = (await globallyBlocked.json()) as ApiErrorBody;
  assert.equal(globalBody.scope, 'global');
  assert.match(globalBody.message, /shared AI quota for today \(4 extractions\)/i);
});
