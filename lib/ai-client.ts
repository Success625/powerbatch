import type {
  ApiErrorBody,
  ExtractionResponse,
  OrderDraft,
  RateLimitScope,
  WorkspaceState,
} from './types';

export type ExtractionClientResult =
  | { ok: true; orders: OrderDraft[] }
  | {
      ok: false;
      message: string;
      code?: string;
      scope?: RateLimitScope;
      retryAfterSeconds?: number;
      retryAt?: string;
    };

export const OFFLINE_EXTRACTION_MESSAGE =
  'AI extraction needs an internet connection. Enter the order manually — saved work and planning still work offline.';

function isOrderDraftArray(value: unknown): value is OrderDraft[] {
  return Array.isArray(value) && value.every((item) => item && typeof item === 'object');
}

/**
 * Check whether the network is reachable. When the service worker controls the
 * page it answers `/__connectivity` after a small network probe, because
 * `navigator.onLine` can be unreliable (for example after a cached offline reload).
 */
export async function checkOnline(): Promise<boolean> {
  if (typeof navigator === 'undefined') return true;
  if (navigator.onLine === false) return false;
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return true;

  try {
    const response = await fetch('/__connectivity', { cache: 'no-store' });
    // A non-OK response still means the network/server answered (e.g. an older worker).
    if (!response.ok) return true;
    const body = (await response.json()) as { online?: unknown } | null;
    return body?.online !== false;
  } catch {
    return false;
  }
}

/** Call the server-side extraction route. Never handles API keys in the browser. */
export async function requestOrderExtraction(
  message: string,
  state: WorkspaceState,
  accessCode?: string,
): Promise<ExtractionClientResult> {
  // Do not call, queue or replay AI requests while the browser is offline.
  if (navigator.onLine === false || !(await checkOnline())) {
    return { ok: false, code: 'offline', message: OFFLINE_EXTRACTION_MESSAGE };
  }

  let response: Response;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (accessCode?.trim()) headers['x-demo-access-code'] = accessCode.trim();
    response = await fetch('/api/extract-orders', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message,
        context: {
          businessName: state.businessName,
          date: state.operationalDate,
          now: state.energy.now,
          workStart: state.energy.workStart,
          workEnd: state.energy.workEnd,
          timezone: state.timezone,
        },
      }),
    });
  } catch {
    return {
      ok: false,
      message: 'The order assistant can’t be reached right now. Check your connection or enter the order manually.',
    };
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const errorBody = body as Partial<ApiErrorBody> | null;
    const scope =
      errorBody?.scope === 'visitor' || errorBody?.scope === 'global' ? errorBody.scope : undefined;
    const retryAfterSeconds =
      typeof errorBody?.retryAfterSeconds === 'number' && Number.isFinite(errorBody.retryAfterSeconds)
        ? errorBody.retryAfterSeconds
        : undefined;
    const retryAt = typeof errorBody?.retryAt === 'string' ? errorBody.retryAt : undefined;
    return {
      ok: false,
      code: errorBody?.error,
      scope,
      retryAfterSeconds,
      retryAt,
      message:
        errorBody?.message ??
        'The order assistant couldn’t read that message. Enter the order manually instead.',
    };
  }

  const parsed = body as Partial<ExtractionResponse> | null;
  if (!parsed || !isOrderDraftArray(parsed.orders)) {
    return {
      ok: false,
      message: 'The order assistant returned an unexpected response. Enter the order manually instead.',
    };
  }
  return { ok: true, orders: parsed.orders };
}
