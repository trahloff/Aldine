import { useSyncExternalStore } from 'react';

/**
 * One locale for every date and time: the interface's language. The words
 * around them ("Edited …", "Last seen …") are English, so a date in the
 * browser's language would make half-translated sentences; only the clock
 * follows the browser (12 or 24 hours).
 */
export const DATE_LOCALE = 'en';
const hourCycle = (() => {
  try { return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle; } catch { return undefined; }
})();

/** macOS-style dates: "Today, 11:55 PM" / "Jul 7, 2026". */

const timeFmt = new Intl.DateTimeFormat(DATE_LOCALE, { hour: 'numeric', minute: '2-digit', ...(hourCycle ? { hourCycle } : {}) });
const dateFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'short', day: 'numeric', year: 'numeric' });

export function friendlyDate(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return `Today, ${timeFmt.format(d)}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${timeFmt.format(d)}`;
  return dateFmt.format(d);
}

const monthDayFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'short', day: 'numeric' });

/** friendlyDate with the time on every day: "Today, 11:55 AM", "Oct 3, 11:55 AM", "Oct 3, 2025, 11:55 AM". */
export function dateTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = timeFmt.format(d);
  if (d.toDateString() === now.toDateString()) return `Today, ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  return `${d.getFullYear() === now.getFullYear() ? monthDayFmt.format(d) : dateFmt.format(d)}, ${time}`;
}

/** "Nov 29, 2026": a calendar date with its year, for tables of dates. */
export function calendarDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d);
}

const monthYearFmt = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'short', year: 'numeric' });

/** "Nov 2026" from "2026-11". */
export function monthYear(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return y && m ? monthYearFmt.format(new Date(y, m - 1, 1)) : ym;
}

/** "11:55 AM" */
export function clockTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : timeFmt.format(d);
}

/** Same calendar day, local time. */
export function sameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const rtf = new Intl.RelativeTimeFormat(DATE_LOCALE, { numeric: 'auto' });
// "3 min. ago" in ICU; the periods go, as in "3 min ago".
const rtfShort = new Intl.RelativeTimeFormat(DATE_LOCALE, { numeric: 'auto', style: 'short' });
const shortRel = (n: number, unit: Intl.RelativeTimeFormatUnit) => rtfShort.format(n, unit).replace(/\./g, '');
const monthDay = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'short', day: 'numeric' });
const monthDayYear = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'short', day: 'numeric', year: 'numeric' });
const monthName = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long' });

/** Midnight at the start of `t`'s day, local time. */
function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Calendar days from `t` to `now`: 0 today, 1 yesterday. */
function daysAgo(t: number, now: number): number {
  return Math.round((dayStart(now) - dayStart(t)) / DAY);
}

/** "Oct 3", or "Oct 3, 2025" outside the current year. */
export function shortDate(iso: string, now: number = Date.now()): string {
  const d = new Date(iso);
  return (d.getFullYear() === new Date(now).getFullYear() ? monthDay : monthDayYear).format(d);
}

/**
 * How long ago, the way a document browser says it: "just now", "3 minutes
 * ago", "5 hours ago", "yesterday", "4 days ago", up to "29 days ago", and a
 * date after that ("on Sep 3", or "Sep 3" with `bareDate`, for a table
 * cell). A time in the future (a clock that runs ahead) reads "just now".
 */
export function timeAgo(iso: string, now: number = Date.now(), { short = false, bareDate = false }: { short?: boolean; bareDate?: boolean } = {}): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const rel = short ? shortRel : (n: number, unit: Intl.RelativeTimeFormatUnit) => rtf.format(n, unit);
  const diff = Math.max(0, now - t);
  if (diff < MINUTE) return 'just now';
  if (diff < HOUR) return rel(-Math.floor(diff / MINUTE), 'minute');
  const days = daysAgo(t, now);
  if (days === 0 || diff < 6 * HOUR) return rel(-Math.floor(diff / HOUR), 'hour');
  if (days < 30) return rel(-days, 'day');
  return bareDate ? shortDate(iso, now) : `on ${shortDate(iso, now)}`;
}

/** "today", "yesterday", "4 days ago", "on Sep 3": a day, not a time. */
export function dayAgo(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const days = Math.max(0, daysAgo(t, now));
  if (days < 30) return rtf.format(-days, 'day');
  return `on ${shortDate(iso, now)}`;
}

/** The time a project's list sections group it by. */
export interface TimeSection { key: string; label: string }

/** Today · Yesterday · Previous 7 days · Previous 30 days · a month of this year · a year. */
export function timeSection(iso: string, now: number = Date.now()): TimeSection {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return { key: 'older', label: 'Older' };
  const days = daysAgo(t, now);
  if (days <= 0) return { key: 'today', label: 'Today' };
  if (days === 1) return { key: 'yesterday', label: 'Yesterday' };
  if (days < 7) return { key: '7d', label: 'Previous 7 days' };
  if (days < 30) return { key: '30d', label: 'Previous 30 days' };
  const d = new Date(t);
  if (d.getFullYear() === new Date(now).getFullYear()) return { key: `m${d.getMonth()}`, label: monthName.format(d) };
  return { key: `y${d.getFullYear()}`, label: String(d.getFullYear()) };
}

// One clock for every relative time on the page: a single timer fires at
// the turn of each minute while anything shows a relative time.
const tickListeners = new Set<() => void>();
let tickNow = Date.now();
let tickTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleTick() {
  tickTimer = setTimeout(() => {
    tickNow = Date.now();
    tickListeners.forEach((l) => l());
    scheduleTick();
  }, MINUTE - (Date.now() % MINUTE) + 50);
}

export function subscribeMinute(listener: () => void): () => void {
  tickListeners.add(listener);
  if (tickListeners.size === 1) { tickNow = Date.now(); scheduleTick(); }
  return () => {
    tickListeners.delete(listener);
    if (tickListeners.size === 0 && tickTimer !== null) { clearTimeout(tickTimer); tickTimer = null; }
  };
}

/** Now, as of the last turn of the minute: what relative times are measured from. */
export function useMinuteTick(): number {
  return useSyncExternalStore(subscribeMinute, () => tickNow, () => tickNow);
}
