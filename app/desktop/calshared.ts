// What both calendars, Exchange and Google, use: the operations each one has (Cal), times as their APIs write them,
// local days, weekday names, answers in Outlook's words, and the errors both throw.
import type { CalDetail, CalEvent, EventInput, Invite, Ok, Person, Repeat, Weekday } from '../web/api.ts';
import { calendarSaidNo } from './auth-errors.ts';
import type { Acct } from './oauth.ts';

/** what an update writes besides ev's own fields: the rule (a series' only with a new start), the times that go out
 * (one event's always, a series' only with its rule) and the guests that are addresses */
export interface Change {
  rep?: Repeat;
  at: EventInput | null;
  guests: string[];
}

/** an answer to an invitation in each service's words: Google's responseStatus, Exchange's item */
export type AnswerWord = [google: string, ews: string];

/** one calendar service's operations on events: calendar.ts picks the account's once */
export interface Cal {
  events(acct: Acct, from: number, to: number): Promise<CalEvent[]>;
  create(acct: Acct, ev: EventInput): Promise<{ id: string; series?: string }>;
  meeting(acct: Acct, id: string): Promise<Invite | null>;
  respond(acct: Acct, inv: Invite, word: AnswerWord): Promise<Ok | null>;
  people(acct: Acct, q: string): Promise<Person[]>;
  detail(acct: Acct, id: string, series: boolean): Promise<CalDetail | null>;
  update(acct: Acct, id: string, ev: Partial<EventInput>, change: Change, series: boolean): Promise<Ok>;
  remove(acct: Acct, id: string, series: boolean): Promise<Ok>;
}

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

// The series and its invitations exist when its skips or moves fail: say so, so a retry doesn't make it twice.
export const seriesMade = (e: Error): never => {
  e.message = `series made. skip or move fail: ${e.message.replace(/^calendar: /, '')}`;
  throw e;
};

export const cancelled = () => new Error('event cancelled. nothing to rsvp.');

/** the answer itself: one lost on the way may have gone, so the window says so (RSVP_LOST) and it isn't sent again */
export const answered = <T>(p: Promise<T>) =>
  p.catch((e) => {
    throw calendarSaidNo(e) ? e : new Error(`RSVP_LOST ${(e as Error).message}`);
  });

// Outlook's answers as the invitation's (ICS) words: Exchange's own, and Google's shown in Outlook's.
export const STATUS: Record<string, string> = {
  Accept: 'ACCEPTED',
  Tentative: 'TENTATIVE',
  Decline: 'DECLINED',
  NoResponseReceived: 'NEEDS-ACTION',
  Unknown: 'NEEDS-ACTION',
  Organizer: 'ACCEPTED',
};

/** an ICS answer as Outlook's word for it (the first in STATUS) */
export const ewsWord = (s: string | undefined) => Object.keys(STATUS).find((w) => STATUS[w] === s) ?? '';
