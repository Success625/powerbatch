import type { PrinterSettings } from './types';

export interface DurationEstimate {
  copies: number;
  pagesPerDocument: number;
  totalPages: number;
  setupMinutes: number;
  throughputPagesPerHour: number;
  /** Unrounded arithmetic result in minutes. */
  exactMinutes: number;
  /** Rounded up to the scheduler's five-minute slot, minimum five minutes. */
  estimatedMinutes: number;
  explanation: string;
}

function positiveInt(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) return null;
  return value;
}

function formatExact(minutes: number): string {
  const rounded = Math.round(minutes * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Deterministic production-duration estimate for a print/photocopy job.
 *
 * total pages = pagesPerDocument × copies
 * raw minutes = setup + total pages ÷ (pages per hour ÷ 60)
 * estimated minutes = rounded up to the next 5-minute scheduler slot (minimum 5).
 *
 * Returns null when copies/pages are missing or invalid, or machine settings are invalid.
 * This is an estimate from configured assumptions; the owner can override it.
 */
export function estimateProductionDuration(
  pagesPerDocument: number | null | undefined,
  copies: number | null | undefined,
  printer: PrinterSettings | null | undefined,
): DurationEstimate | null {
  const pages = positiveInt(pagesPerDocument, 5000);
  const count = positiveInt(copies, 1_000_000);
  if (pages === null || count === null || !printer) return null;
  const throughput = positiveInt(printer.throughputPagesPerHour, 200_000);
  const setup = printer.setupMinutes;
  if (throughput === null || !Number.isInteger(setup) || setup < 0 || setup > 240) return null;

  const totalPages = pages * count;
  if (!Number.isSafeInteger(totalPages) || totalPages > 20_000_000) return null;

  const runMinutes = (totalPages * 60) / throughput;
  const exactMinutes = setup + runMinutes;
  const estimatedMinutes = Math.max(5, Math.ceil(exactMinutes / 5) * 5);
  const roundedUp =
    estimatedMinutes === exactMinutes
      ? 'exact 5-minute slot'
      : `rounded up from ${formatExact(exactMinutes)} min to the next 5-minute slot`;

  const explanation = `${setup} min setup + ${count} × ${pages} pages (${totalPages.toLocaleString(
    'en-NG',
  )} pages) at ${throughput.toLocaleString('en-NG')} pages/hour = ${estimatedMinutes} min (${roundedUp}).`;

  return {
    copies: count,
    pagesPerDocument: pages,
    totalPages,
    setupMinutes: setup,
    throughputPagesPerHour: throughput,
    exactMinutes,
    estimatedMinutes,
    explanation,
  };
}
