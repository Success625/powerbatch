'use client';

import { MessageExtractor } from './MessageExtractor';
import type { OrderDraft, WorkspaceState } from '@/lib/types';

export function IncomingOrderPanel({
  state,
  onExtracted,
  onManual,
}: {
  state: WorkspaceState;
  onExtracted: (orders: OrderDraft[], rawMessage: string) => void;
  onManual: (message: string) => void;
}) {
  return (
    <section className="panel mt-6" aria-labelledby="incoming-title">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-8">
        <div>
          <p className="mt-0 mb-1.5 text-[11px] font-bold tracking-[0.085em] text-muted uppercase">Incoming work</p>
          <h2 id="incoming-title" className="panel-title">
            Check a new order before you commit.
          </h2>
          <p className="mt-2.5 mb-0 text-[14px] leading-relaxed text-muted">
            Paste a customer’s message. AI pulls out the order details, then PowerBatch checks it against today’s queue
            and tells you whether it fits, what it could cost, and whether an existing customer would be affected.
          </p>
          <ol className="mt-4 mb-0 grid list-none gap-2 p-0 text-[13px] leading-relaxed text-muted">
            <li className="flex gap-2">
              <span className="font-semibold text-evergreen">1.</span>
              <span>AI drafts what the customer asked for — missing details stay blank.</span>
            </li>
            <li className="flex gap-2">
              <span className="font-semibold text-evergreen">2.</span>
              <span>You check and fill in anything that was not stated.</span>
            </li>
            <li className="flex gap-2">
              <span className="font-semibold text-evergreen">3.</span>
              <span>See the fit and cost before the order joins your queue.</span>
            </li>
          </ol>
        </div>
        <div className="rounded-xl border border-line bg-white/70 p-4 sm:p-5">
          <MessageExtractor state={state} onExtracted={onExtracted} onManual={onManual} compact />
        </div>
      </div>
    </section>
  );
}
