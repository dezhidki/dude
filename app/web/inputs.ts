// What a command takes when it runs directly (a plan step): a small JSON-schema subset, and its checks.
// Pure, no DOM: the tests load it under node.

import type { Repeat, Weekday } from './api.ts';
import { MON_FIRST } from './repeat.ts';
import { addDays, dayEnd, dayKey, dayStart } from './when.ts';

/** what a `ref` input names: one of the things the view shows */
export type Kind = 'mail' | 'message' | 'event' | 'todo' | 'note';
/** one input, taking a T. `ref` is dude's own keyword: the kind of thing the id names */
/** _value is never set: it carries T for the compiler */
type Input<T = unknown> = { description: string; _value?: T } & (
  | { type: 'string'; enum?: readonly string[]; format?: 'date-time'; ref?: Kind }
  | { type: 'number' }
  | { type: 'boolean' }
  | { type: 'array'; items: { type: 'string' } }
  | { type: 'object'; properties: Props; required: string[] }
);
export type Props = Record<string, Input>;
/** what inputs P take: R always there (valuesError checked it), the rest when given */
export type ValuesOf<P extends Props, R extends keyof P = never> = { [K in R]: ValueOf<P[K]> } & {
  [K in Exclude<keyof P, R>]?: ValueOf<P[K]>;
};
export type ValueOf<I> = I extends { _value?: infer T } ? T : never;
export interface Schema<P extends Props = Props, R extends keyof P = keyof P> {
  type: 'object';
  properties: P;
  required: R[];
}
export type Values = Record<string, unknown>;

export const str = (description: string): Input<string> => ({ type: 'string', description });
export const num = (description: string): Input<number> => ({ type: 'number', description });
export const bool = (description: string): Input<boolean> => ({ type: 'boolean', description });
export const time = (description: string): Input<string> => ({ type: 'string', format: 'date-time', description });
export const oneOf = <const E extends string>(values: readonly E[], description: string): Input<E> => ({
  type: 'string',
  enum: values,
  description,
});
export const strs = (description: string): Input<string[]> => ({
  type: 'array',
  items: { type: 'string' },
  description,
});
export const ref = (kind: Kind, description: string): Input<string> => ({ type: 'string', ref: kind, description });
/** one level only: no object inside it */
export const obj = <P extends Props, R extends keyof P & string = never>(
  properties: P,
  description: string,
  required: R[] = [],
): Input<ValuesOf<P, R>> => ({ type: 'object', properties, required, description });
export const schema = <P extends Props, R extends keyof P & string = never>(
  properties: P,
  required: R[] = [],
): Schema<P, R> => ({ type: 'object', properties, required });

// groups: the time, Z, or an offset: its sign, hours and minutes
const ISO = /^\d{4}-\d{2}-\d{2}(?:(T\d{2}:\d{2})(?::\d{2})?(?:(Z)|([+-])(\d{2}):(\d{2}))?)?$/;

/** an ISO time: a day alone is its local midnight, a time without zone is local */
export function toTime(s: string): number {
  const m = ISO.exec(s);
  // only ISO shapes: Date.parse alone takes '1' or 'x 1' as days in 2001, and a day alone as UTC midnight
  const t = m ? Date.parse(m[1] ? s : `${s}T00:00`) : Number.NaN;
  if (m && !Number.isNaN(t)) {
    const [, hm, z, sign, hh, mm] = m;
    // minutes the zone typed is ahead of UTC; with no zone, the computer's own at that time
    const ahead = z
      ? 0
      : sign
        ? (sign === '-' ? -1 : 1) * (Number(hh) * 60 + Number(mm))
        : -new Date(t).getTimezoneOffset();
    // read back in that zone, the day (and time) must be as typed: Date.parse rolls 02-30 over to March
    const n = hm ? 16 : 10;
    if (new Date(t + ahead * 60e3).toISOString().slice(0, n) === s.slice(0, n)) {
      return t;
    }
  }
  throw new Error(`time? “${s}”.`);
}

