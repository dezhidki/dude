// Your real calendar. Microsoft 365: Exchange Web Services with Thunderbird's own client and its EWS
// scope (a separate "connect calendar" sign-in). Google: Calendar API with the calendar scope that
// Thunderbird's Google sign-in already asks for.
import fs from 'node:fs';
import path from 'node:path';
import type {
  Answer,
  CalDetail,
  CalEvent,
  EventInput,
  Guest,
  Invite,
  Ok,
  Person,
  Repeat,
  ShowAs,
  Weekday,
} from '../web/api.ts';
import { localDate, stamp } from './ics.ts';
import { type Acct, freshToken, type Login } from './oauth.ts';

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
  error?: { message?: string };
}

// Show-as in EWS words, read back by inverting.
const SHOW: Record<ShowAs, string> = {
  free: 'Free',
  maybe: 'Tentative',
  busy: 'Busy',
  away: 'OOF',
  elsewhere: 'WorkingElsewhere',
};
const showOf = (s: string) => (Object.keys(SHOW) as ShowAs[]).find((k) => SHOW[k] === s);
const transp = (ev: { showAs?: ShowAs }) =>
  ev.showAs ? { transparency: ev.showAs === 'free' ? 'transparent' : 'opaque' } : {};

const EWS = 'https://outlook.office365.com/EWS/Exchange.asmx';
const GCAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

const x = (s: string | null | undefined) =>
  String(s == null ? '' : s).replace(
    /[<>&'"]/g,
    (c) => (({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }) as Record<string, string>)[c],
  );

const unx = (s: string | undefined) =>
  String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/\r/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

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

const offsetAt = (t: number) => -new Date(t).getTimezoneOffset(); // minutes east of UTC
const bias = (off: number) => (off ? `${off > 0 ? '-' : ''}PT${Math.abs(off)}M` : 'PT0M');
const zoneXml = (el: string, name: string, periods: string, group: string) =>
  `<t:${el} Id="dude/${name}" Name="${name}"><t:Periods>${periods}</t:Periods><t:TransitionsGroups><t:TransitionsGroup Id="0">${group}</t:TransitionsGroup></t:TransitionsGroups><t:Transitions><t:Transition><t:To Kind="Group">0</t:To></t:Transition></t:Transitions></t:${el}>`;

// All-day EWS items carry a fixed-offset zone (this computer's offset on that date), so midnight lands on the right day.
export function ewsZone(el: 'StartTimeZone' | 'EndTimeZone', t: number): string {
  const off = offsetAt(t);
  const hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0'),
    mm = String(Math.abs(off) % 60).padStart(2, '0');
  const N = `UTC${off < 0 ? '-' : '+'}${hh}:${mm}`;
  return zoneXml(
    el,
    N,
    `<t:Period Bias="${bias(off)}" Name="Standard" Id="dude/${N}/std"/>`,
    `<t:Transition><t:To Kind="Period">dude/${N}/std</t:To></t:Transition>`,
  );
}

const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// A series' zone with its clock changes, so 13:30 stays 13:30 on both sides of them: each change in the
// start's year, as "the nth (or last) weekday of a month, at this local time".
// ponytail: rules read from this computer's offsets in the start's year; zones whose changes aren't "nth weekday" (Morocco, Iran) come out wrong. An IANA→Windows id map if anyone there uses dude.
export function ewsZoneRules(el: 'StartTimeZone' | 'EndTimeZone', t: number): string {
  const y = new Date(t).getFullYear();
  const changes: { at: number; from: number; to: number }[] = [];
  for (let d = new Date(y, 0, 1); d.getFullYear() === y; d = new Date(y, d.getMonth(), d.getDate() + 1)) {
    let at = d.getTime();
    const from = offsetAt(at);
    if (offsetAt(new Date(y, d.getMonth(), d.getDate() + 1).getTime()) === from) {
      continue;
    }
    while (offsetAt(at) === from) {
      at += 15 * 60e3;
    }
    changes.push({ at, from, to: offsetAt(at) });
  }
  if (!changes.length) {
    return ewsZone(el, t);
  }
  const name = Intl.DateTimeFormat().resolvedOptions().timeZone,
    id = `dude/${name}`;
  const std = Math.min(changes[0].from, changes[0].to),
    dst = Math.max(changes[0].from, changes[0].to);
  const rules = changes.map((c) => {
    const w = new Date(c.at + c.from * 60e3); // the local time just before the change, read with the UTC getters
    const last = new Date(w.getTime() + 7 * DAY).getUTCMonth() !== w.getUTCMonth();
    return `<t:RecurringDayTransition><t:To Kind="Period">${id}/${c.to === dst ? 'dst' : 'std'}</t:To><t:TimeOffset>PT${w.getUTCHours() * 60 + w.getUTCMinutes()}M</t:TimeOffset><t:Month>${w.getUTCMonth() + 1}</t:Month><t:DayOfWeek>${WD[w.getUTCDay()]}</t:DayOfWeek><t:Occurrence>${last ? -1 : Math.ceil(w.getUTCDate() / 7)}</t:Occurrence></t:RecurringDayTransition>`;
  });
  return zoneXml(
    el,
    name,
    `<t:Period Bias="${bias(std)}" Name="Standard" Id="${id}/std"/><t:Period Bias="${bias(dst)}" Name="Daylight" Id="${id}/dst"/>`,
    rules.join(''),
  );
}

type Nth = NonNullable<Repeat['nth']>['n'];
const NTH: Record<number, string> = { 1: 'First', 2: 'Second', 3: 'Third', 4: 'Fourth', [-1]: 'Last' };
const dayName = (d: Weekday) => WD.find((w) => w.slice(0, 3).toLowerCase() === d) as string;

// The whole <t:Recurrence> of a series: its pattern, then its range.
export function recurrenceXml(r: Repeat, start: number): string {
  if (r.every === 'year' && r.interval > 1) {
    throw new Error('calendar: outlook repeats yearly only every 1 year.');
  }
  const d = new Date(start),
    n = `<t:Interval>${r.interval}</t:Interval>`,
    month = `<t:Month>${d.toLocaleString('en', { month: 'long' })}</t:Month>`,
    nth =
      r.nth && `<t:DaysOfWeek>${dayName(r.nth.day)}</t:DaysOfWeek><t:DayOfWeekIndex>${NTH[r.nth.n]}</t:DayOfWeekIndex>`;
  const pattern = {
    day: `<t:DailyRecurrence>${n}</t:DailyRecurrence>`,
    week: `<t:WeeklyRecurrence>${n}<t:DaysOfWeek>${r.days?.map(dayName).join(' ') ?? WD[d.getDay()]}</t:DaysOfWeek><t:FirstDayOfWeek>Monday</t:FirstDayOfWeek></t:WeeklyRecurrence>`,
    month: nth
      ? `<t:RelativeMonthlyRecurrence>${n}${nth}</t:RelativeMonthlyRecurrence>`
      : `<t:AbsoluteMonthlyRecurrence>${n}<t:DayOfMonth>${r.monthDay ?? d.getDate()}</t:DayOfMonth></t:AbsoluteMonthlyRecurrence>`,
    year: nth
      ? `<t:RelativeYearlyRecurrence>${nth}${month}</t:RelativeYearlyRecurrence>`
      : `<t:AbsoluteYearlyRecurrence><t:DayOfMonth>${d.getDate()}</t:DayOfMonth>${month}</t:AbsoluteYearlyRecurrence>`,
  }[r.every];
  const from = `<t:StartDate>${localDate(start)}</t:StartDate>`;
  const range =
    r.until != null
      ? `<t:EndDateRecurrence>${from}<t:EndDate>${localDate(r.until)}</t:EndDate></t:EndDateRecurrence>`
      : r.count != null
        ? `<t:NumberedRecurrence>${from}<t:NumberOfOccurrences>${r.count}</t:NumberOfOccurrences></t:NumberedRecurrence>`
        : `<t:NoEndRecurrence>${from}</t:NoEndRecurrence>`;
  return `<t:Recurrence>${pattern}${range}</t:Recurrence>`;
}

const DAYS = WD.map((w) => w.slice(0, 3).toLowerCase() as Weekday); // sun..sat
// EWS DaysOfWeek words
const DAY_WORDS: Record<string, Weekday[]> = {
  ...Object.fromEntries(WD.map((w, i) => [w, [DAYS[i]]])),
  Day: DAYS,
  Weekday: DAYS.slice(1, 6),
  WeekendDay: ['sat', 'sun'],
};
const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0); // local, of the day of t

