import type { ApiErrorBody, ExtractionResponse, OrderDraft, WorkspaceState } from './types';

export type ExtractionClientResult =
  | { ok: true; orders: OrderDraft[] }
  | { ok: false; message: string; code?: string };

function isOrderDraftArray(value: unknown): value is OrderDraft[] {
  return Array.isArray(value) && value.every((item) => item && typeof item === 'object');
}

/** Call the server-side extraction route. Never handles API keys in the browser. */
export async function requestOrderExtraction(
  message: string,
  state: WorkspaceState,
  accessCode?: string,
): Promise<ExtractionClientResult> {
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
    return {
      ok: false,
      code: errorBody?.error,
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
