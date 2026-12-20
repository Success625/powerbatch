import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_QUOTA_KEY_PREFIX,
  UPSTASH_QUOTA_SCRIPT,
  createMemoryQuotaStore,
  createUpstashQuotaStore,
  resolveUpstashConfig,
} from '../lib/ai/quota-store';
import {
  QuotaStoreError,
  quotaDayBounds,
  quotaDayKey,
  type QuotaStoreConfig,
} from '../lib/ai/quota-types';

const BASE_NOW = Date.UTC(2026, 11, 20, 10, 0, 0);
const DEFAULT_STYLE_CONFIG: QuotaStoreConfig = {
  maxRequests: 3,
  windowSeconds: 600,
  dailyCap: 120,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createFetchSpy(
  responder: (command: unknown[], init?: RequestInit) => Response | Promise<Response>,
): {
  requests: Array<{ url: string; init: RequestInit | undefined }>;
  fetchImpl: typeof fetch;
} {
  const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    requests.push({ url, init });
    const command = JSON.parse(String(init?.body ?? '[]')) as unknown[];
    return responder(command, init);
  };
  return { requests, fetchImpl };
}

test('memory store allows maxRequests per visitor then blocks without consuming global quota', async () => {
  const store = createMemoryQuotaStore();
  const config = DEFAULT_STYLE_CONFIG;
  const now = BASE_NOW;

  for (let i = 0; i < 3; i += 1) {
    const decision = await store.consume({
      visitorHash: 'visitor-a',
      nowMs: now,
      requestId: `same-ms-request-${i}`,
      config,
    });
    assert.deepEqual(decision, { allowed: true, retryAfterSeconds: 0 });
  }

  const blocked = await store.consume({
    visitorHash: 'visitor-a',
    nowMs: now + 1500,
    requestId: 'visitor-a-blocked',
    config,
  });
  assert.deepEqual(blocked, {
    allowed: false,
    scope: 'visitor',
    retryAfterSeconds: 599,
    retryAt: new Date(now + 600_000).toISOString(),
  });
  assert.equal(JSON.stringify(blocked).includes('visitor-a'), false);
  assert.equal(JSON.stringify(blocked).includes('visitor-a-blocked'), false);

  // Three global slots were consumed by visitor-a; a blocked attempt must not consume another.
  for (let i = 0; i < 117; i += 1) {
    const decision = await store.consume({
      visitorHash: `fresh-visitor-${i}`,
      nowMs: now + 1500,
      requestId: `fresh-request-${i}`,
      config,
    });
    assert.equal(decision.allowed, true, `fresh visitor ${i} should be allowed`);
  }

  const globalBlocked = await store.consume({
    visitorHash: 'fresh-visitor-over-cap',
    nowMs: now + 1500,
    requestId: 'fresh-request-over-cap',
    config,
  });
  const bounds = quotaDayBounds(now + 1500);
  const retryMs = bounds.dayEndMs - (now + 1500);
  assert.deepEqual(globalBlocked, {
    allowed: false,
    scope: 'global',
    retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
    retryAt: new Date(bounds.dayEndMs).toISOString(),
  });
});

test('memory store rolls visitor window from oldest hit and allows at exact expiry', async () => {
  const store = createMemoryQuotaStore();
  const config = DEFAULT_STYLE_CONFIG;
  const t0 = BASE_NOW;

  assert.equal(
    (await store.consume({ visitorHash: 'visitor-roll', nowMs: t0, requestId: 'roll-1', config })).allowed,
    true,
  );
  assert.equal(
    (await store.consume({ visitorHash: 'visitor-roll', nowMs: t0 + 100_000, requestId: 'roll-2', config }))
      .allowed,
    true,
  );
  assert.equal(
    (await store.consume({ visitorHash: 'visitor-roll', nowMs: t0 + 200_000, requestId: 'roll-3', config }))
      .allowed,
    true,
  );

  const blocked = await store.consume({
    visitorHash: 'visitor-roll',
    nowMs: t0 + 200_001,
    requestId: 'roll-4',
    config,
  });
  assert.deepEqual(blocked, {
    allowed: false,
    scope: 'visitor',
    retryAfterSeconds: 400,
    retryAt: new Date(t0 + 600_000).toISOString(),
  });

  const atExpiry = await store.consume({
    visitorHash: 'visitor-roll',
    nowMs: t0 + 600_000,
    requestId: 'roll-5',
    config,
  });
  assert.equal(atExpiry.allowed, true);

  const blockedAgain = await store.consume({
    visitorHash: 'visitor-roll',
    nowMs: t0 + 600_000,
    requestId: 'roll-6',
    config,
  });
  assert.deepEqual(blockedAgain, {
    allowed: false,
    scope: 'visitor',
    retryAfterSeconds: 100,
    retryAt: new Date(t0 + 700_000).toISOString(),
  });
});