// A series' rule as an EWS item holds it, with its deleted and changed dates. null: no rule, or one dude can't say.
export function parseRecurrence(item: string): Repeat | null {
  const rec = tag(item, 'Recurrence');
  const [, kind = '', p = ''] = /<t:(\w+)>([\s\S]*?)<\/t:\1>/.exec(rec) ?? [];
  const words = tag(p, 'DaysOfWeek')
    .split(' ')
    .map((w) => DAY_WORDS[w]);
  const days = words.every(Boolean) ? words.flat() : [];
  const n = Object.keys(NTH).find((k) => NTH[+k] === tag(p, 'DayOfWeekIndex'));
  const nth = n && days.length === 1 ? { n: +n as Nth, day: days[0] } : null;
  const interval = +tag(p, 'Interval') || 1;
  const pattern: Record<string, Repeat | null> = {
    DailyRecurrence: { every: 'day', interval },
    WeeklyRecurrence: days.length ? { every: 'week', interval, days } : null,
    AbsoluteMonthlyRecurrence: { every: 'month', interval, monthDay: +tag(p, 'DayOfMonth') },
    RelativeMonthlyRecurrence: nth && { every: 'month', interval, nth },
    AbsoluteYearlyRecurrence: { every: 'year', interval: 1, monthDay: +tag(p, 'DayOfMonth') },
    RelativeYearlyRecurrence: nth && { every: 'year', interval: 1, nth },
  };
  const r = pattern[kind];
  if (!r) {
    return null;
  }
  const until = tag(rec, 'EndDate'),
    count = tag(rec, 'NumberOfOccurrences');
  const skip = [...tag(item, 'DeletedOccurrences').matchAll(/<t:Start>([^<]*)<\/t:Start>/g)].map((m) =>
    midnight(Date.parse(m[1])),
  );
  const move = [...tag(item, 'ModifiedOccurrences').matchAll(/<t:Occurrence>([\s\S]*?)<\/t:Occurrence>/g)].map(
    ([, o]) => ({
      date: midnight(Date.parse(tag(o, 'OriginalStart'))),
      start: Date.parse(tag(o, 'Start')),
      end: Date.parse(tag(o, 'End')),
    }),
  );
  return {
    ...r,
    ...(until ? { until: Date.parse(`${until.slice(0, 10)}T00:00:00`) } : count ? { count: +count } : {}),
    ...(skip.length ? { skip } : {}),
    ...(move.length ? { move } : {}),
  };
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
  return [r.interval, r.monthDay, r.until, r.count, ...(r.skip ?? [])].every(
    (v) => v === undefined || (Number.isInteger(v) && v > 0),
  )
    ? r
    : null;
}

const iso = (t: number) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
// A refused calendar token: main.ts then disconnects only the calendar.
const refused = (msg: string) => Object.assign(new Error(msg), { authenticationFailed: true });

const attendeesXml = (guests: string[]) =>
  `<t:RequiredAttendees>${guests.map((g) => `<t:Attendee><t:Mailbox><t:EmailAddress>${x(g)}</t:EmailAddress></t:Mailbox></t:Attendee>`).join('')}</t:RequiredAttendees>`;

const resourcesXml = (room: { address: string }) =>
  `<t:Resources><t:Attendee><t:Mailbox><t:EmailAddress>${x(room.address)}</t:EmailAddress></t:Mailbox></t:Attendee></t:Resources>`;

