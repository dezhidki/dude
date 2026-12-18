// Google's side of the calendar: the Calendar API call, its event and its start/end as dude reads and writes
// them, a series' recurrence lines (RRULE, EXDATE), and its operations on events (google). Uses the calendar scope
// Thunderbird's Google sign-in already asks for.
import type { EventInput, Repeat, ShowAs, Weekday } from '../web/api.ts';
import {
  answered,
  type Cal,
  cancelled,
  DAYS,
  ewsWord,
  iso,
  localZone,
  midnight,
  type Nth,
  refused,
  repeatOk,
  seriesMade,
  whole,
} from './calshared.ts';
import { localDate, stamp } from './ics.ts';
import { type Acct, freshToken } from './oauth.ts';

// What Google Calendar's API answers (only the fields read here).
interface GTime {
  dateTime?: string;
  date?: string;
  timeZone?: string;
}

interface GAttendee {
  email?: string;
  displayName?: string;
  self?: boolean;
  responseStatus?: string;
}

interface GEvent {
  id: string;
  status?: string;
  summary?: string;
  location?: string;
  description?: string;
  organizer?: { displayName?: string; email?: string; self?: boolean };
  attendees?: GAttendee[];
  start?: GTime;
  end?: GTime;
  transparency?: string;
  recurringEventId?: string;
  recurrence?: string[];
  originalStartTime?: GTime;
}

interface GReply {
  id?: string;
  items?: GEvent[];
  error?: { message?: string; errors?: { reason?: string }[] };
}

const transp = (ev: { showAs?: ShowAs }) =>
  ev.showAs ? { transparency: ev.showAs === 'free' ? 'transparent' : 'opaque' } : {};

const GCAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

// Google's start/end: date-only for all-day, explicit nulls so a PATCH can switch between the two.
type GWhen = ({ date: string; dateTime: null } | { dateTime: string; date: null }) & { timeZone?: string };

export function gWhen(ev: Pick<EventInput, 'start' | 'end' | 'allDay'>, zone?: string): { start: GWhen; end: GWhen } {
  const f = (t: number): GWhen => ({
    ...(ev.allDay ? { date: localDate(t), dateTime: null } : { dateTime: iso(t), date: null }),
    ...(zone ? { timeZone: zone } : {}),
  });
  return { start: f(ev.start), end: f(ev.end) };
}

// Start, end and show-as as Google wants them, for a new event and for a change.
const gTimes = (ev: Pick<EventInput, 'start' | 'end' | 'allDay' | 'showAs'>, zone?: string) => ({
  ...gWhen(ev, zone),
  ...transp(ev),
});

const ical = (d: Weekday) => d.slice(0, 2).toUpperCase();

const FREQ: Record<Repeat['every'], string> = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' };

const ymd = (t: number) => localDate(t).replace(/-/g, '');

// local midnight after the day of t
const nextDay = (t: number) =>
  new Date(new Date(t).getFullYear(), new Date(t).getMonth(), new Date(t).getDate() + 1).getTime();

const hms = (t: number) => new Date(t).toTimeString().slice(0, 8).replace(/:/g, '');

// A series as Google's recurrence lines: the RRULE, then its skipped dates as EXDATE at the start's local time.
export function gRecurrence(r: Repeat, start: number, allDay: boolean, zone: string): string[] {
  if (!repeatOk(r)) {
    throw new Error('calendar: bad repeat. not saved.');
  }
  const d = new Date(start);
  const rule = [
    `FREQ=${FREQ[r.every]}`,
    `INTERVAL=${r.interval}`,
    ...(r.every === 'week' && r.days ? [`BYDAY=${r.days.map(ical).join(',')}`] : []), // none: the start's weekday
    ...(r.nth && (r.every === 'month' || r.every === 'year') ? [`BYDAY=${r.nth.n}${ical(r.nth.day)}`] : []),
    ...(r.every === 'year' ? [`BYMONTH=${d.getMonth() + 1}`] : []),
    ...(!r.nth && (r.every === 'month' || r.every === 'year') ? [`BYMONTHDAY=${r.monthDay ?? d.getDate()}`] : []),
    ...(r.until != null
      ? [`UNTIL=${allDay ? ymd(r.until) : stamp(nextDay(r.until) - 1000)}`]
      : r.count != null
        ? [`COUNT=${r.count}`]
        : []),
  ];
  const skip = r.skip ?? [];
  return [
    `RRULE:${rule.join(';')}`,
    ...(skip.length
      ? [
          allDay
            ? `EXDATE;VALUE=DATE:${skip.map(ymd).join(',')}`
            : `EXDATE;TZID=${zone}:${skip.map((t) => `${ymd(t)}T${hms(start)}`).join(',')}`,
        ]
      : []),
  ];
}

