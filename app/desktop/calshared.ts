// What both calendars, Exchange and Google, use: times as their APIs write them, local days, weekday names,
// and the error a refused calendar sign-in throws.
import type { Repeat, Weekday } from '../web/api.ts';

export const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type Nth = NonNullable<Repeat['nth']>['n'];

export const DAYS = WD.map((w) => w.slice(0, 3).toLowerCase() as Weekday); // sun..sat

export const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0); // local, of the day of t

export const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');

// A refused calendar token: main.ts then disconnects only the calendar.
export const refused = (msg: string) => Object.assign(new Error(msg), { authenticationFailed: true });

export const DAY = 86400e3;

/** left out, or a whole number above 0: how a series' numbers read */
export const whole = (v: unknown) => v == null || (Number.isInteger(v) && (v as number) > 0);

/** a series' rule as main writes it into a request (the EWS XML, the RRULE): its words its own and its numbers whole,
 * so nothing the window sends lands there as text */
export function repeatOk(r: Repeat): boolean {
  const nums = (a: unknown) => (Array.isArray(a) ? a : a == null ? [] : [Number.NaN]);
  return (
    ['day', 'week', 'month', 'year'].includes(r.every) &&
    r.interval != null &&
    [r.interval, r.monthDay, r.until, r.count, ...nums(r.skip)].every(whole) &&
    nums(r.move).every((m) => [m?.date, m?.start, m?.end].every((t) => Number.isFinite(t))) &&
    nums(r.days).every((d) => DAYS.includes(d)) &&
    (r.nth == null || (Number.isInteger(r.nth.n) && DAYS.includes(r.nth.day)))
  );
}

// This computer's time zone (IANA), asked on each use: the zone can change while dude runs.
export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
