// Repeating events: reads "every tue 13.30 from jan 1 until feb 2" into a series, lists its dates, writes it back as text.
// Only an event's when reads this (remind, send later and the rest still go through parseWhen alone). Also loaded by repeat.test.ts.
import type { Repeat, Weekday } from './api.ts';
import { parseWhen } from './when.ts';

/** a series: its first occurrence plus its rule */
export interface Series {
  start: number;
  end: number;
  allDay: boolean;
  repeat: Repeat;
}

const DAYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MON_FIRST: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const FULL = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NTH: Record<string, 1 | 2 | 3 | 4 | -1> = { first: 1, second: 2, third: 3, fourth: 4, last: -1 };
const WEEKDAYS = 'mon,tue,wed,thu,fri';

const dayOf = (t: string): Weekday | null => {
  const i = DAYS.indexOf(t as Weekday);
  return i >= 0 ? DAYS[i] : FULL.includes(t) ? DAYS[FULL.indexOf(t)] : null;
};
const midnight = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const sorted = (days: Weekday[]) => MON_FIRST.filter((d) => days.includes(d));

/** true when the text starts with the word "every" */
export function isEvery(text: string): boolean {
  return /^\s*every(\s|$)/i.test(text);
}

/** the date (1..31) of the n-th `day` of a month, n = -1 for the last; may be past the month's end for a 5th */
function nthDate(y: number, mo: number, n: number, day: Weekday): number {
  const wd = DAYS.indexOf(day);
  if (n > 0) {
    return 1 + ((wd - new Date(y, mo, 1).getDay() + 7) % 7) + (n - 1) * 7;
  }
  const last = new Date(y, mo + 1, 0);
  return last.getDate() - ((last.getDay() - wd + 7) % 7);
}

/**
 * The series' dates, in order, up to `max`. Steps by local date parts, never by adding milliseconds, so 13:30
 * stays 13:30 across a clock change. Dates before the first one are left out; `count` counts the rule's dates
 * before `skip` and `move` are applied. A month without the day (the 31st, Feb 29) is left out as RFC 5545 and
 * Google have it; lastDay: on that month's last day, as Exchange (Outlook) has it.
 */
export function occurrences(s: Series, max = 1000, lastDay = false): { start: number; end: number }[] {
  const r = s.repeat;
  if (!(r.interval >= 1)) {
    return []; // a step of 0 would never end
  }
  const a = new Date(s.start);
  const [ay, am, ad] = [a.getFullYear(), a.getMonth(), a.getDate()];
  const anchor = new Date(ay, am, ad).getTime();
  const span = s.allDay ? Math.round((s.end - s.start) / 864e5) : s.end - s.start;
  const limit = Math.min(max, r.count ?? Infinity);
  const dates: number[] = [];
  let over = false;
  const add = (d: Date) => {
    const t = d.getTime();
    if (r.until != null && t > r.until) {
      over = true;
    } else if (t >= anchor && dates.length < limit) {
      dates.push(t);
    }
  };
  // one pass per period; 5000 periods bound a rule that never matches (a 32nd)
  const monthDay = r.monthDay ?? ad;
  const mon0 = ad - ((a.getDay() + 6) % 7);
  const wanted = sorted(r.days?.length ? r.days : [DAYS[a.getDay()]]).map((d) => MON_FIRST.indexOf(d));
  for (let k = 0; k < 5000 && dates.length < limit && !over; k += r.interval) {
    if (r.every === 'day') {
      add(new Date(ay, am, ad + k));
    } else if (r.every === 'week') {
      for (const i of wanted) {
        add(new Date(ay, am, mon0 + k * 7 + i));
      }
    } else {
      const [y, mo] = r.every === 'year' ? [ay + k, am] : [ay, am + k];
      const first = new Date(y, mo, 1);
      const len = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      const d = r.nth
        ? nthDate(first.getFullYear(), first.getMonth(), r.nth.n, r.nth.day)
        : lastDay
          ? Math.min(monthDay, len)
          : monthDay;
      const dt = new Date(first.getFullYear(), first.getMonth(), d);
      if (dt.getMonth() === first.getMonth()) {
        add(dt); // a month without that day is left out
      }
    }
  }
  const skip = new Set((r.skip ?? []).map(midnight));
  const out = dates
    .filter((t) => !skip.has(t))
    .map((t) => {
      const m = r.move?.find((x) => midnight(x.date) === t);
      if (m) {
        return { start: m.start, end: m.end };
      }
      const d = new Date(t);
      if (s.allDay) {
        return { start: t, end: new Date(d.getFullYear(), d.getMonth(), d.getDate() + span).getTime() };
      }
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), a.getHours(), a.getMinutes()).getTime();
      return { start, end: start + span };
    });
  return out.sort((x, y) => x.start - y.start).slice(0, max);
}

