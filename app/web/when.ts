// Understands typed times: "8 am", "3 days", "2h", "tomorrow 2 pm 30 min", "mon 9:30", "aug 7", "next week",
// "9.12.", "2026-12-09", "the 9th", "all day", and ranges: "dec 9 - 11", "2-3pm", "dec 9 10:00 - dec 11 14:00".
// Returns a When or null. Also loaded by when.test.ts.
// Also the one home of day helpers: pure, so node-tested modules and DOM modules import the same ones.
import type { Weekday } from './api.ts';

export const DAYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = `(${MONTHS.join('|')})[a-z]*`;

const UNIT: Record<string, number> = {
  m: 60e3,
  min: 60e3,
  mins: 60e3,
  minute: 60e3,
  minutes: 60e3,
  h: 3600e3,
  hr: 3600e3,
  hrs: 3600e3,
  hour: 3600e3,
  hours: 3600e3,
  d: 864e5,
  day: 864e5,
  days: 864e5,
  w: 6048e5,
  wk: 6048e5,
  week: 6048e5,
  weeks: 6048e5,
  mo: 2592e6,
  month: 2592e6,
  months: 2592e6,
};

export interface When {
  /** the moment; for text naming only days, the first day at defaultHour */
  start: number;
  minutes: number | null;
  /** timed ranges and lengths: the end moment */
  end?: number;
  /** text naming days but no time of day: local midnight of the first day, local midnight after the last */
  days?: { from: number; to: number };
}

/** One side of a range, as typed. A bare number `n` is a day or an hour: the whole text decides. */
interface Point {
  y?: number;
  mo?: number;
  d?: number; // a date, maybe only its day
  wd?: number; // a weekday
  day?: number; // days from today: "today", "tomorrow", "next week"
  hour?: number;
  minute: number;
  mer?: string; // "am" or "pm", when typed
  n?: number;
}

/** midnight `n` days after `d`'s, built from date parts so daylight saving can't shift it */
const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** local midnight of t's day */
export const dayStart = (t: number) => plus(new Date(t), 0).getTime();
/** n local days on, same time of day: a DST night keeps whole days */
export const addDays = (t: number, n: number) => {
  const d = new Date(t);
  return d.setDate(d.getDate() + n);
};
/** local midnight after t's day */
export const dayEnd = (t: number) => addDays(dayStart(t), 1);
const pad = (n: number) => String(n).padStart(2, '0');
/** t's local day as "2026-11-23" */
export const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** a day key's local midnight */
export const keyDay = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
const year = (y: string) => (+y < 100 ? 2000 + +y : +y);
// a year after "dec 9": four digits, or two from 24 up, as no hour is that ("dec 9 23" is 11 pm)
const YR = '(?: (20\\d\\d|2[4-9]|[3-9]\\d))?';

