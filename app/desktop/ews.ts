// Microsoft 365's side of the calendar: Exchange Web Services with Thunderbird's own client and its EWS scope
// (a separate "connect calendar" sign-in). The SOAP call, and the XML dude writes (items, changes, zones,
// recurrence) and reads back (events, meetings, a series' rule).
import he from 'he';
import type { CalEvent, EventInput, Guest, Invite, Repeat, ShowAs, Weekday } from '../web/api.ts';
import { DAY, DAYS, iso, localZone, midnight, type Nth, refused, repeatOk, WD } from './calshared.ts';
import { localDate } from './ics.ts';
import { type Acct, freshToken } from './oauth.ts';

// Show-as in EWS words, read back by inverting.
export const SHOW: Record<ShowAs, string> = {
  free: 'Free',
  maybe: 'Tentative',
  busy: 'Busy',
  away: 'OOF',
  elsewhere: 'WorkingElsewhere',
};

const showOf = (s: string) => (Object.keys(SHOW) as ShowAs[]).find((k) => SHOW[k] === s);

const EWS = 'https://outlook.office365.com/EWS/Exchange.asmx';

export const x = (s: string | null | undefined) =>
  String(s == null ? '' : s).replace(
    /[<>&'"]/g,
    (c) => (({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }) as Record<string, string>)[c],
  );

export const unx = (s: string | undefined) => he.decode(String(s || '')).replace(/\r/g, '');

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
  const name = localZone(),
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

const NTH: Record<number, string> = { 1: 'First', 2: 'Second', 3: 'Third', 4: 'Fourth', [-1]: 'Last' };

const dayName = (d: Weekday) => WD.find((w) => w.slice(0, 3).toLowerCase() === d) as string;

// The whole <t:Recurrence> of a series: its pattern, then its range.
export function recurrenceXml(r: Repeat, start: number): string {
  if (!repeatOk(r)) {
    throw new Error('calendar: bad repeat. not saved.');
  }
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

// EWS DaysOfWeek words
const DAY_WORDS: Record<string, Weekday[]> = {
  ...Object.fromEntries(WD.map((w, i) => [w, [DAYS[i]]])),
  Day: DAYS,
  Weekday: DAYS.slice(1, 6),
  WeekendDay: ['sat', 'sun'],
};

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

export const attendeesXml = (guests: string[]) =>
  `<t:RequiredAttendees>${guests.map((g) => `<t:Attendee><t:Mailbox><t:EmailAddress>${x(g)}</t:EmailAddress></t:Mailbox></t:Attendee>`).join('')}</t:RequiredAttendees>`;

export const resourcesXml = (room: { address: string }) =>
  `<t:Resources><t:Attendee><t:Mailbox><t:EmailAddress>${x(room.address)}</t:EmailAddress></t:Mailbox></t:Attendee></t:Resources>`;

// UpdateItem pieces: set or clear one field; one request with one ItemChange per item.
export const set = (uri: string, inner: string) =>
  `<t:SetItemField><t:FieldURI FieldURI="${uri}"/><t:CalendarItem>${inner}</t:CalendarItem></t:SetItemField>`;

export const del = (uri: string) => `<t:DeleteItemField><t:FieldURI FieldURI="${uri}"/></t:DeleteItemField>`;

export const setTimes = (ev: { start: number; end: number }) =>
  set('calendar:Start', `<t:Start>${iso(ev.start)}</t:Start>`) + set('calendar:End', `<t:End>${iso(ev.end)}</t:End>`);

// An item by its id; series: the series the occurrence with that id belongs to.
export const itemRef = (id: string, series = false) =>
  series ? `<t:RecurringMasterItemId OccurrenceId="${x(id)}"/>` : `<t:ItemId Id="${x(id)}"/>`;

export const idOf = (xml: string) => (/<t:ItemId Id="([^"]+)"/.exec(xml) || [])[1];

export const updateXml = (changes: [id: string, updates: string][], series = false) =>
  `<m:UpdateItem ConflictResolution="AlwaysOverwrite" SendMeetingInvitationsOrCancellations="SendToAllAndSaveCopy"><m:ItemChanges>${changes.map(([id, u]) => `<t:ItemChange>${itemRef(id, series)}<t:Updates>${u}</t:Updates></t:ItemChange>`).join('')}</m:ItemChanges></m:UpdateItem>`;

// Delete items you own; guests get a cancellation.
export const deleteXml = (ids: string[], series = false) =>
  `<m:DeleteItem DeleteType="MoveToDeletedItems" SendMeetingCancellations="SendToAllAndSaveCopy"><m:ItemIds>${ids.map((id) => itemRef(id, series)).join('')}</m:ItemIds></m:DeleteItem>`;

// The zones an item carries: a repeating one's with its clock changes, an all-day event's fixed offset, else none
// (UTC).
export const zones = (ev: Pick<EventInput, 'start' | 'end' | 'allDay'>, repeats: boolean): [string, string] | null =>
  repeats
    ? [ewsZoneRules('StartTimeZone', ev.start), ewsZoneRules('EndTimeZone', ev.end)]
    : ev.allDay
      ? [ewsZone('StartTimeZone', ev.start), ewsZone('EndTimeZone', ev.end)]
      : null;

export const tag = (xml: string, name: string) => {
  const m = new RegExp(`<t:${name}(?:\\s[^>]*)?>([\\s\\S]*?)</t:${name}>`).exec(xml);
  return m ? unx(m[1]) : '';
};

export function soap(body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">
<soap:Header><t:RequestServerVersion Version="Exchange2016"/><t:TimeZoneContext><t:TimeZoneDefinition Id="UTC"/></t:TimeZoneContext></soap:Header>
<soap:Body>${body}</soap:Body></soap:Envelope>`;
}

export async function ews(acct: Acct, body: string) {
  if (!acct.cal) {
    throw new Error('CAL_NOT_CONNECTED');
  }
  const token = await freshToken(acct.cal);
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
export const ewsShown = (it: string) => ({
  title: tag(it, 'Subject') || '(no title)',
  start: Date.parse(tag(it, 'Start')),
  end: Date.parse(tag(it, 'End')),
  allDay: tag(it, 'IsAllDayEvent') === 'true',
  where: tag(it, 'Location'),
  showAs: showOf(tag(it, 'LegacyFreeBusyStatus')),
});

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

// An Outlook meeting request by its item id: what the invitation says, as parseInvite gives it.
const STATUS: Record<string, string> = {
  Accept: 'ACCEPTED',
  Tentative: 'TENTATIVE',
  Decline: 'DECLINED',
  NoResponseReceived: 'NEEDS-ACTION',
  Unknown: 'NEEDS-ACTION',
  Organizer: 'ACCEPTED',
};

/** an ICS answer as Outlook's word for it (the first in STATUS) */
export const ewsWord = (s: string | undefined) => Object.keys(STATUS).find((w) => STATUS[w] === s) ?? '';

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