// UpdateItem pieces: set or clear one field; one request with one ItemChange per item.
const set = (uri: string, inner: string) =>
  `<t:SetItemField><t:FieldURI FieldURI="${uri}"/><t:CalendarItem>${inner}</t:CalendarItem></t:SetItemField>`;
const del = (uri: string) => `<t:DeleteItemField><t:FieldURI FieldURI="${uri}"/></t:DeleteItemField>`;
const setTimes = (ev: { start: number; end: number }) =>
  set('calendar:Start', `<t:Start>${iso(ev.start)}</t:Start>`) + set('calendar:End', `<t:End>${iso(ev.end)}</t:End>`);
// An item by its id; series: the series the occurrence with that id belongs to.
const itemRef = (id: string, series = false) =>
  series ? `<t:RecurringMasterItemId OccurrenceId="${x(id)}"/>` : `<t:ItemId Id="${x(id)}"/>`;
const idOf = (xml: string) => (/<t:ItemId Id="([^"]+)"/.exec(xml) || [])[1];
const updateXml = (changes: [id: string, updates: string][], series = false) =>
  `<m:UpdateItem ConflictResolution="AlwaysOverwrite" SendMeetingInvitationsOrCancellations="SendToAllAndSaveCopy"><m:ItemChanges>${changes.map(([id, u]) => `<t:ItemChange>${itemRef(id, series)}<t:Updates>${u}</t:Updates></t:ItemChange>`).join('')}</m:ItemChanges></m:UpdateItem>`;
// Delete items you own; guests get a cancellation.
const deleteXml = (ids: string[], series = false) =>
  `<m:DeleteItem DeleteType="MoveToDeletedItems" SendMeetingCancellations="SendToAllAndSaveCopy"><m:ItemIds>${ids.map((id) => itemRef(id, series)).join('')}</m:ItemIds></m:DeleteItem>`;
// The zones an item carries: a series' with its clock changes, an all-day event's fixed offset, else none (UTC).
const zones = (ev: Pick<EventInput, 'start' | 'end' | 'allDay'>, series: boolean): [string, string] | null =>
  series
    ? [ewsZoneRules('StartTimeZone', ev.start), ewsZoneRules('EndTimeZone', ev.end)]
    : ev.allDay
      ? [ewsZone('StartTimeZone', ev.start), ewsZone('EndTimeZone', ev.end)]
      : null;

const tag = (xml: string, name: string) => {
  const m = new RegExp(`<t:${name}(?:\\s[^>]*)?>([\\s\\S]*?)</t:${name}>`).exec(xml);
  return m ? unx(m[1]) : '';
};