test('memory store global block does not consume a visitor hit', async () => {
  const store = createMemoryQuotaStore();
  // Window is longer than a day so any accidental hit would still be present after WAT midnight.
  const config: QuotaStoreConfig = { maxRequests: 2, windowSeconds: 100_000, dailyCap: 2 };
  const t0 = BASE_NOW;

  for (const [index, visitorHash] of ['a', 'b'].entries()) {
    const decision = await store.consume({
      visitorHash,
      nowMs: t0,
      requestId: `day1-${index}`,
      config,
    });
    assert.equal(decision.allowed, true);
  }

  const bounds = quotaDayBounds(t0);
  for (let i = 0; i < 2; i += 1) {
    const blocked = await store.consume({
      visitorHash: 'c',
      nowMs: t0,
      requestId: `c-blocked-${i}`,
      config,
    });
    assert.deepEqual(blocked, {
      allowed: false,
      scope: 'global',
      retryAfterSeconds: Math.max(1, Math.ceil((bounds.dayEndMs - t0) / 1000)),
      retryAt: new Date(bounds.dayEndMs).toISOString(),
    });
  }

  const nextDay = bounds.dayEndMs;
  assert.equal(
    (await store.consume({ visitorHash: 'c', nowMs: nextDay, requestId: 'c-day2-1', config })).allowed,
    true,
  );
  assert.equal(
    (await store.consume({ visitorHash: 'c', nowMs: nextDay, requestId: 'c-day2-2', config })).allowed,
    true,
  );
  const visitorBlocked = await store.consume({
    visitorHash: 'c',
    nowMs: nextDay,
    requestId: 'c-day2-3',
    config,
  });
  assert.deepEqual(visitorBlocked, {
    allowed: false,
    scope: 'visitor',
    retryAfterSeconds: 100_000,
    retryAt: new Date(nextDay + 100_000_000).toISOString(),
  });
});

test('memory store keeps visitor buckets independent and counts distinct same-millisecond request ids', async () => {
  const store = createMemoryQuotaStore();
  const config: QuotaStoreConfig = { maxRequests: 2, windowSeconds: 600, dailyCap: 120 };
  const t0 = BASE_NOW;

  assert.equal(
    (await store.consume({ visitorHash: 'v1', nowMs: t0, requestId: 'same-ms-1', config })).allowed,
    true,
  );
  assert.equal(
    (await store.consume({ visitorHash: 'v1', nowMs: t0, requestId: 'same-ms-2', config })).allowed,
    true,
  );
  const v1Blocked = await store.consume({
    visitorHash: 'v1',
    nowMs: t0,
    requestId: 'same-ms-3',
    config,
  });
  assert.equal(v1Blocked.allowed, false);
  assert.equal(v1Blocked.scope, 'visitor');

  assert.equal(
    (await store.consume({ visitorHash: 'v2', nowMs: t0, requestId: 'v2-1', config })).allowed,
    true,
  );
  assert.equal(
    (await store.consume({ visitorHash: 'v2', nowMs: t0, requestId: 'v2-2', config })).allowed,
    true,
  );
  const v2Blocked = await store.consume({
    visitorHash: 'v2',
    nowMs: t0,
    requestId: 'v2-3',
    config,
  });
  assert.equal(v2Blocked.allowed, false);
  assert.equal(v2Blocked.scope, 'visitor');
  assert.equal(v2Blocked.retryAfterSeconds, 600);
});

