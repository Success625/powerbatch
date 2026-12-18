'use client';

import { useState } from 'react';
import { AlertCircle, Loader2, Sparkles } from 'lucide-react';
import { requestOrderExtraction } from '@/lib/ai-client';
import type { OrderDraft, WorkspaceState } from '@/lib/types';

interface MessageExtractorProps {
  state: WorkspaceState;
  onExtracted: (orders: OrderDraft[], rawMessage: string) => void;
  onManual: (message: string) => void;
  autoFocus?: boolean;
  compact?: boolean;
}

export function MessageExtractor({ state, onExtracted, onManual, autoFocus, compact }: MessageExtractorProps) {
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleExtract = async () => {
    const trimmed = message.trim();
    if (!trimmed) {
      setError('Paste the customer’s message first.');
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    const result = await requestOrderExtraction(trimmed, state);
    setLoading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    if (result.orders.length === 0) {
      setNotice('No order details were found in that message. Include what to print and when it’s needed, or enter the order manually.');
      return;
    }
    onExtracted(result.orders, trimmed);
    setMessage('');
  };

  return (
    <div className="grid gap-2.5">
      <label htmlFor="incoming-message" className="field-label">
        Customer message
      </label>
      <textarea
        id="incoming-message"
        className="field-input min-h-[104px] resize-y leading-relaxed"
        value={message}
        onChange={(event) => {
          setMessage(event.target.value);
          if (error) setError(null);
          if (notice) setNotice(null);
        }}
        placeholder="e.g. Good morning, please print 50 copies of my project document. I need them by 12:30 this afternoon."
        maxLength={2000}
        rows={compact ? 3 : 4}
        autoFocus={autoFocus}
        data-autofocus={autoFocus ? 'true' : undefined}
        disabled={loading}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <button type="button" className="btn btn-primary" onClick={handleExtract} disabled={loading || !message.trim()}>
          {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
          {loading ? 'Reading message…' : 'Extract order details'}
        </button>
        <button type="button" className="btn btn-subtle" onClick={() => onManual(message)} disabled={loading}>
          Enter manually
        </button>
      </div>
      <p className="m-0 text-[12px] leading-relaxed text-muted">
        AI prepares a draft from the message. It won’t invent a production time, deadline or customer — you check
        every detail before anything is added.
      </p>
      {error ? (
        <div className="flex items-start gap-2 rounded-lg bg-brick-soft px-3 py-2.5 text-[13px] leading-relaxed text-brick" role="alert">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <p className="m-0">{error}</p>
            <button
              type="button"
              className="mt-1.5 font-semibold underline underline-offset-2 hover:no-underline"
              onClick={() => onManual(message)}
            >
              Enter this order manually instead
            </button>
          </div>
        </div>
      ) : null}
      {notice ? (
        <p className="m-0 rounded-lg bg-amber-soft px-3 py-2.5 text-[13px] leading-relaxed text-amber" role="status">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