export function soap(body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">
<soap:Header><t:RequestServerVersion Version="Exchange2016"/><t:TimeZoneContext><t:TimeZoneDefinition Id="UTC"/></t:TimeZoneContext></soap:Header>
<soap:Body>${body}</soap:Body></soap:Envelope>`;
}

async function ews(acct: Acct, body: string) {
  const token = await freshToken(acct.cal as Login); // callers check that the calendar is connected
  const r = await fetch(EWS, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      Authorization: `Bearer ${token}`,
      'X-AnchorMailbox': acct.email,
    },
    body: soap(body),
  });
  const text = await r.text();
  if (r.status === 401 || r.status === 403) {
    throw refused(`calendar sign-in refused (${r.status})`);
  }
  const err = /ResponseClass="Error"[\s\S]*?<m:MessageText>([\s\S]*?)<\/m:MessageText>/.exec(text);
  if (!r.ok || err) {
    throw new Error(`calendar: ${err ? unx(err[1]) : `HTTP ${r.status}`}`);
  }
  return text;
}

// What dude shows of an EWS item (its first Start and End: a series' own, not its changed dates').
const ewsShown = (it: string) => ({
  title: tag(it, 'Subject') || '(no title)',
  start: Date.parse(tag(it, 'Start')),
  end: Date.parse(tag(it, 'End')),
  allDay: tag(it, 'IsAllDayEvent') === 'true',
  where: tag(it, 'Location'),
  showAs: showOf(tag(it, 'LegacyFreeBusyStatus')),
});

// Events between two times, oldest first: { id, title, start, end, allDay, where, organizer }.
export function parseEws(xml: string): CalEvent[] {
  const out: CalEvent[] = [];
  // typed ones too: a Book with Me booking comes as <t:CalendarItem xsi:type="t:BookingItemType">
  for (const m of xml.matchAll(/<t:CalendarItem(?:\s[^>]*)?>([\s\S]*?)<\/t:CalendarItem>/g)) {
    const it = m[1];
    out.push({
      id: idOf(it),
      ...ewsShown(it),
      organizer: tag(tag(it, 'Organizer') ? it.slice(it.indexOf('<t:Organizer>')) : '', 'Name'),
      response: tag(it, 'MyResponseType'),
      server: true,
      isMeeting: tag(it, 'IsMeeting') === 'true',
      isOrganizer: tag(it, 'MyResponseType') === 'Organizer' || tag(it, 'IsMeeting') !== 'true',
      cancelled: tag(it, 'IsCancelled') === 'true',
      ...(/^(Occurrence|Exception)$/.test(tag(it, 'CalendarItemType')) ? { series: tag(it, 'UID') } : {}),
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

// What dude shows of a Google event: an all-day date is its local midnight; anything not free is busy.
const gShown = (e: GEvent) => {
  const at = (t?: GTime) => Date.parse((t && (t.dateTime || `${t.date}T00:00:00`)) || (0 as unknown as string));
  return {
    title: e.summary || '(no title)',
    where: e.location || '',
    allDay: !!e.start?.date,
    showAs: (e.transparency === 'transparent' ? 'free' : 'busy') as ShowAs,
    start: at(e.start),
    end: at(e.end),
  };
};

export async function events(acct: Acct, from: number, to: number): Promise<CalEvent[]> {
  if (acct.provider === 'google') {
    const token = await freshToken(acct);
    const u = new URL(GCAL);
    Object.entries({
      timeMin: iso(from),
      timeMax: iso(to),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
    }).forEach(([k, v]) => {
      u.searchParams.set(k, v);
    });
    const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } });
    const j = (await r.json().catch(() => ({}))) as GReply;
    if (r.status === 401 || r.status === 403) {
      throw refused('calendar sign-in refused');
    }
    if (!r.ok) {
      throw new Error(`calendar: ${j.error?.message || r.status}`);
    }
    return (j.items || [])
      .filter((e) => e.status !== 'cancelled')
      .map((e) => ({
        id: e.id,
        ...gShown(e),
        organizer: (e.organizer && (e.organizer.displayName || e.organizer.email)) || '',
        server: true,
        ...(e.recurringEventId ? { series: e.recurringEventId } : {}),
        isMeeting: (e.attendees || []).length > 0,
        isOrganizer: !e.organizer || !!e.organizer.self,
        response: (() => {
          const me = (e.attendees || []).find((a) => a.self);
          return me
            ? (
                {
                  accepted: 'Accept',
                  tentative: 'Tentative',
                  declined: 'Decline',
                  needsAction: 'NoResponseReceived',
                } as Record<string, string>
              )[me.responseStatus as string] || ''
            : 'Organizer';
        })(),
      }));
  }
  if (!acct.cal) {
    throw new Error('CAL_NOT_CONNECTED');
  }
  const xml = await ews(
    acct,
    `<m:FindItem Traversal="Shallow"><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties>
    <t:FieldURI FieldURI="item:Subject"/><t:FieldURI FieldURI="calendar:Start"/><t:FieldURI FieldURI="calendar:End"/><t:FieldURI FieldURI="calendar:Location"/>
    <t:FieldURI FieldURI="calendar:IsAllDayEvent"/><t:FieldURI FieldURI="calendar:Organizer"/><t:FieldURI FieldURI="calendar:MyResponseType"/><t:FieldURI FieldURI="calendar:IsMeeting"/><t:FieldURI FieldURI="calendar:IsCancelled"/><t:FieldURI FieldURI="calendar:LegacyFreeBusyStatus"/>
    <t:FieldURI FieldURI="calendar:UID"/><t:FieldURI FieldURI="calendar:CalendarItemType"/></t:AdditionalProperties></m:ItemShape>
    <m:CalendarView MaxEntriesReturned="250" StartDate="${iso(from)}" EndDate="${iso(to)}"/>
    <m:ParentFolderIds><t:DistinguishedFolderId Id="calendar"/></m:ParentFolderIds></m:FindItem>`,
  );
  return parseEws(xml);
}

// The series and its invitations exist when its skips or moves fail: say so, so a retry doesn't make it twice.
const seriesMade = (e: Error): never => {
  e.message = `series made. skip or move fail: ${e.message.replace(/^calendar: /, '')}`;
  throw e;
};

// A new event in your calendar; guests get real invitations from the calendar service.
export async function create(acct: Acct, ev: EventInput): Promise<{ id: string }> {
  if (acct.provider === 'google') {
    const token = await freshToken(acct);
    const rep = ev.repeat,
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const r = await fetch(`${GCAL}?sendUpdates=all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        summary: ev.title,
        location: ev.where || undefined,
        description: ev.notes || undefined,
        ...gTimes(ev, rep && zone),
        ...(rep ? { recurrence: gRecurrence(rep, ev.start, !!ev.allDay, zone) } : {}),
        attendees: ev.guests.map((email) => ({ email })),
      }),
    });
    const j = (await r.json().catch(() => ({}))) as GReply;
    if (!r.ok) {
      throw new Error(`calendar: ${j.error?.message || r.status}`);
    }
    const id = j.id as string;
    if (rep?.move?.length) {
      await gMoves(acct, id, rep.move, !!ev.allDay).catch(seriesMade);
    }
    return { id };
  }
  if (!acct.cal) {
    throw new Error('CAL_NOT_CONNECTED');
  }
  const att = (ev.guests.length ? attendeesXml(ev.guests) : '') + (ev.room ? resourcesXml(ev.room) : '');
  const rep = ev.repeat;
  const xml = await ews(
    acct,
    `<m:CreateItem SendMeetingInvitations="${ev.guests.length || ev.room ? 'SendToAllAndSaveCopy' : 'SendToNone'}"><m:SavedItemFolderId><t:DistinguishedFolderId Id="calendar"/></m:SavedItemFolderId><m:Items>
    <t:CalendarItem><t:Subject>${x(ev.title)}</t:Subject><t:Body BodyType="Text">${x(ev.notes || '')}</t:Body><t:Start>${iso(ev.start)}</t:Start><t:End>${iso(ev.end)}</t:End><t:IsAllDayEvent>${!!ev.allDay}</t:IsAllDayEvent>${ev.showAs ? `<t:LegacyFreeBusyStatus>${SHOW[ev.showAs]}</t:LegacyFreeBusyStatus>` : ''}${ev.where ? `<t:Location>${x(ev.where)}</t:Location>` : ''}${att}${rep ? recurrenceXml(rep, ev.start) : ''}${zones(ev, !!rep)?.join('') ?? ''}</t:CalendarItem>
    </m:Items></m:CreateItem>`,
  );
  const id = idOf(xml);
  if (rep?.skip?.length || rep?.move?.length) {
    await ewsExceptions(acct, id, rep).catch(seriesMade);
  }
  return { id };
}