/** the first skip or move date that isn't one of the rule's dates, or null */
export function strayDate(s: Series): number | null {
  const { skip = [], move = [], ...rule } = s.repeat;
  const asked = [...skip, ...move.map((m) => m.date)];
  if (!asked.length) {
    return null;
  }
  const have = new Set(occurrences({ ...s, repeat: rule }, Infinity).map((o) => midnight(o.start)));
  return asked.find((t) => !have.has(midnight(t))) ?? null;
}

const ORD = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]}`;

/** "every …" with its rule, as written both in when and under it */
function ruleText(r: Repeat): string {
  const days = r.days?.length ? sorted(r.days) : null;
  const unit = r.interval > 1 ? `${r.interval} ${r.every}s` : r.every;
  let text = unit;
  if (r.every === 'week' && days) {
    if (r.interval === 1) {
      text = days.join() === WEEKDAYS ? 'weekday' : days.join(', ');
    } else {
      text += ` on ${days.join(', ')}`;
    }
  } else if (r.nth) {
    text += ` on the ${r.nth.n < 0 ? 'last' : ORD(r.nth.n)} ${r.nth.day}`;
  } else if (r.monthDay != null) {
    text += ` on the ${ORD(r.monthDay)}`;
  }
  return `every ${text}`;
}

const hmm = (t: number, sep: string) => {
  const d = new Date(t);
  return `${d.getHours()}${sep}${String(d.getMinutes()).padStart(2, '0')}`;
};
const dateText = (t: number, withYear: boolean) => {
  const d = new Date(t);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${withYear ? ` ${d.getFullYear()}` : ''}`;
};

/** the series as "every …" text for when; null when "every …" can't say it */
export function everyText(s: Series): string | null {
  const r = s.repeat;
  const long = s.allDay ? Math.round((s.end - s.start) / 864e5) !== 1 : s.end - s.start >= 864e5;
  if (r.every === 'year' || r.skip?.length || r.move?.length || long) {
    return null;
  }
  const time = s.allDay ? 'all day' : `${hmm(s.start, '.')}-${hmm(s.end, '.')}`;
  let text = `${ruleText(r)} ${time} from ${dateText(s.start, true)}`;
  if (r.until != null) {
    text += ` until ${dateText(r.until, true)}`;
  }
  return r.count != null ? `${text} ${r.count} ${r.count === 1 ? 'time' : 'times'}` : text;
}

/** one time as text for when, which parseWhen reads back: "jan 5 2027 13.30-14.30", "jan 5 2027 all day" */
export function whenText(s: Omit<Series, 'repeat'>): string {
  const from = dateText(s.start, true),
    to = dateText(s.allDay ? s.end - 1 : s.end, true); // all day: end is the midnight after the last day
  if (s.allDay) {
    return to === from ? `${from} all day` : `${from} - ${to}`;
  }
  const [a, b] = [hmm(s.start, '.'), hmm(s.end, '.')];
  return to === from ? `${from} ${a}-${b}` : `${from} ${a} - ${to} ${b}`;
}

/** the line under when; lastDay as occurrences() */
export function seriesLine(s: Series, now = new Date(), lastDay = false): string {
  const open = s.repeat.until == null && s.repeat.count == null;
  const dates = occurrences(s, open ? 1 : Infinity, lastDay); // no end: only the first is shown; an end: all, to count them
  const first = s.start;
  const last = dates.length ? dates[dates.length - 1].start : first;
  const shown = open ? [first] : [first, last];
  const y = shown.some((t) => new Date(t).getFullYear() !== now.getFullYear());
  const time = s.allDay ? 'all day' : `${hmm(s.start, ':')}–${hmm(s.end, ':')}`;
  const head = `${ruleText(s.repeat)} ${time}`;
  if (open) {
    return `${head}. from ${dateText(first, y)}. no end.`;
  }
  const range = dates.length > 1 ? `${dateText(first, y)} – ${dateText(last, y)}` : dateText(first, y);
  return `${head}, ${range}. ${dates.length} ${dates.length === 1 ? 'time' : 'times'}.`;
}

// words and marks a time may hold; parseWhen reads the rest
const TIME_WORDS =
  /(?<![a-z])(am|pm|noon|midday|midnight|all day|allday|whole day|for|at|to|h|hr|hrs|hour|hours|m|min|mins|minute|minutes)(?![a-z])/g;