function point(text: string, base: Date): Point | null {
  let s = ` ${text} `;
  const p: Point = { minute: 0 };
  const take = (re: RegExp) => {
    const m = s.match(re);
    if (m) {
      s = s.replace(m[0], ' ');
    }
    return m;
  };
  let m =
    take(/ (\d{1,2})(?:[:.]([0-5]\d))? ?(am|pm) /) ||
    take(/ (\d{1,2}):(\d{2}) /) || // any h:mm: "24:00" is midnight, unlike "24.00" below
    take(/ ([01]?\d|2[0-3])\.([0-5]\d) /); // "14.30", only a real time: not "24.12" or "9.75"
  if (m) {
    p.hour = (+m[1] % (m[3] ? 12 : 24)) + (m[3] === 'pm' ? 12 : 0);
    p.minute = +(m[2] || 0);
    p.mer = m[3];
  } else if (take(/ (noon|midday) /)) {
    p.hour = 12;
  } else if (take(/ midnight /)) {
    p.hour = 0;
  } else if (take(/ (tonight|evening) /)) {
    p.hour = 19;
    p.day = 0;
  } else if (take(/ morning /)) {
    p.hour = 8;
  }
  if (take(/ today /)) {
    p.day = 0;
  }
  if (take(/ tomorrow /)) {
    p.day = 1;
  }
  if (take(/ (next week) /)) {
    p.day = (8 - base.getDay()) % 7 || 7;
  }
  if (take(/ (this )?weekend /)) {
    p.day = (6 - base.getDay() + 7) % 7 || 7;
  }
  m = take(/ (?:next |on )?(sun|mon|tue|wed|thu|fri|sat)[a-z]* /);
  if (m) {
    p.wd = DAYS.indexOf(m[1] as Weekday);
  }
  // "9.12.", "9.12.26", "9.12.2026" (hh.mm with no trailing dot was a time above)
  m = take(/ (\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})? /);
  if (m) {
    p.d = +m[1];
    p.mo = +m[2] - 1;
    if (m[3]) {
      p.y = year(m[3]);
    }
  }
  // "9 dec", "9th of december" before "dec 9th", so "9 dec 10-12" is the 9th at 10
  m =
    take(new RegExp(` (\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MON}${YR} `)) ||
    take(new RegExp(` ${MON} (\\d{1,2})(?:st|nd|rd|th)?${YR} `));
  if (m) {
    const named = Number.isNaN(+m[1]); // "aug 7" or "7 aug"
    p.mo = MONTHS.indexOf(named ? m[1] : m[2]);
    p.d = +(named ? m[2] : m[1]);
    if (m[3]) {
      p.y = year(m[3]);
    }
  }
  m = take(/ (\d{1,2})(?:st|nd|rd|th|\.) /); // "the 9th", and Finnish "24." as in "24.-26.12."
  if (m) {
    p.d = +m[1];
  }
  m = p.hour == null ? take(/ (at )?(\d{1,2}) /) : null;
  if (m) {
    if (m[1]) {
      p.hour = +m[2]; // "fri at 10": a time
    } else {
      p.n = +m[2];
    }
  }
  return s.replace(/ (at|on|in|for|next|this|the)(?= )/g, '').trim() ? null : p; // null: words we don't understand
}