// A series' skipped and moved dates, applied to the occurrences Exchange made. id: the series or any occurrence.
// The desktop can't load web/repeat.ts, and Exchange's own expansion is the truth: each date's occurrence is
// looked up by the series' UID, not worked out as an InstanceIndex. One day per request: a view across months
// of a busy calendar passes CalendarView's 250 items. Every date is found before anything changes.
async function ewsExceptions(acct: Acct, id: string, r: Repeat): Promise<void> {
  const uid = tag(
    await ews(
      acct,
      `<m:GetItem><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties><t:FieldURI FieldURI="calendar:UID"/></t:AdditionalProperties></m:ItemShape><m:ItemIds><t:ItemId Id="${x(id)}"/></m:ItemIds></m:GetItem>`,
    ),
    'UID',
  );
  const skip = r.skip ?? [],
    move = r.move ?? [],
    dates = [...skip, ...move.map((m) => m.date)];
  const mine = new Map<string, string>();
  for (const d of new Map(dates.map((t) => [localDate(t), new Date(t)])).values()) {
    const from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    for (const e of await events(acct, from, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime())) {
      if (e.series === uid) {
        mine.set(localDate(e.start), e.id);
      }
    }
  }
  const at = (d: number) => {
    const o = mine.get(localDate(d));
    if (!o) {
      throw new Error(`calendar: series has no ${localDate(d)}.`);
    }
    return o;
  };
  const gone = skip.map(at),
    moved = move.map((m): [string, string] => [at(m.date), setTimes(m)]);
  if (gone.length) {
    await ews(acct, deleteXml(gone));
  }
  if (moved.length) {
    await ews(acct, updateXml(moved));
  }
}

// An Outlook meeting request by its item id: what the invitation says, as parseInvite gives it.
const STATUS: Record<string, string> = {
  Accept: 'ACCEPTED',
  Tentative: 'TENTATIVE',
  Decline: 'DECLINED',
  NoResponseReceived: 'NEEDS-ACTION',
  Unknown: 'NEEDS-ACTION',
  Organizer: 'ACCEPTED',
};

export function parseMeeting(xml: string, id: string): Invite | null {
  const it =
    /<t:(MeetingRequest|MeetingCancellation|MeetingMessage|CalendarItem)\b[^>]*>([\s\S]*?)<\/t:\1>/.exec(xml) || [];
  if (!it[2]) {
    return null;
  }
  const body = it[2];
  const box = (s: string) => ({ name: tag(s, 'Name'), email: tag(s, 'EmailAddress') });
  const org = /<t:Organizer>([\s\S]*?)<\/t:Organizer>/.exec(body);
  const attendees = [...body.matchAll(/<t:Attendee>([\s\S]*?)<\/t:Attendee>/g)].map(
    (m): Guest => ({
      ...box(m[1]),
      status: STATUS[tag(m[1], 'ResponseType')] || '',
    }),
  );
  const my = (/<t:MyResponseType>([^<]*)</.exec(body) || [])[1];
  return {
    ews: id,
    method: it[1] === 'MeetingCancellation' ? 'CANCEL' : 'REQUEST',
    uid: tag(body, 'UID'),
    title: tag(body, 'Subject') || '(no title)',
    where: tag(body, 'Location'),
    start: Date.parse(tag(body, 'Start')),
    end: Date.parse(tag(body, 'End')),
    allDay: tag(body, 'IsAllDayEvent') === 'true',
    organizer: org ? box(org[1]) : null,
    attendees,
    my: STATUS[my] || '',
    cancelled: it[1] === 'MeetingCancellation' || tag(body, 'IsCancelled') === 'true',
  };
}

export async function meeting(acct: Acct, id: string): Promise<Invite | null> {
  if (acct.provider !== 'microsoft' || !acct.cal) {
    throw new Error('CAL_NOT_CONNECTED');
  }
  const xml = await ews(
    acct,
    `<m:GetItem><m:ItemShape><t:BaseShape>AllProperties</t:BaseShape></m:ItemShape><m:ItemIds><t:ItemId Id="${x(id)}"/></m:ItemIds></m:GetItem>`,
  );
  return parseMeeting(xml, id);
}

// Answer an invitation in your own calendar, so it's marked there and the organiser hears back.
// Returns null when the calendar doesn't have that event (then it's answered by mail).
export async function respond(acct: Acct, inv: Invite, answer: Answer): Promise<Ok | null> {
  const word = {
    yes: ['accepted', 'AcceptItem'],
    maybe: ['tentative', 'TentativelyAcceptItem'],
    no: ['declined', 'DeclineItem'],
  }[answer];
  if (!word || !inv || !(inv.uid || inv.ews || inv.gid)) {
    throw new Error('bad answer');
  }
  if (acct.provider === 'google') {
    const token = await freshToken(acct),
      H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const r = await fetch(
      inv.gid ? `${GCAL}/${encodeURIComponent(inv.gid)}` : `${GCAL}?iCalUID=${encodeURIComponent(inv.uid as string)}`,
      { headers: H },
    );
    if (r.status === 401 || r.status === 403) {
      throw refused('calendar sign-in refused');
    }
    const j = (await r.json().catch(() => ({}))) as GReply & GEvent,
      ev = inv.gid ? (r.ok ? j : null) : (j.items || [])[0];
    if (!ev) {
      return null;
    }
    const me = String(acct.email).toLowerCase(),
      mine = (a: GAttendee) => a.self || String(a.email).toLowerCase() === me;
    const attendees = (ev.attendees || []).map((a): GAttendee => (mine(a) ? { ...a, responseStatus: word[0] } : a));
    if (!attendees.some(mine)) {
      attendees.push({ email: acct.email, responseStatus: word[0] });
    }
    const p = await fetch(`${GCAL}/${encodeURIComponent(ev.id)}?sendUpdates=all`, {
      method: 'PATCH',
      headers: H,
      body: JSON.stringify({ attendees }),
    });
    if (!p.ok) {
      throw new Error(`calendar: ${p.status}`);
    }
    return { ok: true };
  }
  if (!acct.cal) {
    throw new Error('CAL_NOT_CONNECTED');
  }
  const answer1 = async (itemId: string) => {
    await ews(
      acct,
      `<m:CreateItem MessageDisposition="SendAndSaveCopy"><m:Items><t:${word[1]}><t:ReferenceItemId Id="${x(itemId)}"/></t:${word[1]}></m:Items></m:CreateItem>`,
    );
    return { ok: true };
  };
  if (inv.ews) {
    return answer1(inv.ews); // the meeting request itself
  }
  const xml = await ews(
    acct,
    `<m:FindItem Traversal="Shallow"><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties><t:FieldURI FieldURI="calendar:UID"/></t:AdditionalProperties></m:ItemShape>
    <m:CalendarView MaxEntriesReturned="100" StartDate="${iso((inv.start as number) - 60e3)}" EndDate="${iso((inv.end as number) + 60e3)}"/>
    <m:ParentFolderIds><t:DistinguishedFolderId Id="calendar"/></m:ParentFolderIds></m:FindItem>`,
  );
  const item = [...xml.matchAll(/<t:CalendarItem(?:\s[^>]*)?>([\s\S]*?)<\/t:CalendarItem>/g)]
    .map((m) => m[1])
    .find((it) => tag(it, 'UID').toLowerCase() === (inv.uid as string).toLowerCase());
  const id = item && (/<t:ItemId Id="([^"]+)"/.exec(item) || [])[1];
  if (!id) {
    return null;
  }
  return answer1(id);
}