/** a series from "every …" text, or null: not "every …", or not understood, or no date fits */
export function parseEvery(text: string, now = new Date()): Series | null {
  let s = text.toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  if (!isEvery(s) || s === 'every') {
    return null;
  }
  s = s.slice(6);
  const wholeDays = (txt: string, base: Date) => parseWhen(txt, base)?.days ?? null;
  const rule: Repeat = { every: 'day', interval: 1 };

  const times = s.match(/^(.*?) ?(\d+) times?$/);
  if (times) {
    rule.count = +times[2];
    s = times[1];
    if (rule.count < 1) {
      return null;
    }
  }
  // the last until / to / - whose right side is whole days
  let untilText = '';
  for (const m of [...s.matchAll(/ (until|to|-|–) /g)].reverse()) {
    if (wholeDays(s.slice(m.index + m[0].length), now)) {
      untilText = s.slice(m.index + m[0].length);
      s = s.slice(0, m.index);
      break;
    }
  }
  let fromDay = midnight(now.getTime());
  const from = s.match(/^(.*) from (.+)$/);
  const f = from && wholeDays(from[2], now);
  if (from && f) {
    fromDay = f.from;
    s = from[1];
  }

  // the rule
  const t = s.split(' ');
  const days = (): Weekday[] | null => {
    const got: Weekday[] = [];
    while (t.length && (t[0] === 'and' || dayOf(t[0]))) {
      const d = dayOf(t.shift() as string);
      if (d) {
        got.push(d);
      }
    }
    return got.length ? sorted(got) : null;
  };
  const n = /^\d+$/.test(t[0]) ? +(t.shift() as string) : null;
  const word = t[0] && dayOf(t[0]) == null ? (t.shift() as string).replace(/s$/, '') : '';
  if (n === 0 || (n != null && !word)) {
    return null;
  }
  rule.interval = n ?? 1;
  if (word === 'day') {
    rule.every = 'day';
  } else if (word === 'weekday' && n == null) {
    rule.every = 'week';
    rule.days = sorted(WEEKDAYS.split(',') as Weekday[]);
  } else if (word === 'week') {
    rule.every = 'week';
    if (t[0] === 'on') {
      t.shift();
      rule.days = days() ?? undefined;
      if (!rule.days) {
        return null;
      }
    }
  } else if (word === 'month') {
    rule.every = 'month';
    if (t[0] === 'on') {
      t.shift();
      if (t.at(0) === 'the') {
        t.shift();
      }
      const o = t.shift() ?? '';
      const day = t[0] ? dayOf(t[0]) : null;
      const num = /^(\d{1,2})(st|nd|rd|th)$/.exec(o)?.[1];
      if (day) {
        t.shift();
        const k = num ? +num : NTH[o];
        if (k !== -1 && !(k >= 1 && k <= 4)) {
          return null;
        }
        rule.nth = { n: k as 1 | 2 | 3 | 4 | -1, day };
      } else if (num && +num >= 1 && +num <= 31) {
        rule.monthDay = +num;
      } else {
        return null;
      }
    }
  } else if (!word && n == null && dayOf(t[0] ?? '')) {
    rule.every = 'week';
    rule.days = days() as Weekday[];
  } else {
    return null;
  }

  // the time: whole days, or a time of day with its length
  const rest = t.join(' ');
  if (rest.replace(TIME_WORDS, '').replace(/[\d.:\-–\s]/g, '')) {
    return null;
  }
  const w = rest ? parseWhen(rest, now) : null;
  if (rest && !w) {
    return null;
  }
  const allDay = !w || !!w.days;
  const day0 = new Date(fromDay);
  const [y, mo, d] = [day0.getFullYear(), day0.getMonth(), day0.getDate()];
  let start = fromDay;
  let end = new Date(y, mo, d + (w?.days ? Math.round((w.days.to - w.days.from) / 864e5) : 1)).getTime();
  if (w && !w.days) {
    const clock = new Date(w.start);
    start = new Date(y, mo, d, clock.getHours(), clock.getMinutes()).getTime();
    end = start + (w.end != null ? w.end - w.start : (w.minutes ?? 30) * 60e3);
  }
  const { count: _count, ...shape } = rule;
  const draft: Series = { start, end, allDay, repeat: { ...shape, interval: 1 } };
  const firstDate = occurrences(draft, 1)[0];
  if (!firstDate) {
    return null;
  }
  if (untilText) {
    const u = wholeDays(untilText, new Date(fromDay));
    if (!u || u.from < midnight(firstDate.start)) {
      return null;
    }
    rule.until = u.from;
  }
  return { start: firstDate.start, end: firstDate.end, allDay, repeat: rule };
}
