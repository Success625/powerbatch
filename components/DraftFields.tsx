'use client';

import type { DraftFormValue } from '@/lib/drafts';
import type { DraftMissingField } from '@/lib/types';

interface DraftFieldsProps {
  value: DraftFormValue;
  onChange: (next: DraftFormValue) => void;
  missing?: DraftMissingField[];
  autoFocusName?: boolean;
  compact?: boolean;
}

export function DraftFields({ value, onChange, missing = [], autoFocusName, compact }: DraftFieldsProps) {
  const set = <K extends keyof DraftFormValue>(field: K, next: DraftFormValue[K]) =>
    onChange({ ...value, [field]: next });
  const id = (suffix: string) => `${value.key}-${suffix}`;
  const missingName = missing.includes('name');
  const missingDuration = missing.includes('duration');
  const missingDeadline = missing.includes('deadline');

  const missingRing = 'border-amber bg-[#fffaf1]';

  return (
    <div className={compact ? 'grid gap-2.5' : 'grid gap-3.5'}>
      <div className="grid gap-1.5">
        <label htmlFor={id('name')} className="field-label">
          What’s the job?
        </label>
        <input
          id={id('name')}
          className={`field-input ${missingName ? missingRing : ''}`}
          value={value.name}
          onChange={(event) => set('name', event.target.value)}
          placeholder="e.g. Print 200 handouts"
          maxLength={100}
          autoFocus={autoFocusName}
          data-autofocus={autoFocusName ? 'true' : undefined}
          aria-invalid={missingName || undefined}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <label htmlFor={id('duration')} className="field-label">
            Production time (minutes)
          </label>
          <input
            id={id('duration')}
            className={`field-input ${missingDuration ? missingRing : ''}`}
            type="number"
            inputMode="numeric"
            min={1}
            max={720}
            step={1}
            value={value.durationMinutes}
            onChange={(event) => set('durationMinutes', event.target.value)}
            placeholder="Only if stated"
            aria-invalid={missingDuration || undefined}
          />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={id('quantity')} className="field-label">
            Quantity <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={id('quantity')}
            className="field-input"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={value.quantity}
            onChange={(event) => set('quantity', event.target.value)}
            placeholder="e.g. 50"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <label htmlFor={id('customer')} className="field-label">
            Customer <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={id('customer')}
            className="field-input"
            value={value.customerName}
            onChange={(event) => set('customerName', event.target.value)}
            placeholder="Customer name"
            maxLength={100}
          />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={id('jobType')} className="field-label">
            Job type <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={id('jobType')}
            className="field-input"
            value={value.jobType}
            onChange={(event) => set('jobType', event.target.value)}
            placeholder="e.g. Printing"
            maxLength={60}
          />
        </div>
      </div>

      <fieldset className="m-0 grid gap-3 border-0 p-0">
        <legend className="field-label mb-1.5 p-0">Ready from</legend>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <label htmlFor={id('readyDate')} className="text-[12px] text-muted">
              Ready date
            </label>
            <input
              id={id('readyDate')}
              className="field-input"
              type="date"
              value={value.readyDate}
              onChange={(event) => set('readyDate', event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={id('readyTime')} className="text-[12px] text-muted">
              Earliest start time
            </label>
            <input
              id={id('readyTime')}
              className="field-input"
              type="time"
              value={value.readyTime}
              onChange={(event) => set('readyTime', event.target.value)}
            />
          </div>
        </div>
      </fieldset>

      <fieldset className="m-0 grid gap-3 border-0 p-0">
        <legend className="field-label mb-1.5 p-0">Customer deadline</legend>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <label htmlFor={id('dueDate')} className="text-[12px] text-muted">
              Due date
            </label>
            <input
              id={id('dueDate')}
              className={`field-input ${missingDeadline ? missingRing : ''}`}
              type="date"
              value={value.dueDate}
              onChange={(event) => set('dueDate', event.target.value)}
              aria-invalid={missingDeadline || undefined}
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={id('dueTime')} className="text-[12px] text-muted">
              Due time
            </label>
            <input
              id={id('dueTime')}
              className={`field-input ${missingDeadline ? missingRing : ''}`}
              type="time"
              value={value.dueTime}
              onChange={(event) => set('dueTime', event.target.value)}
              aria-invalid={missingDeadline || undefined}
            />
          </div>
        </div>
      </fieldset>

      <div className="grid gap-1.5">
        <label htmlFor={id('notes')} className="field-label">
          Notes <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id={id('notes')}
          className="field-input min-h-[64px] resize-y"
          rows={2}
          value={value.notes}
          onChange={(event) => set('notes', event.target.value)}
          placeholder="Special instructions, finishing, paper type…"
          maxLength={500}
        />
      </div>
    </div>
  );
}