function parseWhen(text: unknown, now = new Date(), defaultHour = 8): When | null {
  let s = ` ${String(text || '')
    .toLowerCase()
    .replace(/,/g, ' ')
    .replace(/(\d{4})-(\d{1,2})-(\d{1,2})/g, '$3.$2.$1') // ISO dates read as d.m.yyyy, so their "-" isn't a range
    .replace(/\s+/g, ' ')
    .trim()} `;
  if (!s.trim()) {
    return null;
  }
  let minutes = null,
    rel = null;
  const take = (re: RegExp) => {
    const m = s.match(re);
    if (m) {
      s = s.replace(m[0], ' ');
    }
    return m;
  };

  // A length ("for 1 hour", or "30 min" next to a real time) is the event's duration.
  const DUR = '(\\d+(?:\\.\\d+)?) ?(m|min|mins|minute|minutes|h|hr|hrs|hour|hours)';
  let m = take(new RegExp(` for ${DUR} `));
  if (
    !m &&
    /(am|pm|\d:\d\d|\d\.\d\d(?! ?[mh])|noon|tomorrow|today|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/.test(
      s,
    )
  ) {
    m = take(new RegExp(` ${DUR} (?!(am|pm))`));
  }
  if (m) {
    minutes = Math.round((parseFloat(m[1]) * UNIT[m[2]]) / 60e3);
  }
  // Days after a date ("dec 9 3 days", "dec 9 for 3 days") are how long it lasts; alone ("3 days", "for 3 days")
  // they're from now, as is "in 3 days" anywhere.
  m = take(
    / (in |for )?(\d+(?:\.\d+)?) ?(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|week|weeks|mo|month|months) /,
  );
  if (m) {
    rel = parseFloat(m[2]) * UNIT[m[3]];
  }
  const dayLen = m && m[1] !== 'in ' && UNIT[m[3]] === 864e5 ? parseFloat(m[2]) : 0,
    allDay = !!take(/ (all ?day|whole day) /);

  // A range: two points around one separator.
  const sides = s.split(/ ?[-–—] ?| to | until /);
  if (sides.length > 2 || (sides.length === 2 && !sides.every((x) => x.trim()))) {
    return null;
  }
  const base = new Date(now);
  base.setSeconds(0, 0);
  const today = plus(base, 0);
  const pts = sides.map((x) => point(x, base));
  if (!pts.every((p) => p !== null)) {
    return null;
  }
  const [a, b = null] = pts;

  // A bare number is a day next to a date and no time ("dec 9 - 11", "9-11 dec"), or when every side names a
  // weekday ("wed 9", "wed 9 - fri 11"). Else it's an hour ("dec 9 10-12", "14-15", "fri 10-12").
  // A lone "9" could be either, so it isn't read.
  const hours = pts.some((p) => p.hour != null || (p.n != null && p.d != null));
  const dated = pts.some((p) => p.d != null || p.mo != null) || pts.every((p) => p.wd != null);
  for (const p of pts) {
    if (p.n == null) {
      continue;
    }
    if (!hours && dated) {
      p.d = p.n;
    } else if (b || p.d != null || p.day != null) {
      p.hour = p.n;
    } else {
      return null;
    }
  }
  if (b) {
    if (a.mo == null) {
      a.mo = b.mo; // "9-11 dec"
      a.y ??= b.y;
    } else if (a.y == null && b.y != null) {
      a.y = b.y - (a.mo > (b.mo ?? a.mo) ? 1 : 0); // "dec 1 - dec 2 2026", "dec 1 - jan 2 2027"
    }
    if (b.mer === 'pm' && !a.mer && a.hour != null && a.hour + 12 <= (b.hour ?? 0)) {
      a.hour += 12; // "2-3pm"
    }
  }

  // The day a point names, not before `ref`: "aug 7" is next year, "the 1st" next month, a weekday after ref.
  // ponytail: "fri - fri" is a week, as a weekday is never ref's own day; special-case it if anyone types it
  const dayOf = (p: Point, ref: Date) => {
    if (p.d != null) {
      const dt = new Date(p.y ?? ref.getFullYear(), p.mo ?? ref.getMonth(), p.d);
      if (p.y == null && dt < ref) {
        if (p.mo == null) {
          dt.setMonth(dt.getMonth() + 1);
        } else {
          dt.setFullYear(dt.getFullYear() + 1);
        }
      }
      return dt;
    }
    if (p.wd != null) {
      return plus(ref, (p.wd - ref.getDay() + 7) % 7 || 7);
    }
    return p.day == null ? null : plus(today, p.day);
  };

  const timed = pts.some((p) => p.hour != null);
  let from = dayOf(a, today);
  const len = from ? dayLen : 0;
  if (len) {
    rel = null;
  }
  if (!from && allDay) {
    from = today;
  }
  if (from && !timed && rel == null && minutes == null) {
    const start = new Date(from);
    start.setHours(defaultHour);
    const last = len ? plus(from, len - 1) : ((b && dayOf(b, from)) ?? from);
    if (last < from) {
      return null; // "dec 9 - 9.12.2025": a typed year can put the end first
    }
    return { start: start.getTime(), minutes, days: { from: from.getTime(), to: plus(last, 1).getTime() } };
  }

  let start = new Date(from ?? base);
  if (rel != null && !timed && !from) {
    start = new Date(base.getTime() + rel);
  } else {
    start.setHours(a.hour ?? defaultHour, a.minute, 0, 0);
    if (!from && start <= base) {
      start.setDate(start.getDate() + 1); // "8 am" means the next 8 am
    }
    if (rel != null) {
      start = new Date(start.getTime() + rel);
    }
  }
  let end: Date | null = null;
  if (b) {
    end = dayOf(b, plus(start, 0)) ?? new Date(start);
    end.setHours(b.hour ?? defaultHour, b.minute, 0, 0);
    if (end <= start && !b.mer && b.hour && b.hour < 12 && end.getTime() + 432e5 > start.getTime()) {
      end.setHours(b.hour + 12); // "9-5", "noon-1": the afternoon (never "midnight", hour 0)
    } else if (end <= start) {
      end.setDate(end.getDate() + 1); // "22-2" ends the next day
    }
  } else if (len) {
    end = new Date(start);
    end.setDate(end.getDate() + len);
  } else if (minutes != null) {
    end = new Date(start.getTime() + minutes * 60e3);
  }
  return end
    ? { start: start.getTime(), minutes: (end.getTime() - start.getTime()) / 60e3, end: end.getTime() }
    : { start: start.getTime(), minutes };
}

/** the local midnight nearest to t */
function snapDay(t: number): number {
  const d = new Date(t),
    a = plus(d, 0).getTime(),
    b = plus(d, 1).getTime();
  return t - a < b - t ? a : b;
}

export { parseWhen, snapDay };