/** a todo's day: that local day, or null for someday */
export function todoDay(s: string): string | null {
  if (s === 'someday') {
    return null;
  }
  try {
    return dayKey(toTime(s));
  } catch {
    throw new Error(`day? “${s}”.`);
  }
}

const isObj = (x: unknown): x is Values => typeof x === 'object' && x !== null && !Array.isArray(x);

// The rules Input's type can't hold. Its keys and their types it holds, as the builders write them.
function propsError(props: Props, required: string[], pre: string): string | null {
  for (const [k, p] of Object.entries(props)) {
    const n = pre + k;
    if (!p.description) {
      return `${n}: need description.`;
    }
    if (p.description.includes('\n')) {
      return `${n}: description on one line.`;
    }
    if (p.description.length > 120) {
      return `${n}: description over 120.`;
    }
    if (p.type === 'object') {
      if (pre) {
        return `${n}: no object in object.`;
      }
      if (Object.values(p.properties).some((q) => q.type === 'string' && q.ref)) {
        return `${n}: no ref in object.`;
      }
      const e = propsError(p.properties, p.required, `${n}.`);
      if (e) {
        return e;
      }
    }
  }
  const lost = required.find((k) => !Object.hasOwn(props, k));
  return lost ? `required ${pre}${lost}: no such input.` : null;
}

/** what is wrong with a command's inputs as written, or null */
export const schemaError = (s: Schema): string | null => propsError(s.properties, s.required, '');

function fieldsError(props: Props, required: string[], v: Values, pre: string): string | null {
  const extra = Object.keys(v).find((k) => !Object.hasOwn(props, k));
  if (extra) {
    return `no input ${pre}${extra}.`;
  }
  const lost = required.find((k) => v[k] === undefined || (typeof v[k] === 'string' && !v[k].trim()));
  if (lost) {
    return `need ${pre}${lost}.`;
  }
  for (const [k, p] of Object.entries(props)) {
    const x = v[k],
      n = pre + k;
    if (x === undefined) {
      continue;
    }
    if (p.type === 'string') {
      if (typeof x !== 'string') {
        return `${n}: want text.`;
      }
      if (p.enum && !p.enum.includes(x)) {
        return `${n}: one of ${p.enum.join(', ')}.`;
      }
      if (p.format) {
        try {
          toTime(x);
        } catch (e) {
          return `${n}: ${(e as Error).message}`;
        }
      }
    } else if (p.type === 'number' && typeof x !== 'number') {
      return `${n}: want number.`;
    } else if (p.type === 'boolean' && typeof x !== 'boolean') {
      return `${n}: want true or false.`;
    } else if (p.type === 'array' && !(Array.isArray(x) && x.every((y) => typeof y === 'string'))) {
      return `${n}: want list of text.`;
    } else if (p.type === 'object') {
      if (!isObj(x)) {
        return `${n}: want object.`;
      }
      const e = fieldsError(p.properties, p.required, x, `${n}.`);
      if (e) {
        return e;
      }
    }
  }
  return null;
}

/** what is wrong with the inputs given to a command, or null */
export const valuesError = (s: Schema, v: unknown): string | null =>
  isObj(v) ? fieldsError(s.properties, s.required, v, '') : 'inputs: want object.';

/** when an event is, from its inputs */
export interface Span {
  start: number;
  end: number;
  allDay: boolean;
}

/** an event's start, end and allDay from start, end and allDay given; was: the event being changed, else a new one */
export function spanOf(v: { start?: string; end?: string; allDay?: boolean }, was?: Span): Span {
  const s = v.start,
    e = v.end;
  const allDay = v.allDay ?? (s !== undefined ? !s.includes('T') : !!was?.allDay);
  const at = s !== undefined ? toTime(s) : was?.start;
  if (at === undefined) {
    throw new Error('need start.');
  }
  const start = allDay ? dayStart(at) : at,
    long = was && allDay === was.allDay ? was.end - was.start : undefined; // as long as it was
  let end: number;
  if (e !== undefined) {
    end = allDay ? dayEnd(toTime(e)) : toTime(e); // all-day: the end day is inclusive
  } else if (long !== undefined) {
    end = allDay ? addDays(start, Math.round(long / 864e5)) : start + long;
  } else {
    end = allDay ? addDays(start, 1) : start + 30 * 60e3;
  }
  if (end <= start) {
    throw new Error('ends before it starts.');
  }
  return { start, end, allDay };
}

