// What a command takes when it runs directly (a plan step): a small JSON-schema subset, and its checks.
// Pure, no DOM: the tests load it under node.

import type { Repeat, Weekday } from './api.ts';
import { dayKey } from './todos.ts';

/** what a `ref` input names: one of the things the view shows */
export type Kind = 'mail' | 'message' | 'event' | 'todo';
/** one input. `ref` is dude's own keyword: phase 3 maps its short ids by it */
export interface Input {
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  description: string;
  enum?: string[];
  format?: 'date-time';
  ref?: Kind;
  items?: { type: 'string' };
  properties?: Record<string, Input>;
  required?: string[];
}
export interface Schema {
  type: 'object';
  properties: Record<string, Input>;
  required: string[];
}
export type Values = Record<string, unknown>;

export const str = (description: string): Input => ({ type: 'string', description });
export const num = (description: string): Input => ({ type: 'number', description });
export const bool = (description: string): Input => ({ type: 'boolean', description });
export const time = (description: string): Input => ({ type: 'string', format: 'date-time', description });
export const oneOf = (values: string[], description: string): Input => ({ type: 'string', enum: values, description });
export const strs = (description: string): Input => ({ type: 'array', items: { type: 'string' }, description });
export const ref = (kind: Kind, description: string): Input => ({ type: 'string', ref: kind, description });
/** one level only: no object inside it */
export const obj = (properties: Record<string, Input>, description: string, required: string[] = []): Input => ({
  type: 'object',
  properties,
  required,
  description,
});
export const schema = (properties: Record<string, Input>, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  required,
});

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

const KEYS = new Set(['type', 'description', 'enum', 'format', 'ref', 'items', 'properties', 'required']);
const isObj = (x: unknown): x is Values => typeof x === 'object' && x !== null && !Array.isArray(x);

function propsError(props: Record<string, Input>, required: string[], pre: string): string | null {
  for (const [k, p] of Object.entries(props)) {
    const n = pre + k,
      bad = Object.keys(p).find((x) => !KEYS.has(x));
    if (bad) {
      return `${n}: unknown key ${bad}.`;
    }
    if (!p.description) {
      return `${n}: need description.`;
    }
    if (p.description.includes('\n')) {
      return `${n}: description on one line.`;
    }
    if (p.description.length > 120) {
      return `${n}: description over 120.`;
    }
    if (p.type !== 'string' && (p.enum || p.format || p.ref)) {
      return `${n}: enum, format and ref only on string.`;
    }
    if (p.format && p.format !== 'date-time') {
      return `${n}: format only date-time.`;
    }
    if (p.type === 'array' && p.items?.type !== 'string') {
      return `${n}: array needs items {type: string}.`;
    }
    if (p.type === 'object') {
      if (pre) {
        return `${n}: no object in object.`;
      }
      if (!p.properties) {
        return `${n}: object needs properties.`;
      }
      const e = propsError(p.properties, p.required ?? [], `${n}.`);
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

function fieldsError(props: Record<string, Input>, required: string[], v: Values, pre: string): string | null {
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
      const e = fieldsError(p.properties ?? {}, p.required ?? [], x, `${n}.`);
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
interface Span {
  start: number;
  end: number;
  allDay: boolean;
}

// copies of core.ts's dayStart and week.tsx's addDays: inputs.ts must load under node, without the DOM
const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
/** n local days on: a DST night keeps whole days */
const addDays = (t: number, n: number) => {
  const d = new Date(t);
  return d.setDate(d.getDate() + n);
};

/** an event's start, end and allDay from start, end and allDay given; was: the event being changed, else a new one */
export function spanOf(v: Values, was?: Span): Span {
  const s = v.start as string | undefined,
    e = v.end as string | undefined;
  const allDay = (v.allDay as boolean | undefined) ?? (s !== undefined ? !s.includes('T') : !!was?.allDay);
  const at = s !== undefined ? toTime(s) : was?.start;
  if (at === undefined) {
    throw new Error('need start.');
  }
  const start = allDay ? midnight(at) : at,
    long = was && allDay === was.allDay ? was.end - was.start : undefined; // as long as it was
  let end: number;
  if (e !== undefined) {
    end = allDay ? addDays(midnight(toTime(e)), 1) : toTime(e); // all-day: the end day is inclusive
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

const WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** a series' rule: Create Event's and Edit Series' input. Yearly stays the form's own: everyText can't say it */
export const REPEAT = obj(
  {
    every: oneOf(['day', 'week', 'month'], 'how often'),
    interval: num('every 2 weeks: 2'),
    days: strs('week: the weekdays, like mon, thu'),
    monthDay: num('month: on this day'),
    nth: num('month: the nth weekday, 1 to 4, or -1 for the last'),
    nthDay: oneOf(WEEK, 'month: the weekday for nth'),
    until: time('the last day, inclusive'),
    count: num('this many times'),
  },
  'makes it a series; leave out for one event',
  ['every'],
);

/** REPEAT's values as a series' rule: interval 1 unless given, until that day's local midnight */
export function repeatOf(v: Values): Repeat {
  const {
    every,
    interval = 1,
    days,
    monthDay,
    nth,
    nthDay,
    until,
    count,
  } = v as {
    every: Repeat['every'];
    interval?: number;
    days?: string[];
    monthDay?: number;
    nth?: number;
    nthDay?: Weekday;
    until?: string;
    count?: number;
  };
  const whole = (n: number | undefined, lo: number, hi = Infinity) =>
    n === undefined || (Number.isInteger(n) && n >= lo && n <= hi);
  if (!whole(interval, 1)) {
    throw new Error('repeat.interval: 1 or more.');
  }
  if (!whole(count, 1)) {
    throw new Error('repeat.count: 1 or more.');
  }
  // an empty list too: Outlook and Google refuse a week with no day, and only once asked to make it
  if (days && !(days.length && days.every((d) => WEEK.includes(d as Weekday)))) {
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
  return {
    every,
    interval,
    ...(days && { days: days as Weekday[] }),
    ...(monthDay !== undefined && { monthDay }),
    ...(nth !== undefined && { nth: { n: nth as 1 | 2 | 3 | 4 | -1, day: nthDay as Weekday } }),
    ...(until !== undefined && { until: midnight(toTime(until)) }),
    ...(count !== undefined && { count }),
  };
}