// Your organisation's address book (Microsoft, with the calendar connected): names matching what you type.
export async function people(acct: Acct, q: string): Promise<Person[]> {
  q = String(q || '').trim();
  if (acct.provider !== 'microsoft' || !acct.cal || q.length < 3) {
    return [];
  }
  const xml = await ews(
    acct,
    `<m:ResolveNames ReturnFullContactData="false" SearchScope="ActiveDirectoryContacts"><m:UnresolvedEntry>${x(q)}</m:UnresolvedEntry></m:ResolveNames>`,
  );
  return [...xml.matchAll(/<t:Mailbox>([\s\S]*?)<\/t:Mailbox>/g)]
    .map((m) => ({ name: tag(m[1], 'Name'), address: tag(m[1], 'EmailAddress') }))
    .filter((p) => /@/.test(p.address))
    .slice(0, 8);
}

// ---------- rooms: your organisation's bookable rooms, kept a day (memory and disk) ----------
export function parseRooms(xml: string): Person[] {
  return [...xml.matchAll(/<t:(?:Address|Id)>([\s\S]*?)<\/t:(?:Address|Id)>/g)]
    .map((m) => ({ name: tag(m[1], 'Name'), address: tag(m[1], 'EmailAddress') }))
    .filter((p) => /@/.test(p.address));
}

interface Rooms {
  at: number;
  rooms: Person[];
}
const ROOMS_FRESH = 24 * 3600e3;
let roomsDir = '';
const roomsMem = new Map<string, Rooms>();
const roomsBusy = new Map<string, Promise<Rooms>>();
const roomsGen = new Map<string, number>(); // bumped by dropRooms: a load started before it caches nothing

export function setRoomsDir(dir: string): void {
  roomsDir = dir;
}

const roomsFile = (email: string) =>
  roomsDir && path.join(roomsDir, `rooms-${email.replace(/[^a-z0-9@._-]/g, '_')}.json`);