// An RRULE or EXDATE date as dude's day: a UTC time (…Z) on this computer's clock; a date, or a zone's time, as written.
const icalDay = (s: string) => {
  const [, y, mo, d, h, mi, sec, z] = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z?))?$/.exec(s) ?? [];
  return z ? midnight(Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec)) : new Date(+y, +mo - 1, +d).getTime();
};

const RRULE_KEYS = ['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'COUNT', 'UNTIL', 'WKST']; // BYMONTH, WKST: read past

// A Google series' recurrence lines as a rule. null: no rule, or one dude can't say.
export function parseRrule(lines: string[]): Repeat | null {
  const rules = lines.filter((l) => l.startsWith('RRULE:'));
  if (rules.length !== 1 || !lines.every((l) => l.startsWith('RRULE:') || /^EXDATE[;:]/.test(l))) {
    return null; // none, two, or RDATE and the like
  }
  const kv = new Map(
    rules[0]
      .slice(6)
      .split(';')
      .map((p) => p.split('=') as [string, string]),
  );
  const every = (Object.keys(FREQ) as Repeat['every'][]).find((k) => FREQ[k] === kv.get('FREQ'));
  if (!every || [...kv.keys()].some((k) => !RRULE_KEYS.includes(k)) || (kv.has('BYMONTH') && every !== 'year')) {
    return null;
  }
  const r: Repeat = { every, interval: Number(kv.get('INTERVAL') ?? 1) };
  const by = kv
    .get('BYDAY')
    ?.split(',')
    .map((s) => /^(-1|[1-4])?([A-Z]{2})$/.exec(s));
  if (by) {
    // weekly: plain weekdays; monthly or yearly: one "nth weekday"
    const days = by.map((m) => DAYS.find((d) => ical(d) === m?.[2]));
    if (every === 'week' && by.every((m) => m && !m[1]) && days.every(Boolean)) {
      r.days = days as Weekday[];
    } else if ((every === 'month' || every === 'year') && by.length === 1 && by[0]?.[1] && days[0]) {
      r.nth = { n: +by[0][1] as Nth, day: days[0] };
    } else {
      return null;
    }
  }
  const monthDay = kv.get('BYMONTHDAY');
  if (monthDay) {
    if (by || every === 'day' || every === 'week') {
      return null;
    }
    r.monthDay = Number(monthDay);
  }
  const until = kv.get('UNTIL'),
    count = kv.get('COUNT');
  if (until) {
    r.until = icalDay(until);
  } else if (count) {
    r.count = Number(count);
  }
  const skip = lines.filter((l) => l.startsWith('EXDATE')).flatMap((l) => l.slice(l.lastIndexOf(':') + 1).split(','));
  if (skip.length) {
    r.skip = skip.map(icalDay);
  }
  // a number that didn't read
  return [r.interval, r.monthDay, r.until, r.count, ...(r.skip ?? [])].every(whole) ? r : null;
}

// Every Google calendar call. soft: a refusal other than the sign-in's is null (the event isn't there). A delete of
// an event already gone (410) is done; any other call on one throws. The sign-in is refused by a 401, or a 403 for a
// token without the calendar's scope; any other 403 (a change only the organiser may make, a rate limit) is the
// calendar's own no.
async function gfetch(acct: Acct, url: string, opts: RequestInit = {}, soft = false): Promise<unknown> {
  const r = await fetch(url, {
    ...opts,
    headers: { Authorization: `Bearer ${await freshToken(acct)}`, 'Content-Type': 'application/json' },
  });
  const j = (await r.json().catch(() => ({}))) as GReply; // a 204 has no body: {}
  if (r.status === 401 || (r.status === 403 && j.error?.errors?.some((e) => e.reason === 'insufficientPermissions'))) {
    throw refused('calendar sign-in refused');
  }
  if (!r.ok && soft) {
    return null;
  }
  if (!r.ok && !(r.status === 410 && opts.method === 'DELETE')) {
    throw new Error(`calendar: ${j.error?.message || r.status}`);
  }
  return j;
}

// Google's answers as the invitation's (ICS) words, and back
const G_STATUS: Record<string, string> = {
  accepted: 'ACCEPTED',
  tentative: 'TENTATIVE',
  declined: 'DECLINED',
  needsAction: 'NEEDS-ACTION',
};

const G_ANSWER = Object.fromEntries(Object.entries(G_STATUS).map(([g, s]) => [s, g]));

// What dude shows of a Google event: an all-day date is its local midnight; anything not free is busy.
const gShown = (e: GEvent) => {
  const at = (t?: GTime) => Date.parse(t ? t.dateTime || `${t.date}T00:00:00` : '0'); // no time: '0' reads as 2000-01-01
  return {
    title: e.summary || '(no title)',
    where: e.location || '',
    allDay: !!e.start?.date,
    showAs: (e.transparency === 'transparent' ? 'free' : 'busy') as ShowAs,
    start: at(e.start),
    end: at(e.end),
  };
};

// Each moved date of a series, set to its new time. One day per request, so a busy calendar can't hide a date;
// every date is found before anything changes. id: the series.
async function gMoves(
  acct: Acct,
  seriesId: string,
  moves: NonNullable<Repeat['move']>,
  allDay: boolean,
): Promise<void> {
  const found: [string, (typeof moves)[number]][] = [];
  for (const m of moves) {
    const from = midnight(m.date);
    const j = (await gfetch(
      acct,
      `${GCAL}/${encodeURIComponent(seriesId)}/instances?timeMin=${encodeURIComponent(iso(from))}&timeMax=${encodeURIComponent(iso(nextDay(m.date)))}`,
    )) as GReply;
    const hit = (j.items ?? []).find((e) => {
      const o = e.originalStartTime;
      return o && (o.date ?? localDate(Date.parse(o.dateTime as string))) === localDate(m.date);
    });
    if (!hit) {
      throw new Error(`calendar: series has no ${localDate(m.date)}.`);
    }
    found.push([hit.id, m]);
  }
  for (const [id, m] of found) {
    await gfetch(acct, `${GCAL}/${encodeURIComponent(id)}?sendUpdates=all`, {
      method: 'PATCH',
      body: JSON.stringify(gWhen({ start: m.start, end: m.end, allDay })),
    });
  }
}

// The series a Google occurrence belongs to (an event that isn't one: itself).
async function gSeries(acct: Acct, id: string): Promise<GEvent> {
  const e = (await gfetch(acct, `${GCAL}/${encodeURIComponent(id)}`)) as GEvent;
  return e.recurringEventId ? ((await gfetch(acct, `${GCAL}/${encodeURIComponent(e.recurringEventId)}`)) as GEvent) : e;
}

// ---------- Google's operations on events: calendar.ts calls them through `google` ----------
export const google: Cal = {
  // Events between two times, oldest first.
  async events(acct, from, to) {
    const q = new URLSearchParams({
      timeMin: iso(from),
      timeMax: iso(to),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
    });
    const j = (await gfetch(acct, `${GCAL}?${q}`)) as GReply;
    return (j.items || [])
      .filter((e) => e.status !== 'cancelled')
      .map((e) => ({
        id: e.id,
        ...gShown(e),
        organizer: (e.organizer && (e.organizer.displayName || e.organizer.email)) || '',
        server: true,
        ...(e.recurringEventId ? { series: e.recurringEventId } : {}),
        isMeeting: (e.attendees || []).length > 0 || !!(e.organizer && !e.organizer.self), // someone else's: theirs, guests or none
        isOrganizer: !e.organizer || !!e.organizer.self,
        response: (() => {
          const me = (e.attendees || []).find((a) => a.self);
          return me ? ewsWord(G_STATUS[me.responseStatus as string]) : 'Organizer';
        })(),
      }));
  },

  async create(acct, ev) {
    const rep = ev.repeat,
      zone = localZone();
    const j = (await gfetch(acct, `${GCAL}?sendUpdates=all`, {
      method: 'POST',
      body: JSON.stringify({
        summary: ev.title,
        location: ev.where || undefined,
        description: ev.notes || undefined,
        ...gTimes(ev, rep && zone),
        ...(rep ? { recurrence: gRecurrence(rep, ev.start, !!ev.allDay, zone) } : {}),
        attendees: ev.guests.map((email) => ({ email })),
      }),
    })) as GReply;
    const id = j.id as string;
    if (rep?.move?.length) {
      await gMoves(acct, id, rep.move, !!ev.allDay).catch(seriesMade);
    }
    return rep ? { id, series: id } : { id };
  },

  // Google has no meeting request items: an invitation there is answered by its event
  async meeting() {
    throw new Error('CAL_NOT_CONNECTED');
  },

  async respond(acct, inv, word) {
    const j = (await gfetch(
      acct,
      inv.gid
        ? `${GCAL}/${encodeURIComponent(inv.gid)}`
        : `${GCAL}?iCalUID=${encodeURIComponent(inv.uid as string)}&showDeleted=true`, // a cancelled one too
      {},
      true,
    )) as (GReply & GEvent) | null;
    const found = inv.gid ? (j ? [j] : []) : j?.items || [],
      ev = found.find((e) => e.status !== 'cancelled');
    if (found.length && !ev) {
      throw cancelled();
    }
    if (!ev) {
      return null;
    }
    const me = String(acct.email).toLowerCase(),
      mine = (a: GAttendee) => a.self || String(a.email).toLowerCase() === me;
    const attendees = (ev.attendees || []).map((a): GAttendee => (mine(a) ? { ...a, responseStatus: word[0] } : a));
    if (!attendees.some(mine)) {
      attendees.push({ email: acct.email, responseStatus: word[0] });
    }
    await answered(
      gfetch(acct, `${GCAL}/${encodeURIComponent(ev.id)}?sendUpdates=all`, {
        method: 'PATCH',
        body: JSON.stringify({ attendees }),
      }),
    );
    return { ok: true };
  },

  // no address book here
  async people() {
    return [];
  },

  async detail(acct, id, series) {
    const e = series ? await gSeries(acct, id) : ((await gfetch(acct, `${GCAL}/${encodeURIComponent(id)}`)) as GEvent);
    return {
      notes: e.description || '',
      organizer: e.organizer ? { name: e.organizer.displayName || '', email: e.organizer.email || '' } : null,
      attendees: (e.attendees || []).map((a) => ({
        name: a.displayName || '',
        email: a.email || '',
        status: G_STATUS[a.responseStatus as string] || '',
      })),
      ...(series ? { series: { ...gShown(e), repeat: parseRrule(e.recurrence ?? []) } } : {}),
    };
  },

  async update(acct, id, ev, { rep, at, guests }, series) {
    const keep = new Map((ev.attendees || []).map((a) => [String(a.email).toLowerCase(), a]));
    const gid = series ? (await gSeries(acct, id)).id : id,
      zone = localZone();
    await gfetch(acct, `${GCAL}/${encodeURIComponent(gid)}?sendUpdates=all`, {
      method: 'PATCH',
      body: JSON.stringify({
        summary: ev.title,
        ...(ev.where === undefined ? {} : { location: ev.where }),
        ...(ev.notes === undefined ? {} : { description: ev.notes }), // undefined: never loaded, leave it
        ...(at ? gTimes(at, rep && zone) : transp(ev)),
        ...(rep && at ? { recurrence: gRecurrence(rep, at.start, !!at.allDay, zone) } : {}),
        ...(ev.guests
          ? {
              attendees: guests.map((g) => {
                const a = keep.get(g.toLowerCase());
                return a
                  ? {
                      email: a.email,
                      responseStatus: G_ANSWER[a.status] || 'needsAction',
                    }
                  : { email: g };
              }),
            }
          : {}),
      }),
    });
    if (rep?.move?.length && at) {
      await gMoves(acct, gid, rep.move, !!at.allDay);
    }
    return { ok: true };
  },

  async remove(acct, id, series) {
    const gid = series ? (await gSeries(acct, id)).id : id;
    await gfetch(acct, `${GCAL}/${encodeURIComponent(gid)}?sendUpdates=all`, { method: 'DELETE' });
    return { ok: true };
  },
};
