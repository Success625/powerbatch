'use client';

import { clock, time } from '@/lib/format';
import type { PlanMetrics, WorkspaceState } from '@/lib/types';

interface SegmentProps {
  start: number;
  end: number;
  rangeStart: number;
  rangeEnd: number;
  className: string;
  label: string;
  title: string;
  jobTrack?: boolean;
}

function Segment({ start, end, rangeStart, rangeEnd, className, label, title, jobTrack }: SegmentProps) {
  const low = Math.max(start, rangeStart);
  const high = Math.min(end, rangeEnd);
  if (high <= low) return null;
  const left = ((low - rangeStart) / (rangeEnd - rangeStart)) * 100;
  const width = ((high - low) / (rangeEnd - rangeStart)) * 100;
  return (
    <span
      className={`absolute h-full overflow-hidden rounded px-[5px] text-[11px] font-semibold whitespace-nowrap text-ellipsis ${
        jobTrack ? 'leading-[38px]' : 'leading-[27px]'
      } ${className}`}
      style={{ left: `${left}%`, width: `${width}%` }}
      title={title}
    >
      {label}
    </span>
  );
}

export function ProductionTimeline({ state, plan }: { state: WorkspaceState; plan: PlanMetrics }) {
  const { energy, completed } = state;
  const starts = [energy.now, ...plan.blocks.map((block) => block.start), ...completed.map((block) => block.start)];
  const rawStart = Math.min(...starts);
  const rangeStart = Math.floor(rawStart / 60) * 60;
  const latestEnd = Math.max(
    rawStart + 60,
    ...plan.blocks.map((block) => block.end),
    ...completed.map((block) => block.end),
    ...energy.windows.map((window) => window.end),
  );
  // Focus on the active part of the day (whole hours) so short jobs stay readable.
  const focusEnd = Math.min(energy.workEnd, Math.max(rangeStart + 60, Math.ceil((latestEnd + 15) / 60) * 60));
  const rangeEnd = Math.max(focusEnd, rangeStart + 60);
  const ticks = Array.from({ length: 5 }, (_, index) => Math.round(rangeStart + ((rangeEnd - rangeStart) * index) / 4));
  const production = [...completed, ...plan.blocks];

  return (
    <div className="timeline-scroll mb-1 hidden overflow-x-auto px-1 pb-1.5 min-[701px]:block" aria-hidden="true">
      <div className="relative min-w-[470px]">
        <div className="relative h-6 text-[11px] text-muted">
          {ticks.map((tick, index) => (
            <span
              key={index}
              className={`absolute whitespace-nowrap ${index === 0 ? '' : index === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`}
              style={{ left: index === 0 ? '0%' : index === ticks.length - 1 ? '100%' : `${index * 25}%` }}
            >
              {time(tick)}
            </span>
          ))}
        </div>

        <div className="mt-1.5 mb-1.5 text-[11px] font-semibold text-muted">Grid availability</div>
        <div className="relative h-[29px] overflow-hidden rounded-md border border-[#e0e1d8] bg-[#eeeee7]">
          {energy.windows.map((window, index) => (
            <Segment
              key={`${window.start}-${window.end}-${index}`}
              start={window.start}
              end={window.end}
              rangeStart={rangeStart}
              rangeEnd={rangeEnd}
              className={
                window.status === 'assumed'
                  ? 'segment-assumed border border-dashed border-[#7c9bbb] text-sky'
                  : 'border border-[#9ac2a6] bg-leaf-soft text-leaf'
              }
              label={window.status === 'assumed' ? 'Expected' : 'Confirmed'}
              title={`${window.status === 'assumed' ? 'Expected grid' : 'Confirmed grid'} · ${clock(window.start)}–${clock(window.end)}`}
            />
          ))}
        </div>

        <div className="mt-2 mb-1.5 text-[11px] font-semibold text-muted">Production</div>
        <div className="relative h-10 overflow-hidden rounded-md border border-[#e0e1d8] bg-[#f3f3eb]">
          {production.map((block) => {
            const tone =
              block.source === 'generator'
                ? 'border border-[#dfb880] bg-amber-soft text-amber'
                : block.status === 'assumed'
                  ? 'segment-assumed border border-dashed border-[#7c9bbb] text-sky'
                  : 'border border-[#9ac2a6] bg-leaf-soft text-leaf';
            return (
              <Segment
                key={`${block.id}-${block.start}`}
                start={block.start}
                end={block.end}
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                className={tone}
                label={block.name}
                title={`${block.name} · ${clock(block.start)}–${clock(block.end)}`}
                jobTrack
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