test('memory store enforces global daily cap across visitors and resets at WAT midnight', async () => {
  const store = createMemoryQuotaStore();
  const config: QuotaStoreConfig = { maxRequests: 10, windowSeconds: 600, dailyCap: 2 };
  const dayOne = Date.UTC(2026, 11, 20, 22, 30, 0); // 23:30 WAT on 20 Dec
  assert.equal(quotaDayKey(dayOne), '2026-12-20');

  for (const [index, visitorHash] of ['one', 'two'].entries()) {
    const decision = await store.consume({
      visitorHash,
      nowMs: dayOne,
      requestId: `day1-${index}`,
      config,
    });
    assert.equal(decision.allowed, true);
  }

  const blockedDayOne = await store.consume({
    visitorHash: 'three',
    nowMs: dayOne,
    requestId: 'day1-blocked',
    config,
  });
  assert.deepEqual(blockedDayOne, {
    allowed: false,
    scope: 'global',
    retryAfterSeconds: 1800,
    retryAt: '2026-12-20T23:00:00.000Z',
  });

  // 23:30 UTC is 00:30 WAT on 21 Dec, before UTC midnight has passed.
  const dayTwo = Date.UTC(2026, 11, 20, 23, 30, 0);
  assert.equal(quotaDayKey(dayTwo), '2026-12-21');
  for (const [index, visitorHash] of ['four', 'five'].entries()) {
    const decision = await store.consume({
      visitorHash,
      nowMs: dayTwo,
      requestId: `day2-${index}`,
      config,
    });
    assert.equal(decision.allowed, true);
  }

  const blockedDayTwo = await store.consume({
    visitorHash: 'six',
    nowMs: dayTwo,
    requestId: 'day2-blocked',
    config,
  });
  assert.deepEqual(blockedDayTwo, {
    allowed: false,
    scope: 'global',
    retryAfterSeconds: 84600,
    retryAt: '2026-12-21T23:00:00.000Z',
  });
});

test('memory store honors configurable daily cap', async () => {
  for (const dailyCap of [1, 3]) {
    const store = createMemoryQuotaStore();
    const config: QuotaStoreConfig = { maxRequests: 10, windowSeconds: 600, dailyCap };
    const t0 = BASE_NOW;

    for (let i = 0; i < dailyCap; i += 1) {
      const decision = await store.consume({
        visitorHash: `cap-${dailyCap}-visitor-${i}`,
        nowMs: t0,
        requestId: `cap-${dailyCap}-request-${i}`,
        config,
      });
      assert.equal(decision.allowed, true);
    }

    const blocked = await store.consume({
      visitorHash: `cap-${dailyCap}-visitor-over`,
      nowMs: t0,
      requestId: `cap-${dailyCap}-request-over`,
      config,
    });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.scope, 'global');
    assert.equal(blocked.retryAt, new Date(quotaDayBounds(t0).dayEndMs).toISOString());
  }
});

test('memory store instances keep independent state', async () => {
  const storeA = createMemoryQuotaStore();
  const storeB = createMemoryQuotaStore();
  const config: QuotaStoreConfig = { maxRequests: 1, windowSeconds: 600, dailyCap: 2 };
  const t0 = BASE_NOW;

  assert.equal(
    (await storeA.consume({ visitorHash: 'v1', nowMs: t0, requestId: 'a-v1', config })).allowed,
    true,
  );
  const aV1Again = await storeA.consume({
    visitorHash: 'v1',
    nowMs: t0,
    requestId: 'a-v1-again',
    config,
  });
  assert.equal(aV1Again.allowed, false);
  assert.equal(aV1Again.scope, 'visitor');
  assert.equal(
    (await storeA.consume({ visitorHash: 'v2', nowMs: t0, requestId: 'a-v2', config })).allowed,
    true,
  );

  // Store B has not seen A's visitor hits or global count.
  assert.equal(
    (await storeB.consume({ visitorHash: 'v1', nowMs: t0, requestId: 'b-v1', config })).allowed,
    true,
  );
  assert.equal(
    (await storeB.consume({ visitorHash: 'v2', nowMs: t0, requestId: 'b-v2', config })).allowed,
    true,
  );
  const aGlobal = await storeA.consume({
    visitorHash: 'v3',
    nowMs: t0,
    requestId: 'a-v3',
    config,
  });
  const bGlobal = await storeB.consume({
    visitorHash: 'v3',
    nowMs: t0,
    requestId: 'b-v3',
    config,
  });
  assert.equal(aGlobal.allowed, false);
  assert.equal(aGlobal.scope, 'global');
  assert.equal(bGlobal.allowed, false);
  assert.equal(bGlobal.scope, 'global');
});

