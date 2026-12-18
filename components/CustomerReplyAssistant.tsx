'use client';

import { useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { customerReplies, type CustomerReply } from '@/lib/replies';
import type { AcceptanceAssessment, OrderNegotiation } from '@/lib/types';

function ReplyEditor({ replies }: { replies: CustomerReply[] }) {
  const uid = useId();
  const textareaId = `${uid}-reply`;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [selected, setSelected] = useState(0);
  const [text, setText] = useState(replies[0]?.text ?? '');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const chooseReply = (index: number) => {
    setSelected(index);
    setText(replies[index]?.text ?? '');
    setCopyState('idle');
  };

  const handleCopy = async () => {
    if (!text.trim()) {
      setCopyState('failed');
      return;
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(text);
      setCopyState('copied');
    } catch {
      const field = textareaRef.current;
      if (field) {
        field.focus();
        field.select();
        try {
          const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
          setCopyState(copied ? 'copied' : 'failed');
        } catch {
          setCopyState('failed');
        }
      } else {
        setCopyState('failed');
      }
    }
  };

  const activeReply = replies[selected] ?? replies[0];

  return (
    <div className="mt-4 border-t border-black/10 pt-3.5" aria-label="Customer reply">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="m-0 text-[11px] font-bold tracking-[0.07em] text-muted uppercase">Customer reply</p>
          <p className="mt-0.5 mb-0 text-[11px] leading-relaxed text-muted">
            Editable draft from this assessment. Nothing is sent automatically.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-subtle btn-small min-h-[36px] px-2.5 py-1.5 text-[12px]"
          onClick={handleCopy}
          disabled={!text.trim()}
        >
          {copyState === 'copied' ? (
            <Check size={14} aria-hidden="true" />
          ) : (
            <Copy size={14} aria-hidden="true" />
          )}
          {copyState === 'copied' ? 'Copied' : 'Copy reply'}
        </button>
      </div>

      {replies.length > 1 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Reply option">
          {replies.map((reply, index) => (
            <button
              key={reply.id}
              type="button"
              aria-pressed={selected === index}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                selected === index
                  ? 'border-evergreen bg-evergreen text-white'
                  : 'border-line bg-white/70 text-evergreen hover:bg-[#eef1e9]'
              }`}
              onClick={() => chooseReply(index)}
            >
              {reply.label}
            </button>
          ))}
        </div>
      ) : null}

      <label htmlFor={textareaId} className="sr-only">
        {activeReply?.label ?? 'Customer reply'} draft
      </label>
      <textarea
        id={textareaId}
        ref={textareaRef}
        className="field-input mt-2.5 min-h-[86px] resize-y bg-white text-[13px] leading-relaxed"
        rows={3}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          if (copyState !== 'idle') setCopyState('idle');
        }}
      />
      <p
        className={`mt-1.5 mb-0 min-h-[18px] text-[11px] leading-relaxed ${
          copyState === 'failed' ? 'text-brick' : 'text-muted'
        }`}
        role="status"
        aria-live="polite"
      >
        {copyState === 'copied'
          ? 'Reply copied. Paste it into your chat or email.'
          : copyState === 'failed'
            ? 'Couldn’t copy automatically. The reply is selected — copy it with your keyboard.'
            : ''}
      </p>
    </div>
  );
}

/** Editable, copyable customer reply drafts generated from validated assessment state. */
export function CustomerReplyAssistant({
  assessment,
  negotiation,
}: {
  assessment: AcceptanceAssessment;
  negotiation: OrderNegotiation | null;
}) {
  const replies = customerReplies(assessment, negotiation);
  if (replies.length === 0) return null;
  const signature = replies.map((reply) => `${reply.id}:${reply.text}`).join('\n');
  // Reset editor text synchronously when the validated assessment changes.
  return <ReplyEditor key={signature} replies={replies} />;
}
