import test from 'node:test';
import assert from 'node:assert/strict';
import { OFFLINE_EXTRACTION_MESSAGE, requestOrderExtraction } from '../lib/ai-client';
import { createSeed } from '../lib/workspace';

const state = createSeed('2026-12-18');
const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function setNavigatorOnline(online: boolean) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: online },
    configurable: true,
  });
}

function restoreGlobals(originalFetch: typeof fetch) {
  globalThis.fetch = originalFetch;
  if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
  else delete (globalThis as { navigator?: unknown }).navigator;
}

test('offline AI extraction explains the limitation and never calls fetch', async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    throw new Error('fetch must not be called while offline');
  }) as typeof fetch;
  setNavigatorOnline(false);

  try {
    const result = await requestOrderExtraction('Print 20 copies by noon', state);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, 'offline');
      assert.equal(result.message, OFFLINE_EXTRACTION_MESSAGE);
    }
    assert.equal(called, false);
  } finally {
    restoreGlobals(originalFetch);
  }
});

test('online AI extraction still posts once to the extraction route', async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(input), init });
    return new Response(JSON.stringify({ orders: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  setNavigatorOnline(true);

  try {
    const result = await requestOrderExtraction('Print 20 copies by noon', state);
    assert.deepEqual(result, { ok: true, orders: [] });
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, '/api/extract-orders');
    assert.equal(requests[0].init?.method, 'POST');
  } finally {
    restoreGlobals(originalFetch);
  }
});