test('memory store consumes contract-only opaque identifiers without raw IP or message fields', async () => {
  const store = createMemoryQuotaStore();
  const t0 = BASE_NOW;
  const config: QuotaStoreConfig = { maxRequests: 1, windowSeconds: 60, dailyCap: 10 };
  const input = {
    visitorHash: 'sha256:opaque-visitor',
    nowMs: t0,
    requestId: 'opaque-request-id',
    config,
    rawIp: '203.0.113.9',
    message: 'Private customer message',
  };

  const decision = await store.consume(input);
  assert.deepEqual(decision, { allowed: true, retryAfterSeconds: 0 });
  assert.deepEqual(Object.keys(decision).sort(), ['allowed', 'retryAfterSeconds']);
  assert.equal(JSON.stringify(decision).includes('opaque'), false);
  assert.equal(JSON.stringify(decision).includes('203.0.113.9'), false);
  assert.equal(JSON.stringify(decision).includes('Private customer message'), false);

  const blocked = await store.consume({
    visitorHash: input.visitorHash,
    nowMs: t0 + 10,
    requestId: 'opaque-request-id-2',
    config,
  });
  assert.deepEqual(Object.keys(blocked).sort(), [
    'allowed',
    'retryAfterSeconds',
    'retryAt',
    'scope',
  ]);
  assert.equal(JSON.stringify(blocked).includes('opaque'), false);
  assert.equal(JSON.stringify(blocked).includes('Private customer message'), false);
});

test('memory store validates identifiers and positive integer config', async () => {
  const store = createMemoryQuotaStore();
  const now = BASE_NOW;
  const validConfig: QuotaStoreConfig = { maxRequests: 1, windowSeconds: 60, dailyCap: 10 };

  const invalidInputs = [
    { visitorHash: '', nowMs: now, requestId: 'req', config: validConfig },
    { visitorHash: 'visitor-secret', nowMs: now, requestId: '', config: validConfig },
    { visitorHash: 'visitor-secret', nowMs: Number.NaN, requestId: 'req', config: validConfig },
    {
      visitorHash: 'visitor-secret',
      nowMs: now,
      requestId: 'req',
      config: { ...validConfig, maxRequests: 0 },
    },
    {
      visitorHash: 'visitor-secret',
      nowMs: now,
      requestId: 'req',
      config: { ...validConfig, windowSeconds: 1.5 },
    },
    {
      visitorHash: 'visitor-secret',
      nowMs: now,
      requestId: 'req',
      config: { ...validConfig, dailyCap: -2 },
    },
    {
      visitorHash: 'visitor-secret',
      nowMs: now,
      requestId: 'req',
      config: { ...validConfig, windowSeconds: Number.POSITIVE_INFINITY },
    },
  ];

  for (const input of invalidInputs) {
    await assert.rejects(
      store.consume(input),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.message.includes('visitor-secret'), false);
        assert.equal(error.message.includes('Private customer message'), false);
        return true;
      },
    );
  }
});

