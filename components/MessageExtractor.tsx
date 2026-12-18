'use client';

import { useEffect, useId, useState } from 'react';
import { AlertCircle, Loader2, Sparkles } from 'lucide-react';
import { OFFLINE_EXTRACTION_MESSAGE, checkOnline, requestOrderExtraction } from '@/lib/ai-client';
import type { OrderDraft, WorkspaceState } from '@/lib/types';

const ACCESS_CODE_KEY = 'powerbatch-demo-code';

const EXAMPLE_MESSAGES = [
  {
    label: 'Complete order',
    text: 'Good morning. Please print 50 copies of my 4-page project document. I need them by 12:30 this afternoon.',
  },
  {
    label: 'Tight deadline',
    text: 'Please print 100 copies of my 12-page project document. I need them by 10:45 this morning.',
  },
  {
    label: 'Missing pages',
    text: 'Please print 50 copies of my project document. I need them by 12:30 this afternoon.',
  },
  {
    label: 'Two orders',
    text: 'Please print 30 copies of my 2-page price list by 11:30am today, and also bind 5 copies of my 40-page proposal for tomorrow at 10am.',
  },
  {
    label: 'Informal',
    text: 'Abeg help me photocopy 20 copies of my 6-page admission letter. I need am by 2pm today.',
  },
];

interface MessageExtractorProps {
  state: WorkspaceState;
  gateEnabled?: boolean;
  onExtracted: (orders: OrderDraft[], rawMessage: string) => void;
  onManual: (message: string) => void;
  autoFocus?: boolean;
  compact?: boolean;
}

export function MessageExtractor({
  state,
  gateEnabled = false,
  onExtracted,
  onManual,
  autoFocus,
  compact,
}: MessageExtractorProps) {
  const uid = useId();
  const messageId = `${uid}-message`;
  const codeId = `${uid}-code`;
  const [message, setMessage] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const codeVisible = gateEnabled;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(ACCESS_CODE_KEY);
      if (saved) setAccessCode(saved);
    } catch {
      // Storage may be unavailable; a code can still be typed for this session.
    }
  }, []);

  useEffect(() => {
    let active = true;
    const updateOnline = async () => {
      const onlineNow = await checkOnline();
      if (active) setOffline(!onlineNow);
    };
    const handleOnline = () => {
      void updateOnline();
    };
    const handleOffline = () => setOffline(true);
    void updateOnline();
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleOnline);
    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleOnline);
    };
  }, []);

  // If connectivity was lost across an offline reload, `online` can be delayed
  // or missed; gently recheck while offline so the notice clears once back online.
  useEffect(() => {
    if (!offline) return;
    const timer = window.setInterval(() => {
      void checkOnline().then((onlineNow) => {
        if (onlineNow) setOffline(false);
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [offline]);

  const handleCodeChange = (value: string) => {
    setAccessCode(value);
    try {
      if (value.trim()) window.localStorage.setItem(ACCESS_CODE_KEY, value.trim());
      else window.localStorage.removeItem(ACCESS_CODE_KEY);
    } catch {
      // Ignore storage errors; the current value is still used for this request.
    }
  };

  const handleExtract = async () => {
    const trimmed = message.trim();
    if (!trimmed) {
      setError('Paste the customer’s message first.');
      return;
    }
    if (offline || navigator.onLine === false) {
      setOffline(true);
      setError(OFFLINE_EXTRACTION_MESSAGE);
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    const result = await requestOrderExtraction(trimmed, state, accessCode);
    setLoading(false);
    if (!result.ok) {
      if (result.code === 'offline') setOffline(true);
      setError(result.message);
      return;
    }
    if (result.orders.length === 0) {
      setNotice(
        'No order details were found in that message. Include what to print and when it’s needed, or enter the order manually.',
      );
      return;
    }
    onExtracted(result.orders, trimmed);
    setMessage('');
  };

  return (
    <div className="grid gap-2.5">
      <label htmlFor={messageId} className="field-label">
        Customer message
      </label>
      <textarea
        id={messageId}
        className="field-input min-h-[104px] resize-y leading-relaxed"
        value={message}
        onChange={(event) => {
          setMessage(event.target.value);
          if (error) setError(null);
          if (notice) setNotice(null);
        }}
        placeholder="e.g. Good morning. Please print 50 copies of my 4-page project document. I need them by 12:30 this afternoon."
        maxLength={2000}
        rows={compact ? 3 : 4}
        autoFocus={autoFocus}
        data-autofocus={autoFocus ? 'true' : undefined}
        disabled={loading}
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-muted">Examples:</span>
        {EXAMPLE_MESSAGES.map((example) => (
          <button
            key={example.label}
            type="button"
            className="rounded-full border border-line bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-evergreen transition-colors hover:bg-[#eef1e9] disabled:opacity-50"
            disabled={loading}
            onClick={() => {
              setMessage(example.text);
              setError(null);
              setNotice(null);
            }}
          >
            {example.label}
          </button>
        ))}
      </div>

      {codeVisible ? (
        <div className="grid max-w-[340px] gap-1.5 rounded-lg border border-line bg-white/70 p-3">
          <label htmlFor={codeId} className="text-[12px] font-semibold text-ink">
            Demo access code{gateEnabled ? ' (required on this hosted demo)' : ' (only needed on the hosted demo)'}
          </label>
          <input
            id={codeId}
            className="field-input"
            value={accessCode}
            onChange={(event) => handleCodeChange(event.target.value)}
            placeholder="Enter the code shared with judges"
            autoComplete="off"
            disabled={loading}
          />
          <p className="m-0 text-[11px] leading-relaxed text-muted">
            {gateEnabled
              ? 'Enter the code shared with judges to use AI extraction. Manual entry, order checks and planning work without it.'
              : 'Leave blank locally unless AI_DEMO_ACCESS_CODE is set.'}
          </p>
        </div>
      ) : null}

      {offline ? (
        <p className="m-0 rounded-lg bg-amber-soft px-3 py-2.5 text-[13px] leading-relaxed text-amber" role="status">
          You’re offline. {OFFLINE_EXTRACTION_MESSAGE}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          className={`btn ${offline ? 'btn-subtle' : 'btn-primary'}`}
          onClick={handleExtract}
          disabled={loading || offline || !message.trim()}
        >
          {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
          {loading ? 'Reading message…' : 'Extract order details'}
        </button>
        <button
          type="button"
          className={`btn ${offline ? 'btn-primary' : 'btn-subtle'}`}
          onClick={() => onManual(message)}
          disabled={loading}
        >
          Enter manually
        </button>
      </div>

      <p className="m-0 max-w-[430px] text-[12px] leading-relaxed text-muted">
        AI prepares a draft only. You check every detail before it is added.
      </p>

      {error ? (
        <div className="flex items-start gap-2 rounded-lg bg-brick-soft px-3 py-2.5 text-[13px] leading-relaxed text-brick" role="alert">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <p className="m-0">{error}</p>
            <button
              type="button"
              className="mt-1.5 block font-semibold underline underline-offset-2 hover:no-underline"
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