async function loadRooms(acct: Acct, key: string): Promise<Rooms> {
  const gen = roomsGen.get(key) || 0;
  const lists = parseRooms(await ews(acct, '<m:GetRoomLists/>'));
  const byAddr = new Map<string, Person>();
  let whole = true,
    next = 0;
  const worker = async () => {
    while (next < lists.length) {
      const l = lists[next++];
      try {
        const got = parseRooms(
          await ews(
            acct,
            `<m:GetRooms><m:RoomList><t:EmailAddress>${x(l.address)}</t:EmailAddress></m:RoomList></m:GetRooms>`,
          ),
        );
        for (const r of got) {
          if (!byAddr.has(r.address.toLowerCase())) {
            byAddr.set(r.address.toLowerCase(), r);
          }
        }
      } catch {
        whole = false;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, lists.length) }, worker));
  const got: Rooms = { at: Date.now(), rooms: [...byAddr.values()].sort((a, b) => a.name.localeCompare(b.name)) };
  if ((roomsGen.get(key) || 0) !== gen) {
    return got; // signed out meanwhile
  }
  roomsMem.set(key, got);
  const f = roomsFile(key);
  if (whole && f) {
    try {
      fs.mkdirSync(roomsDir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${f}.tmp`, JSON.stringify(got), { mode: 0o600 });
      fs.renameSync(`${f}.tmp`, f);
    } catch {}
  }
  return got;
}

// Every room of every room list, by name (Microsoft, calendar connected); [] otherwise.
export async function rooms(acct: Acct): Promise<Person[]> {
  if (acct.provider !== 'microsoft' || !acct.cal) {
    return [];
  }
  const key = acct.email.toLowerCase();
  let have = roomsMem.get(key);
  if (!have) {
    const f = roomsFile(key);
    try {
      const j = JSON.parse(fs.readFileSync(f as string, 'utf8')) as Rooms;
      if (typeof j.at === 'number' && Array.isArray(j.rooms)) {
        have = j;
        roomsMem.set(key, j);
      }
    } catch {}
  }
  let busy = roomsBusy.get(key);
  if (have && Date.now() - have.at < ROOMS_FRESH) {
    return have.rooms;
  }
  if (!busy) {
    const mine: Promise<Rooms> = loadRooms(acct, key).finally(() => {
      if (roomsBusy.get(key) === mine) {
        roomsBusy.delete(key);
      }
    });
    busy = mine;
    roomsBusy.set(key, mine);
  }
  if (have) {
    busy.catch(() => {}); // stale: answer now, refresh behind
    return have.rooms;
  }
  return (await busy).rooms;
}

export function dropRooms(email: string): void {
  const key = email.toLowerCase();
  roomsGen.set(key, (roomsGen.get(key) || 0) + 1);
  roomsMem.delete(key);
  roomsBusy.delete(key);
  const f = roomsFile(key);
  try {
    if (f) {
      fs.rmSync(f, { force: true });
    }
  } catch {} // as mail.dropCache: a file that won't go never stops a sign-out
}

// Which rooms are busy over any of the spans? The reply has no prefixes, so tag() does not apply.
const fbTag = (n: string, flags = 'g') =>
  new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`, flags);
const utc = (s: string) => Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`);

export function parseFreeBusy(
  xml: string,
  addresses: string[],
  spans: { start: number; end: number }[],
): Record<string, 'free' | 'busy'> {
  const out: Record<string, 'free' | 'busy'> = {};
  [...xml.matchAll(fbTag('FreeBusyResponse'))].forEach((m, i) => {
    if (!addresses[i] || !/ResponseClass="Success"/.test(m[1])) {
      return; // an error for one room leaves only that room out
    }
    out[addresses[i].toLowerCase()] = [...m[1].matchAll(fbTag('CalendarEvent'))].some((e) => {
      const g = (n: string) => fbTag(n, '').exec(e[1])?.[1] ?? '';
      const a = utc(g('StartTime')),
        b = utc(g('EndTime'));
      return /^(Busy|Tentative|OOF)$/.test(g('BusyType')) && spans.some((sp) => a < sp.end && b > sp.start);
    })
      ? 'busy'
      : 'free';
  });
  return out;
}

const UTC_ZONE =
  '<t:TimeZone><t:Bias>0</t:Bias><t:StandardTime><t:Bias>0</t:Bias><t:Time>00:00:00</t:Time><t:DayOrder>1</t:DayOrder><t:Month>1</t:Month><t:DayOfWeek>Sunday</t:DayOfWeek></t:StandardTime><t:DaylightTime><t:Bias>0</t:Bias><t:Time>00:00:00</t:Time><t:DayOrder>1</t:DayOrder><t:Month>1</t:Month><t:DayOfWeek>Sunday</t:DayOfWeek></t:DaylightTime></t:TimeZone>';
const DAY = 86400e3;
const naive = (t: number) => new Date(t).toISOString().slice(0, 19);

// Free or busy for up to 8 rooms (Microsoft, calendar connected); {} otherwise. spans: every date of a series,
// asked in windows of at most 42 days (the most Exchange answers for), every room in each.
export async function roomsFree(
  acct: Acct,
  addresses: string[],
  start: number,
  end: number,
  spans = [{ start, end }],
): Promise<Record<string, 'free' | 'busy'>> {
  const asked = addresses.slice(0, 8);
  if (acct.provider !== 'microsoft' || !acct.cal || !asked.length || !spans.length) {
    return {};
  }
  const wins: { from: number; to: number }[] = [];
  for (const sp of [...spans].sort((a, b) => a.start - b.start)) {
    const w = wins.at(-1),
      to = Math.ceil(sp.end / DAY) * DAY;
    if (w && to - w.from <= 42 * DAY) {
      w.to = Math.max(w.to, to);
    } else {
      const from = Math.floor(sp.start / DAY) * DAY;
      wins.push({ from, to: Math.max(to, from + DAY) });
    }
  }
  // ponytail: windows asked one by one; a long series waits a few seconds. In parallel if anyone minds.
  const got: Record<string, 'free' | 'busy'>[] = [];
  for (const w of wins) {
    const xml = await ews(
      acct,
      `<m:GetUserAvailabilityRequest>${UTC_ZONE}<m:MailboxDataArray>${asked
        .map(
          (a) =>
            `<t:MailboxData><t:Email><t:Address>${x(a)}</t:Address></t:Email><t:AttendeeType>Room</t:AttendeeType><t:ExcludeConflicts>false</t:ExcludeConflicts></t:MailboxData>`,
        )
        .join(
          '',
        )}</m:MailboxDataArray><t:FreeBusyViewOptions><t:TimeWindow><t:StartTime>${naive(w.from)}</t:StartTime><t:EndTime>${naive(w.to)}</t:EndTime></t:TimeWindow><t:MergedFreeBusyIntervalInMinutes>30</t:MergedFreeBusyIntervalInMinutes><t:RequestedView>FreeBusy</t:RequestedView></t:FreeBusyViewOptions></m:GetUserAvailabilityRequest>`,
    );
    got.push(parseFreeBusy(xml, asked, spans));
  }
  // busy if any window says so, free if every window does; else unknown, left out
  const out: Record<string, 'free' | 'busy'> = {};
  for (const a of asked) {
    const k = a.toLowerCase(),
      v = got.map((g) => g[k]);
    if (v.includes('busy')) {
      out[k] = 'busy';
    } else if (v.every((y) => y === 'free')) {
      out[k] = 'free';
    }
  }
  return out;
}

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

// ---------- one event: read, change, delete ----------
async function gfetch(acct: Acct, url: string, opts: RequestInit = {}): Promise<unknown> {
  const r = await fetch(url, {
    ...opts,
    headers: { Authorization: `Bearer ${await freshToken(acct)}`, 'Content-Type': 'application/json' },
  });
  if (r.status === 401 || r.status === 403) {
    throw refused('calendar sign-in refused');
  }
  const j = (r.status === 204 ? {} : await r.json().catch(() => ({}))) as GReply;
  if (!r.ok && r.status !== 410) {
    throw new Error(`calendar: ${j.error?.message || r.status}`);
  }
  return j;
}

// The series a Google occurrence belongs to (an event that isn't one: itself).
async function gSeries(acct: Acct, id: string): Promise<GEvent> {
  const e = (await gfetch(acct, `${GCAL}/${encodeURIComponent(id)}`)) as GEvent;
  return e.recurringEventId ? ((await gfetch(acct, `${GCAL}/${encodeURIComponent(e.recurringEventId)}`)) as GEvent) : e;
}

// Guests, organiser and notes of an event (the list view only has times and titles).
// series: those of the series the occurrence id belongs to, and the series itself with its rule.
export async function detail(acct: Acct, id: string, series = false): Promise<CalDetail | null> {
  if (acct.provider === 'google') {
    const e = series ? await gSeries(acct, id) : ((await gfetch(acct, `${GCAL}/${encodeURIComponent(id)}`)) as GEvent);
    const st: Record<string, string> = {
      accepted: 'ACCEPTED',
      tentative: 'TENTATIVE',
      declined: 'DECLINED',
      needsAction: 'NEEDS-ACTION',
    };
    return {
      notes: e.description || '',
      organizer: e.organizer ? { name: e.organizer.displayName || '', email: e.organizer.email || '' } : null,
      attendees: (e.attendees || []).map((a) => ({
        name: a.displayName || '',
        email: a.email || '',
        status: st[a.responseStatus as string] || '',
      })),
      ...(series ? { series: { ...gShown(e), repeat: parseRrule(e.recurrence ?? []) } } : {}),
    };
  }
  if (!acct.cal) {
    throw new Error('CAL_NOT_CONNECTED');
  }
  const xml = await ews(
    acct,
    `<m:GetItem><m:ItemShape><t:BaseShape>AllProperties</t:BaseShape><t:BodyType>Text</t:BodyType>${series ? '<t:AdditionalProperties><t:FieldURI FieldURI="calendar:Recurrence"/><t:FieldURI FieldURI="calendar:ModifiedOccurrences"/><t:FieldURI FieldURI="calendar:DeletedOccurrences"/></t:AdditionalProperties>' : ''}</m:ItemShape><m:ItemIds>${itemRef(id, series)}</m:ItemIds></m:GetItem>`,
  );
  const m = parseMeeting(xml, id);
  if (!m) {
    return null;
  }
  const inRooms = [...tag(xml, 'Resources').matchAll(/<t:EmailAddress>([^<]*)<\/t:EmailAddress>/g)].map((a) =>
    unx(a[1]).toLowerCase(),
  );
  // parseMeeting always fills both
  return {
    notes: tag(xml, 'Body').trim(),
    organizer: m.organizer as CalDetail['organizer'],
    attendees: (m.attendees as Guest[]).map((a) =>
      inRooms.includes(a.email.toLowerCase()) ? { ...a, room: true } : a,
    ),
    ...(series ? { series: { ...ewsShown(xml), repeat: parseRecurrence(xml) } } : {}),
  };
}

// Change an event; guests hear about it from the calendar service. A field left out stays as it is.
// series: the whole series the occurrence id belongs to. Its time and rule change only when start comes with repeat
// (its `when` changed); that drops its skipped and moved dates, then repeat's own are applied.
export async function update(acct: Acct, id: string, ev: Partial<EventInput>, series = false): Promise<Ok> {
  const rep = series && ev.start !== undefined ? ev.repeat : undefined;
  if (series && !rep && (ev.repeat?.skip?.length || ev.repeat?.move?.length)) {
    // ponytail: skips and moves added to a series as it is; the LLM project adds them (ewsExceptions, gMoves, instance deletes)
    throw new Error('series skip or move on change: not yet.');
  }
  const at = !series || rep ? (ev as EventInput) : null; // the times that go out: one event's always, a series' with its rule
  const guests = (ev.guests || []).filter((g) => /@/.test(g));
  if (acct.provider === 'google') {
    const keep = new Map((ev.attendees || []).map((a) => [String(a.email).toLowerCase(), a]));
    const gid = series ? (await gSeries(acct, id)).id : id,
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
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
                      responseStatus:
                        (
                          { ACCEPTED: 'accepted', TENTATIVE: 'tentative', DECLINED: 'declined' } as Record<
                            string,
                            string
                          >
                        )[a.status] || 'needsAction',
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
  }
  if (!acct.cal) {
    throw new Error('CAL_NOT_CONNECTED');
  }
  const z = at && zones(at, !!rep);
  const changes = [
    ...(ev.title === undefined ? [] : [set('item:Subject', `<t:Subject>${x(ev.title)}</t:Subject>`)]),
    ...(ev.notes === undefined
      ? [] // never loaded: leave it
      : [ev.notes ? set('item:Body', `<t:Body BodyType="Text">${x(ev.notes)}</t:Body>`) : del('item:Body')]),
    ...(at ? [setTimes(at), set('calendar:IsAllDayEvent', `<t:IsAllDayEvent>${!!at.allDay}</t:IsAllDayEvent>`)] : []),
    ...(z ? [set('calendar:StartTimeZone', z[0]), set('calendar:EndTimeZone', z[1])] : []),
    ...(ev.showAs
      ? [set('calendar:LegacyFreeBusyStatus', `<t:LegacyFreeBusyStatus>${SHOW[ev.showAs]}</t:LegacyFreeBusyStatus>`)]
      : []),
    ...(ev.where === undefined
      ? []
      : [ev.where ? set('calendar:Location', `<t:Location>${x(ev.where)}</t:Location>`) : del('calendar:Location')]),
    ...(ev.guests
      ? [guests.length ? set('calendar:RequiredAttendees', attendeesXml(guests)) : del('calendar:RequiredAttendees')]
      : []),
    ...(ev.room === undefined
      ? []
      : [ev.room ? set('calendar:Resources', resourcesXml(ev.room)) : del('calendar:Resources')]),
    ...(rep && at ? [set('calendar:Recurrence', recurrenceXml(rep, at.start))] : []), // last: after the start it follows
  ];
  const xml = await ews(acct, updateXml([[id, changes.join('')]], series));
  if (rep?.skip?.length || rep?.move?.length) {
    await ewsExceptions(acct, idOf(xml), rep); // the master the change answers with: the opened occurrence may be gone
  }
  return { ok: true };
}

// Delete an event you own (guests get a cancellation). series: the whole series the occurrence id belongs to.
export async function remove(acct: Acct, id: string, series = false): Promise<Ok> {
  if (acct.provider === 'google') {
    const gid = series ? (await gSeries(acct, id)).id : id;
    await gfetch(acct, `${GCAL}/${encodeURIComponent(gid)}?sendUpdates=all`, { method: 'DELETE' });
    return { ok: true };
  }
  if (!acct.cal) {
    throw new Error('CAL_NOT_CONNECTED');
  }
  await ews(acct, deleteXml([id], series));
  return { ok: true };
}