test('Upstash driver sends one atomic EVAL request with auth and expected keys and arguments', async () => {
  const token = 'upstash_token_secret';
  const nowMs = BASE_NOW;
  const config: QuotaStoreConfig = { maxRequests: 3, windowSeconds: 600, dailyCap: 120 };
  const bounds = quotaDayBounds(nowMs);
  const { requests, fetchImpl } = createFetchSpy(() => jsonResponse({ result: [1, 'ok', 0, 1] }));
  const store = createUpstashQuotaStore({
    url: 'https://quota.example.test/',
    token,
    fetchImpl,
  });

  const decision = await store.consume({
    visitorHash: 'visitor-hash-1',
    nowMs,
    requestId: 'request-id-1',
    config,
  });
  assert.deepEqual(decision, { allowed: true, retryAfterSeconds: 0 });
  assert.equal(requests.length, 1);

  const request = requests[0];
  assert.equal(request.url, 'https://quota.example.test');
  assert.equal(request.init?.method, 'POST');
  assert.equal(request.init?.cache, 'no-store');
  const headers = request.init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Bearer ${token}`);
  assert.equal(headers['Content-Type'], 'application/json');
  assert.ok(request.init?.signal instanceof AbortSignal);
  assert.equal(request.init?.signal?.aborted, false);

  const command = JSON.parse(String(request.init?.body)) as string[];
  assert.deepEqual(command, [
    'EVAL',
    UPSTASH_QUOTA_SCRIPT,
    '2',
    `${DEFAULT_QUOTA_KEY_PREFIX}visitor:visitor-hash-1`,
    `${DEFAULT_QUOTA_KEY_PREFIX}global:${bounds.dayKey}`,
    String(nowMs),
    String(config.windowSeconds * 1000),
    String(config.maxRequests),
    String(config.dailyCap),
    String(bounds.dayEndMs),
    'request-id-1',
  ]);
});

test('Upstash driver normalizes default and custom key prefixes', async () => {
  const nowMs = BASE_NOW;
  const config: QuotaStoreConfig = { maxRequests: 1, windowSeconds: 60, dailyCap: 5 };
  const cases: Array<[string | undefined, string]> = [
    [undefined, DEFAULT_QUOTA_KEY_PREFIX],
    ['verify', 'verify:'],
    ['verify:', 'verify:'],
  ];

  for (const [keyPrefix, expectedPrefix] of cases) {
    const { requests, fetchImpl } = createFetchSpy(() => jsonResponse({ result: [1, 'ok', 0, 1] }));
    const store = createUpstashQuotaStore({
      url: 'https://quota.example.test',
      token: 'token',
      keyPrefix,
      fetchImpl,
    });
    await store.consume({ visitorHash: 'opaque', nowMs, requestId: 'request-1', config });
    const command = JSON.parse(String(requests[0].init?.body)) as string[];
    assert.equal(command[3], `${expectedPrefix}visitor:opaque`);
    assert.equal(command[4], `${expectedPrefix}global:${quotaDayKey(nowMs)}`);
  }
});

test('Upstash driver parses allowed, visitor-blocked, and global-blocked results including string numbers', async () => {
  const nowMs = BASE_NOW + 12_345;
  const config: QuotaStoreConfig = { maxRequests: 3, windowSeconds: 600, dailyCap: 20 };

  async function consumeWithResult(result: unknown[]) {
    const { fetchImpl } = createFetchSpy(() => jsonResponse({ result }));
    const store = createUpstashQuotaStore({
      url: 'https://quota.example.test',
      token: 'token',
      fetchImpl,
    });
    return store.consume({
      visitorHash: 'visitor-parse',
      nowMs,
      requestId: 'request-parse',
      config,
    });
  }

  assert.deepEqual(await consumeWithResult(['1', 'ok', '0', '7']), {
    allowed: true,
    retryAfterSeconds: 0,
  });

  assert.deepEqual(await consumeWithResult(['0', 'visitor', '2500', '3']), {
    allowed: false,
    scope: 'visitor',
    retryAfterSeconds: 3,
    retryAt: new Date(nowMs + 2500).toISOString(),
  });

  assert.deepEqual(await consumeWithResult([0, 'global', 45_000, 12]), {
    allowed: false,
    scope: 'global',
    retryAfterSeconds: 45,
    retryAt: new Date(nowMs + 45_000).toISOString(),
  });

  assert.deepEqual(await consumeWithResult([0, 'visitor', 0.5, 1]), {
    allowed: false,
    scope: 'visitor',
    retryAfterSeconds: 1,
    retryAt: new Date(nowMs + 1).toISOString(),
  });
});

test('Upstash driver maps failures to safe QuotaStoreError without leaking secrets', async () => {
  const token = 'super_secret_token';
  const url = 'https://hidden-upstash.example.test/';
  const visitorHash = 'visitor_hash_secret';
  const requestId = 'request_id_secret';
  const secretText = 'Private customer order message';
  const nowMs = BASE_NOW;
  const config: QuotaStoreConfig = { maxRequests: 3, windowSeconds: 600, dailyCap: 20 };

  async function expectStoreError(
    expectedCode: 'timeout' | 'unavailable' | 'invalid_response',
    fetchImpl: typeof fetch,
    timeoutMs?: number,
  ) {
    const store = createUpstashQuotaStore({ url, token, fetchImpl, timeoutMs });
    let caught: unknown;
    try {
      await store.consume({ visitorHash, nowMs, requestId, config });
    } catch (error) {
      caught = error;
    }
    if (!(caught instanceof QuotaStoreError)) {
      assert.fail(`expected QuotaStoreError, got ${String(caught)}`);
    }
    assert.equal(caught.code, expectedCode);
    assert.ok(caught.message.length > 0);
    for (const secret of [token, url, 'hidden-upstash', visitorHash, requestId, secretText, 'WRONGPASS']) {
      assert.equal(caught.message.includes(secret), false, `error message leaked ${secret}`);
    }
  }

  const networkFailure: typeof fetch = async () => {
    throw new Error(`network down ${token} ${url} ${visitorHash} ${secretText}`);
  };
  await expectStoreError('unavailable', networkFailure);

  let abortedSignal: AbortSignal | undefined;
  const hangingFetch: typeof fetch = (_input, init) => {
    abortedSignal = init?.signal ?? undefined;
    return new Promise<Response>(() => {});
  };
  await expectStoreError('timeout', hangingFetch, 25);
  assert.equal(abortedSignal?.aborted, true);

  await expectStoreError(
    'unavailable',
    async () =>
      new Response(
        JSON.stringify({ error: `WRONGPASS ${token} ${url} ${visitorHash} ${secretText}` }),
        { status: 500 },
      ),
  );

  await expectStoreError('unavailable', async () =>
    jsonResponse({ error: `ERR ${token} ${url} ${visitorHash} ${secretText}` }),
  );

  await expectStoreError(
    'invalid_response',
    async () =>
      new Response(`not json ${token} ${url} ${visitorHash} ${secretText}`, { status: 200 }),
  );

  const malformedBodies: unknown[] = [
    [],
    { result: null },
    { result: ['2', 'ok', '0', '1'] },
    { result: [1, 'ok', 0] },
    { result: [0, 'ok', 1000, 1] },
    { result: [0, 'visitor', '0', 1] },
    { result: [0, 'visitor', -5, 1] },
    { result: [0, 'global', 'abc', 1] },
    { result: [1, 'ok', 10, 1] },
    { result: [1, 'ok', 0, 'not-a-number'] },
    { result: [0, 'visitor', 1000, -1] },
  ];
  for (const body of malformedBodies) {
    await expectStoreError('invalid_response', async () => jsonResponse(body));
  }
});

test('Upstash driver validates inputs before calling fetch', async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls += 1;
    return jsonResponse({ result: [1, 'ok', 0, 1] });
  };
  const store = createUpstashQuotaStore({
    url: 'https://quota.example.test',
    token: 'token',
    fetchImpl,
  });

  await assert.rejects(
    store.consume({
      visitorHash: '',
      nowMs: BASE_NOW,
      requestId: 'request-1',
      config: { maxRequests: 3, windowSeconds: 600, dailyCap: 20 },
    }),
    TypeError,
  );
  await assert.rejects(
    store.consume({
      visitorHash: 'opaque',
      nowMs: BASE_NOW,
      requestId: 'request-1',
      config: { maxRequests: 0, windowSeconds: 600, dailyCap: 20 },
    }),
    RangeError,
  );
  assert.equal(calls, 0);
});

test('Upstash driver rejects missing credentials without leaking them', () => {
  assert.throws(
    () => createUpstashQuotaStore({ url: 'not-a-url-secret', token: 'token-secret' }),
    (error: unknown) => {
      if (!(error instanceof QuotaStoreError)) return false;
      assert.equal(error.code, 'not_configured');
      assert.equal(error.message.includes('not-a-url-secret'), false);
      assert.equal(error.message.includes('token-secret'), false);
      return true;
    },
  );
});

test('resolveUpstashConfig prefers Upstash env and falls back to Vercel KV names', () => {
  assert.deepEqual(
    resolveUpstashConfig({
      UPSTASH_REDIS_REST_URL: '  https://upstash.example.test  ',
      UPSTASH_REDIS_REST_TOKEN: '  upstash-token  ',
      KV_REST_API_URL: 'https://kv.example.test',
      KV_REST_API_TOKEN: 'kv-token',
    }),
    { url: 'https://upstash.example.test', token: 'upstash-token' },
  );

  assert.deepEqual(
    resolveUpstashConfig({
      KV_REST_API_URL: ' http://kv.example.test:8080 ',
      KV_REST_API_TOKEN: ' kv-token ',
    }),
    { url: 'http://kv.example.test:8080', token: 'kv-token' },
  );

  assert.deepEqual(
    resolveUpstashConfig({
      UPSTASH_REDIS_REST_URL: 'https://upstash.example.test',
      UPSTASH_REDIS_REST_TOKEN: '   ',
      KV_REST_API_URL: 'https://kv.example.test',
      KV_REST_API_TOKEN: 'kv-token',
    }),
    { url: 'https://kv.example.test', token: 'kv-token' },
  );

  assert.deepEqual(
    resolveUpstashConfig({
      UPSTASH_REDIS_REST_URL: 'redis://upstash.example.test',
      UPSTASH_REDIS_REST_TOKEN: 'upstash-token',
      KV_REST_API_URL: 'https://kv.example.test',
      KV_REST_API_TOKEN: 'kv-token',
    }),
    { url: 'https://kv.example.test', token: 'kv-token' },
  );

  assert.equal(resolveUpstashConfig({}), null);
  assert.equal(
    resolveUpstashConfig({ UPSTASH_REDIS_REST_URL: 'https://upstash.example.test' }),
    null,
  );
  assert.equal(resolveUpstashConfig({ UPSTASH_REDIS_REST_TOKEN: 'upstash-token' }), null);
  assert.equal(resolveUpstashConfig({ KV_REST_API_URL: 'https://kv.example.test' }), null);
  assert.equal(resolveUpstashConfig({ KV_REST_API_TOKEN: 'kv-token' }), null);
  assert.equal(
    resolveUpstashConfig({
      UPSTASH_REDIS_REST_URL: 'ftp://upstash.example.test',
      UPSTASH_REDIS_REST_TOKEN: 'token',
    }),
    null,
  );
  assert.equal(
    resolveUpstashConfig({
      UPSTASH_REDIS_REST_URL: 'not a url',
      UPSTASH_REDIS_REST_TOKEN: 'token',
    }),
    null,
  );
  assert.equal(
    resolveUpstashConfig({
      UPSTASH_REDIS_REST_URL: 'https://',
      UPSTASH_REDIS_REST_TOKEN: 'token',
    }),
    null,
  );
});

test('Upstash Lua script contains required atomic Redis commands and both block scopes', () => {
  for (const command of [
    'ZREMRANGEBYSCORE',
    'ZCARD',
    'ZRANGE',
    'ZADD',
    'PEXPIRE',
    'INCR',
    'PEXPIREAT',
  ]) {
    assert.match(UPSTASH_QUOTA_SCRIPT, new RegExp(`\\b${command}\\b`), `missing ${command}`);
  }
  assert.match(UPSTASH_QUOTA_SCRIPT, /return\s*\{\s*0\s*,\s*['"]visitor['"]/);
  assert.match(UPSTASH_QUOTA_SCRIPT, /return\s*\{\s*0\s*,\s*['"]global['"]/);
  assert.match(UPSTASH_QUOTA_SCRIPT, /return\s*\{\s*1\s*,\s*['"]ok['"]/);
});
