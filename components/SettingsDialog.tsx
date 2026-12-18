'use client';

import { useState } from 'react';
import { Modal } from './Modal';
import {
  isValidISODate,
  koboFromNairaInput,
  nairaInputFromKobo,
  parseTimeInput,
  time,
} from '@/lib/format';
import { normalizeWindows, validateWorkspace } from '@/lib/workspace';
import type { EnergyConfig, GridWindow, GridWindowStatus, WorkspaceState } from '@/lib/types';

function defaultConfirmedUntilMinutes(now: number, workEnd: number): number {
  const end = workEnd > now ? Math.min(workEnd, now + 60) : Math.min(1439, now + 60);
  return Math.min(1439, Math.max(now + 5, end));
}

export function SettingsDialog({
  state,
  onClose,
  onSave,
}: {
  state: WorkspaceState;
  onClose: () => void;
  onSave: (next: WorkspaceState) => void;
}) {
  const { energy } = state;
  const currentWindow = energy.windows.find(
    (window) => window.status === 'confirmed' && window.start <= energy.now && energy.now < window.end,
  );
  const otherWindow = energy.windows.find((window) => window !== currentWindow) ?? null;

  const [businessName, setBusinessName] = useState(state.businessName);
  const [planningDate, setPlanningDate] = useState(state.operationalDate);
  const [throughput, setThroughput] = useState(String(state.printer.throughputPagesPerHour));
  const [setupMinutes, setSetupMinutes] = useState(String(state.printer.setupMinutes));
  const [workStart, setWorkStart] = useState(time(energy.workStart));
  const [workEnd, setWorkEnd] = useState(time(energy.workEnd));
  const [now, setNow] = useState(time(energy.now));
  const [gridOnNow, setGridOnNow] = useState(Boolean(currentWindow));
  const [gridUntil, setGridUntil] = useState(
    time(currentWindow?.end ?? defaultConfirmedUntilMinutes(energy.now, energy.workEnd)),
  );
  const [expectedStatus, setExpectedStatus] = useState<'none' | GridWindowStatus>(
    otherWindow?.status ?? 'none',
  );
  const [expectedStart, setExpectedStart] = useState(
    time(otherWindow?.start ?? Math.min(1439, energy.now + 60)),
  );
  const [expectedEnd, setExpectedEnd] = useState(
    time(otherWindow?.end ?? Math.min(1439, energy.now + 120)),
  );
  const [generator, setGenerator] = useState(energy.generator);
  const [generatorRate, setGeneratorRate] = useState(nairaInputFromKobo(energy.generatorRate));
  const [gridRate, setGridRate] = useState(nairaInputFromKobo(energy.gridRate));
  const [error, setError] = useState<string | null>(null);

  const handleGridToggle = (checked: boolean) => {
    setGridOnNow(checked);
    if (checked) {
      const planningNow = parseTimeInput(now) ?? energy.now;
      const until = parseTimeInput(gridUntil);
      if (until === null || until <= planningNow) {
        setGridUntil(time(defaultConfirmedUntilMinutes(planningNow, energy.workEnd)));
      }
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const name = businessName.trim();
    if (!name) return setError('Enter your business name.');
    if (name.length > 80) return setError('Keep the business name to 80 characters or fewer.');
    if (!isValidISODate(planningDate)) return setError('Choose a valid planning date.');

    const opens = parseTimeInput(workStart);
    const closes = parseTimeInput(workEnd);
    const planningNow = parseTimeInput(now);
    if (opens === null || closes === null || planningNow === null) {
      return setError('Enter valid working hours and planning time.');
    }
    if (closes <= opens) return setError('Closing time must be after opening time.');
    if (closes - opens > 720) return setError('Keep the working day to 12 hours or less.');
    if (planningNow < opens || planningNow > closes) {
      return setError('Planning time must fall within working hours.');
    }

    const throughputNumber = Number(throughput);
    if (!Number.isInteger(throughputNumber) || throughputNumber < 1 || throughputNumber > 200_000) {
      return setError('Printer speed must be a whole number between 1 and 200,000 pages per hour.');
    }
    const setupNumber = Number(setupMinutes);
    if (!Number.isInteger(setupNumber) || setupNumber < 0 || setupNumber > 240) {
      return setError('Setup time must be a whole number of minutes between 0 and 240.');
    }

    const generatorKobo = koboFromNairaInput(generatorRate);
    const gridKobo = koboFromNairaInput(gridRate);
    if (generatorKobo === null || gridKobo === null) {
      return setError('Enter valid, non-negative hourly costs in naira.');
    }
    if (generatorKobo > 100_000_000 || gridKobo > 100_000_000) {
      return setError('Hourly costs must be ₦1,000,000 or less.');
    }

    const windows: GridWindow[] = [];
    if (gridOnNow) {
      const until = parseTimeInput(gridUntil);
      if (until === null) return setError('Enter the time confirmed grid power lasts until.');
      if (until <= planningNow) return setError('Confirmed grid end must be after the planning time.');
      windows.push({ start: planningNow, end: until, status: 'confirmed' });
    }
    if (expectedStatus !== 'none') {
      const start = parseTimeInput(expectedStart);
      const end = parseTimeInput(expectedEnd);
      if (start === null || end === null) {
        return setError('Enter valid start and end times for the expected grid window.');
      }
      if (end <= start) return setError('Grid window must end after it starts.');
      windows.push({ start, end, status: expectedStatus });
    }

    const sorted = normalizeWindows(windows);
    for (let index = 1; index < sorted.length; index += 1) {
      if (sorted[index].start < sorted[index - 1].end) {
        return setError('Grid windows can’t overlap. Adjust the confirmed end time or the expected window.');
      }
    }

    const nextEnergy: EnergyConfig = {
      now: planningNow,
      workStart: opens,
      workEnd: closes,
      generator,
      generatorRate: generatorKobo,
      gridRate: gridKobo,
      windows: sorted,
    };

    try {
      const candidate = validateWorkspace({
        ...state,
        businessName: name,
        operationalDate: planningDate,
        printer: { throughputPagesPerHour: throughputNumber, setupMinutes: setupNumber },
        energy: nextEnergy,
      });
      onSave(candidate);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Check the settings and try again.');
    }
  };

  return (
    <Modal
      open
      title="Power & costs"
      description="Set your working hours, what power you have and what it costs to run. An expected grid window is only an assumption."
      onClose={onClose}
      size="wide"
    >
      <form onSubmit={handleSubmit} noValidate className="grid gap-3.5">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="grid gap-1.5">
            <label htmlFor="business-name" className="field-label">
              Business name
            </label>
            <input
              id="business-name"
              className="field-input"
              value={businessName}
              onChange={(event) => setBusinessName(event.target.value)}
              maxLength={80}
              autoFocus
              data-autofocus="true"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="planning-date" className="field-label">
              Planning date
            </label>
            <input
              id="planning-date"
              className="field-input"
              type="date"
              value={planningDate}
              onChange={(event) => setPlanningDate(event.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <label htmlFor="work-start" className="field-label">
              Opens
            </label>
            <input
              id="work-start"
              className="field-input"
              type="time"
              value={workStart}
              onChange={(event) => setWorkStart(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="work-end" className="field-label">
              Closes
            </label>
            <input
              id="work-end"
              className="field-input"
              type="time"
              value={workEnd}
              onChange={(event) => setWorkEnd(event.target.value)}
            />
          </div>
          <div className="col-span-2 grid gap-1.5 sm:col-span-1">
            <label htmlFor="planning-time" className="field-label">
              Planning time
            </label>
            <input
              id="planning-time"
              className="field-input"
              type="time"
              value={now}
              onChange={(event) => setNow(event.target.value)}
            />
          </div>
        </div>

        <section className="rounded-xl border border-line bg-white/60 p-3.5">
          <h3 className="mt-0 mb-1 text-[13px] font-semibold text-ink">Printer / photocopier estimate</h3>
          <p className="mt-0 mb-3 text-[12px] leading-relaxed text-muted">
            Used to estimate production time when an order gives copies and pages per document. You can always edit the
            time on an order.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <label htmlFor="throughput" className="text-[12px] text-muted">
                Speed (pages per hour)
              </label>
              <input
                id="throughput"
                className="field-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={200000}
                step={1}
                value={throughput}
                onChange={(event) => setThroughput(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="setup-minutes" className="text-[12px] text-muted">
                Setup time per job (min)
              </label>
              <input
                id="setup-minutes"
                className="field-input"
                type="number"
                inputMode="numeric"
                min={0}
                max={240}
                step={1}
                value={setupMinutes}
                onChange={(event) => setSetupMinutes(event.target.value)}
              />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-line bg-white/60 p-3.5">
          <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-semibold text-ink">
            <input
              type="checkbox"
              className="h-[18px] w-[18px] accent-evergreen"
              checked={gridOnNow}
              onChange={(event) => handleGridToggle(event.target.checked)}
            />
            Grid power is on now
          </label>
          {gridOnNow ? (
            <div className="mt-3 grid max-w-[240px] gap-1.5">
              <label htmlFor="grid-until" className="text-[12px] text-muted">
                Expected to last until
              </label>
              <input
                id="grid-until"
                className="field-input"
                type="time"
                value={gridUntil}
                onChange={(event) => setGridUntil(event.target.value)}
              />
            </div>
          ) : null}
          <p className="mt-2 mb-0 text-[12px] leading-relaxed text-muted">
            Only tick this if you have confirmed grid power is on now. Enter how long you expect it to stay on; if it
            goes off early, report it with Grid went off.
          </p>
        </section>

        <section className="rounded-xl border border-line bg-white/60 p-3.5">
          <div className="grid gap-1.5">
            <label htmlFor="expected-status" className="field-label">
              Other grid window today
            </label>
            <select
              id="expected-status"
              className="field-input"
              value={expectedStatus}
              onChange={(event) => setExpectedStatus(event.target.value as 'none' | GridWindowStatus)}
            >
              <option value="none">No other window</option>
              <option value="assumed">Expected (not confirmed)</option>
              <option value="confirmed">Confirmed for these times</option>
            </select>
          </div>
          {expectedStatus !== 'none' ? (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <label htmlFor="expected-start" className="text-[12px] text-muted">
                  Window starts
                </label>
                <input
                  id="expected-start"
                  className="field-input"
                  type="time"
                  value={expectedStart}
                  onChange={(event) => setExpectedStart(event.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="expected-end" className="text-[12px] text-muted">
                  Window ends
                </label>
                <input
                  id="expected-end"
                  className="field-input"
                  type="time"
                  value={expectedEnd}
                  onChange={(event) => setExpectedEnd(event.target.value)}
                />
              </div>
            </div>
          ) : null}
          <p className="mt-2 mb-0 text-[12px] leading-relaxed text-muted">
            Only claim confirmed availability if you have verified it for those times. An expected window is not a
            forecast.
          </p>
        </section>

        <section className="rounded-xl border border-line bg-white/60 p-3.5">
          <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-semibold text-ink">
            <input
              type="checkbox"
              className="h-[18px] w-[18px] accent-evergreen"
              checked={generator}
              onChange={(event) => setGenerator(event.target.checked)}
            />
            Generator available
          </label>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <label htmlFor="generator-rate" className="text-[12px] text-muted">
                Generator cost (₦/hour)
              </label>
              <input
                id="generator-rate"
                className="field-input"
                type="number"
                inputMode="decimal"
                min={0}
                max={1_000_000}
                step={0.01}
                value={generatorRate}
                onChange={(event) => setGeneratorRate(event.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="grid-rate" className="text-[12px] text-muted">
                Grid cost (₦/hour)
              </label>
              <input
                id="grid-rate"
                className="field-input"
                type="number"
                inputMode="decimal"
                min={0}
                max={1_000_000}
                step={0.01}
                value={gridRate}
                onChange={(event) => setGridRate(event.target.value)}
              />
            </div>
          </div>
        </section>

        {error ? (
          <p className="m-0 rounded-lg bg-brick-soft px-3 py-2.5 text-[13px] leading-relaxed text-brick" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-line pt-4">
          <button type="button" className="btn btn-subtle" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Save &amp; replan
          </button>
        </div>
      </form>
    </Modal>
  );
}
