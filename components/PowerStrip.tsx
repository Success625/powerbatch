'use client';

import { Zap } from 'lucide-react';
import type { PowerStripInfo } from '@/lib/story';

export function PowerStrip({
  info,
  onArrived,
  onMissed,
  onWentOff,
  onSettings,
}: {
  info: PowerStripInfo;
  onArrived: () => void;
  onMissed: () => void;
  onWentOff: () => void;
  onSettings: () => void;
}) {
  const wrapper =
    info.variant === 'assumed'
      ? 'border-[#d5dfed] bg-sky-soft'
      : info.variant === 'confirmed'
        ? 'border-[#b8d3bf] bg-leaf-soft'
        : 'border-[#d9dfd2] bg-[#ebeee4]';

  return (
    <section
      className={`mt-3.5 mb-6 flex flex-col items-start justify-between gap-3 rounded-lg border px-3.5 py-3 sm:flex-row sm:items-center sm:px-4 ${wrapper}`}
      aria-label="Power check"
    >
      <div className="flex items-start gap-2.5">
        <Zap
          size={19}
          className={`mt-0.5 shrink-0 ${info.variant === 'assumed' ? 'text-sky' : info.variant === 'confirmed' ? 'text-leaf' : 'text-ink'}`}
          aria-hidden="true"
        />
        <div>
          <strong className="block text-[13px] font-semibold text-ink">{info.title}</strong>
          <p className="mt-1 mb-0 text-[12px] leading-normal text-[#56645c]">{info.description}</p>
        </div>
      </div>

      <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
        {info.canConfirmArrival ? (
          <button type="button" className="btn btn-subtle min-h-11 px-3 py-1.5 text-[12px] sm:min-h-[34px] sm:px-2.5" onClick={onArrived}>
            Grid came on
          </button>
        ) : null}
        {info.canReportMissed ? (
          <button type="button" className="btn btn-subtle min-h-11 px-3 py-1.5 text-[12px] sm:min-h-[34px] sm:px-2.5" onClick={onMissed}>
            Still no power
          </button>
        ) : null}
        {info.canReportWentOff ? (
          <button type="button" className="btn btn-subtle min-h-11 px-3 py-1.5 text-[12px] sm:min-h-[34px] sm:px-2.5" onClick={onWentOff}>
            Grid went off
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-subtle min-h-11 px-3 py-1.5 text-[12px] sm:min-h-[34px] sm:px-2.5"
          onClick={onSettings}
        >
          {info.variant === 'none' ? 'Update power' : 'Power settings'}
        </button>
      </div>
    </section>
  );
}
