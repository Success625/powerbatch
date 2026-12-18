'use client';

import { Check } from 'lucide-react';
import { clock, pluralize } from '@/lib/format';
import { sourceName } from '@/lib/story';
import { MAX_JOBS } from '@/lib/types';
import type { Job, PlanMetrics, WorkspaceState } from '@/lib/types';

function jobStatus(
  job: Job,
  plan: PlanMetrics,
  state: WorkspaceState,
): { label: string; tone: 'confirmed' | 'assumed' | 'late' } {
  const block = plan.blocks.find((item) => item.id === job.id);
  if (!block) return { label: 'Not scheduled', tone: 'late' };
  if (!block.onTime) return { label: 'Late', tone: 'late' };
  if (block.status === 'assumed') return { label: `Expected grid · ${clock(block.start)}`, tone: 'assumed' };
  const roundedNow = Math.ceil(state.energy.now / 5) * 5;
  if (plan.blocks[0]?.id === job.id && block.start <= roundedNow) {
    return { label: block.source === 'generator' ? 'Next · Generator' : 'Next · Grid', tone: 'confirmed' };
  }
  return { label: `Scheduled · ${clock(block.start)}`, tone: 'confirmed' };
}

export function JobsPanel({
  state,
  plan,
  onAdd,
  onEdit,
}: {
  state: WorkspaceState;
  plan: PlanMetrics;
  onAdd: () => void;
  onEdit: (job: Job) => void;
}) {
  const orders = state.jobs.length;
  const now = state.energy.now;
  const sortedJobs = [...state.jobs].sort((a, b) => a.due - b.due || a.id.localeCompare(b.id));

  return (
    <section className="panel" aria-labelledby="orders-title">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 id="orders-title" className="panel-title">
            Your jobs
          </h2>
          <p className="mt-1 mb-0 text-[13px] text-muted">
            {orders} pending · {state.completed.length} finished
          </p>
        </div>
        <button type="button" className="btn btn-subtle btn-small" onClick={onAdd} disabled={orders >= MAX_JOBS}>
          + Add
        </button>
      </div>

      <div className="grid">
        {sortedJobs.length > 0 ? (
          sortedJobs.map((job) => {
            const status = jobStatus(job, plan, state);
            const atRisk = plan.unscheduled.some((item) => item.id === job.id) || plan.late.some((item) => item.id === job.id);
            const volume =
              job.quantity && job.pagesPerDocument
                ? `${job.quantity} copies × ${job.pagesPerDocument} pages`
                : job.quantity
                  ? `${job.quantity} copies`
                  : job.pagesPerDocument
                    ? `${job.pagesPerDocument} pages each`
                    : '';
            return (
              <div key={job.id} className="flex items-start justify-between gap-2.5 border-t border-line py-3.5 first:border-t-0 first:pt-0.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <strong className="text-[14px] leading-snug font-[650] break-words">{job.name}</strong>
                    <span className={`tag ${status.tone === 'late' ? 'tag-late' : status.tone === 'assumed' ? 'tag-assumed' : 'tag-confirmed'}`}>
                      {status.label}
                    </span>
                  </div>
                  <p className="mt-1 mb-0 text-[12px] leading-normal text-muted">
                    {job.customer ? `${job.customer} · ` : ''}
                    {job.minutes} min ·{' '}
                    <span className={atRisk ? 'font-semibold text-brick' : ''}>Due {clock(job.due)}</span>
                    {job.ready > now ? ` · Can start ${clock(job.ready)}` : ''}
                    {volume ? ` · ${volume}` : ''}
                  </p>
                  {job.notes ? <p className="mt-1 mb-0 text-[12px] leading-normal text-muted italic">{job.notes}</p> : null}
                </div>
                <button
                  type="button"
                  className="edit-btn"
                  onClick={() => onEdit(job)}
                  aria-label={`Edit ${job.name}`}
                >
                  Edit
                </button>
              </div>
            );
          })
        ) : (
          <div className="px-0.5 py-5 text-[14px] leading-relaxed text-muted">
            No pending orders. Add another when a customer calls.
          </div>
        )}
      </div>

      {state.completed.length > 0 ? (
        <div className="mt-4">
          <h3 className="mt-0 mb-1.5 text-[12px] font-semibold text-muted">Finished</h3>
          <div>
            {state.completed.map((record) => (
              <div key={record.id} className="flex items-center gap-2 py-1.5 text-[13px] leading-normal text-muted">
                <Check size={14} className="shrink-0 text-leaf" strokeWidth={3} aria-hidden="true" />
                <span>
                  {record.name} · {clock(record.end)} · {sourceName(record)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <p className="mt-3 mb-0 border-t border-line pt-3 text-[12px] leading-relaxed text-muted">
        {orders >= MAX_JOBS
          ? 'This version supports eight pending jobs. Finish one to add the next.'
          : 'Add jobs as they come in. PowerBatch will rearrange the remaining work.'}
      </p>
    </section>
  );
}
