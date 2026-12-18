/** Formatting and date helpers shared by the UI and deterministic explanations. */

export const pad2 = (n: number) => String(n).padStart(2, '0');

/** 24-hour HH:MM used by timeline axes and time inputs. */
export function time(n: number): string {
  const clamped = Math.max(0, Math.round(n));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

/** Friendly 12-hour clock label, e.g. "9:00 am" or "12:30 pm". */
export function clock(n: number): string {
  if (n === 1440) return '12:00 am';
  const normalized = ((Math.round(n) % 1440) + 1440) % 1440;
  const hour = Math.floor(normalized / 60);
  const minute = normalized % 60;
  return `${hour % 12 || 12}:${pad2(minute)} ${hour < 12 ? 'am' : 'pm'}`;
}

/** Strict time-input parser. Accepts HH:MM in 24-hour time only. */
export function parseTimeInput(value: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(value)) return null;
  const [h, m] = value.split(':').map(Number);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/** Format a numeric input in naira from kobo-per-hour values. */
export function nairaInputFromKobo(rate: number): string {
  const naira = rate / 100;
  return Number.isInteger(naira) ? String(naira) : naira.toFixed(2);
}

/** Convert a naira text/number value to integer kobo, returning null for invalid values. */
export function koboFromNairaInput(value: string): number | null {
  if (value.trim() === '') return null;
  const naira = Number(value);
  if (!Number.isFinite(naira) || naira < 0) return null;
  return Math.round(naira * 100);
}

export { costNaira, money, formatCost } from './money';

/** Convert a saved kobo rate into a naira number for display. */
export const rateNaira = (rateKobo: number) => rateKobo / 100;

export function minutesLabel(minutes: number, short = false): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (short) return rest ? `${h}h ${rest}m` : `${h}h`;
  return rest ? `${h} hr ${rest} min` : `${h} hr`;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/* ---------- Calendar date helpers (date-only, timezone-safe) ---------- */

export function isValidISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function todayISO(date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Current calendar date in a named timezone (defaults to West Africa Time for the demo). */
export function todayISOInTimezone(timeZone = 'Africa/Lagos', date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDaysISO(iso: string, days: number): string {
  if (!isValidISODate(iso)) throw new Error('Invalid date');
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function daysBetweenISO(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

export function formatDateLong(iso: string): string {
  if (!isValidISODate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatDateShort(iso: string): string {
  if (!isValidISODate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function dateRelationLabel(targetISO: string, operationalDate: string): string | null {
  if (!isValidISODate(targetISO) || !isValidISODate(operationalDate)) return null;
  const diff = daysBetweenISO(operationalDate, targetISO);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return null;
}
