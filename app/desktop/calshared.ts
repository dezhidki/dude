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

// This computer's time zone (IANA), asked on each use: the zone can change while dude runs.
export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