/** a series' rule: Create Event's and Edit Series' input */
export const REPEAT = obj(
  {
    every: oneOf(['day', 'week', 'month', 'year'], 'how often'),
    interval: num('every 2 weeks: 2'),
    days: strs('week: the weekdays, like mon, thu'),
    monthDay: num('month: on this day'),
    nth: num('month: the nth weekday, 1 to 4, or -1 for the last'),
    nthDay: oneOf(MON_FIRST, 'month: the weekday for nth'),
    until: time('the last day, inclusive'),
    count: num('this many times'),
    skip: strs('dates left out, like 2027-02-16'),
    move: strs('a date at another time: its date > the new start, like 2027-02-16 > 2027-02-17T09:00'),
  },
  'makes it a series; leave out for one event',
  ['every'],
);

/** REPEAT's values as a series' rule: interval 1 unless given, until and skips that day's local midnight; s: the
 * first date, whose length a moved date keeps */
export function repeatOf(v: ValueOf<typeof REPEAT>, s?: Span): Repeat {
  const { every, interval = 1, days, monthDay, nth, nthDay, until, count, skip, move } = v;
  const day = (x: string) => dayStart(toTime(x.trim()));
  const whole = (n: number | undefined, lo: number, hi = Infinity) =>
    n === undefined || (Number.isInteger(n) && n >= lo && n <= hi);
  if (!whole(interval, 1)) {
    throw new Error('repeat.interval: 1 or more.');
  }
  if (!whole(count, 1)) {
    throw new Error('repeat.count: 1 or more.');
  }
  // an empty list too: Outlook and Google refuse a week with no day, and only once asked to make it
  if (days && !(days.length && days.every((d) => MON_FIRST.includes(d as Weekday)))) {
    throw new Error('repeat.days: mon, tue, wed, thu, fri, sat or sun.');
  }
  if (!whole(monthDay, 1, 31)) {
    throw new Error('repeat.monthDay: 1 to 31.');
  }
  if (nth !== undefined && ![1, 2, 3, 4, -1].includes(nth)) {
    throw new Error('repeat.nth: 1, 2, 3, 4 or -1.');
  }
  if (nth !== undefined && !nthDay) {
    throw new Error('need repeat.nthDay.');
  }
  // a field the rule has no use for refuses: dropped, the series would be made other than asked
  if (days && every !== 'week') {
    throw new Error('repeat.days: only with every week.');
  }
  if (monthDay !== undefined && every !== 'month') {
    throw new Error('repeat.monthDay: only with every month.');
  }
  if (nth !== undefined && every !== 'month') {
    throw new Error('repeat.nth: only with every month.');
  }
  if (nthDay && nth === undefined) {
    throw new Error('need repeat.nth.');
  }
  if (monthDay !== undefined && nth !== undefined) {
    throw new Error('repeat.monthDay or repeat.nth. not both.');
  }
  const moved = move?.map((m) => {
    const [date, to, more] = m.split('>');
    if (to === undefined || more !== undefined || !s) {
      throw new Error(`repeat.move? “${m}”.`);
    }
    const start = s.allDay ? day(to) : toTime(to.trim());
    return {
      date: day(date as string),
      start,
      end: s.allDay ? addDays(start, Math.round((s.end - s.start) / 864e5)) : start + s.end - s.start,
    };
  });
  return {
    every,
    interval,
    ...(days && { days: days as Weekday[] }),
    ...(monthDay !== undefined && { monthDay }),
    ...(nth !== undefined && { nth: { n: nth as 1 | 2 | 3 | 4 | -1, day: nthDay as Weekday } }),
    ...(until !== undefined && { until: dayStart(toTime(until)) }),
    ...(count !== undefined && { count }),
    ...(skip?.length && { skip: skip.map(day) }),
    ...(moved?.length && { move: moved }),
  };
}
