// Restaurant time zone formatting and business-date calculation (mirrors app.business_date, D-13).
import { toBanglaDigits, type NumeralStyle } from './money';

function partsIn(ts: Date, timeZone: string) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(f.formatToParts(ts).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), min: Number(p.minute) };
}

/** Business date (YYYY-MM-DD) of a timestamp: local time minus the business-day start hour. */
export function businessDate(ts: Date | string, timeZone = 'Asia/Dhaka', startHour = 4): string {
  const t = typeof ts === 'string' ? new Date(ts) : ts;
  const p = partsIn(t, timeZone);
  const local = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - startHour * 3600_000;
  return new Date(local).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const t = Date.parse(date + 'T00:00:00Z') + days * 86400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export type RangeKey = 'today' | 'yesterday' | 'last7' | 'month' | 'custom';

export function rangeFor(key: RangeKey, today: string, custom?: { from: string; to: string }): { from: string; to: string } {
  switch (key) {
    case 'today': return { from: today, to: today };
    case 'yesterday': { const y = addDays(today, -1); return { from: y, to: y }; }
    case 'last7': return { from: addDays(today, -6), to: today };
    case 'month': return { from: today.slice(0, 8) + '01', to: today };
    default: return custom ?? { from: today, to: today };
  }
}

const num = (s: string, style: NumeralStyle) => (style === 'bangla' ? toBanglaDigits(s) : s);

export function formatTime(ts: string | Date | null | undefined, timeZone = 'Asia/Dhaka', style: NumeralStyle = 'latin'): string {
  if (!ts) return '';
  const s = new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ts));
  return num(s.toUpperCase(), style);
}

export function formatDate(ts: string | Date | null | undefined, timeZone = 'Asia/Dhaka', style: NumeralStyle = 'latin'): string {
  if (!ts) return '';
  const d = typeof ts === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ts) ? new Date(ts + 'T12:00:00Z') : new Date(ts);
  const s = new Intl.DateTimeFormat('en-GB', { timeZone: typeof ts === 'string' && ts.length === 10 ? 'UTC' : timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
  return num(s, style);
}

export function formatDateTime(ts: string | Date | null | undefined, timeZone = 'Asia/Dhaka', style: NumeralStyle = 'latin'): string {
  if (!ts) return '';
  return `${formatDate(ts, timeZone, style)}, ${formatTime(ts, timeZone, style)}`;
}

/** Whole minutes elapsed since `ts`, using a server-synchronised `now` when available. */
export function minutesSince(ts: string | null | undefined, now: number = Date.now()): number {
  if (!ts) return 0;
  return Math.max(0, Math.floor((now - new Date(ts).getTime()) / 60000));
}

export function monthStart(date: string): string {
  return date.slice(0, 8) + '01';
}

/** Convert a wall-clock date + time in `timeZone` to a UTC ISO string. */
export function zonedTimeToUtc(date: string, time: string, timeZone = 'Asia/Dhaka'): string {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const p = partsIn(new Date(guess), timeZone);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
  return new Date(guess - (asUtc - guess)).toISOString();
}

/** A time-of-day inside the given business day → UTC instant (hours before the start hour belong to the next calendar day). */
export function businessTimeToUtc(businessDay: string, time: string, timeZone = 'Asia/Dhaka', startHour = 4): string {
  const hour = Number(time.split(':')[0]);
  const calendarDay = hour < startHour ? addDays(businessDay, 1) : businessDay;
  return zonedTimeToUtc(calendarDay, time, timeZone);
}
