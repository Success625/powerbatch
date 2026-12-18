'use client';

import { MessageExtractor } from './MessageExtractor';
import type { OrderDraft, WorkspaceState } from '@/lib/types';

export function IncomingOrderPanel({
  state,
  aiGateEnabled = false,
  onExtracted,
  onManual,
}: {
  state: WorkspaceState;
  aiGateEnabled?: boolean;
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
            Paste a customer’s message. AI drafts what they asked for — copies, pages, deadline — and you check it.
            PowerBatch then shows whether the order fits, what it could cost and whether an existing customer would be
            affected before you add it. If the requested time is too tight, it can suggest a validated later deadline
            and a customer reply.
          </p>
          <p className="mt-3 mb-0 text-[13px] leading-relaxed text-muted">
            Missing details stay blank rather than guessed, and production time can be estimated from your printer
            settings or edited by hand.
          </p>
        </div>
        <div className="rounded-xl border border-line bg-white/70 p-4 sm:p-5">
          <MessageExtractor
            state={state}
            gateEnabled={aiGateEnabled}
            onExtracted={onExtracted}
            onManual={onManual}
            compact
          />
        </div>
      </div>
    </section>
  );
}
