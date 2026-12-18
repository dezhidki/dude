// Microsoft 365's side of the calendar: Exchange Web Services with Thunderbird's own client and its EWS scope
// (a separate "connect calendar" sign-in). The SOAP call, the XML dude writes (items, changes, zones, recurrence)
// and reads back (events, meetings, a series' rule), and its operations on events (exchange).
import he from 'he';
import type { CalDetail, CalEvent, EventInput, Guest, Invite, Repeat, ShowAs, Weekday } from '../web/api.ts';
import {
  answered,
  type Cal,
  cancelled,
  DAY,
  DAYS,
  iso,
  localZone,
  midnight,
  type Nth,
  refused,
  repeatOk,
  STATUS,
  seriesMade,
  WD,
} from './calshared.ts';
import { localDate } from './ics.ts';
import { type Acct, freshToken } from './oauth.ts';

// Show-as in EWS words, read back by inverting.
const SHOW: Record<ShowAs, string> = {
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

const unx = (s: string | undefined) => he.decode(String(s || '')).replace(/\r/g, '');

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

// The zones an item carries: a repeating one's with its clock changes, an all-day event's fixed offset, else none
// (UTC).
const zones = (ev: Pick<EventInput, 'start' | 'end' | 'allDay'>, repeats: boolean): [string, string] | null =>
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
const ewsShown = (it: string) => ({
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

const uidOf = async (acct: Acct, id: string) =>
  tag(
    await ews(
      acct,
      `<m:GetItem><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties><t:FieldURI FieldURI="calendar:UID"/></t:AdditionalProperties></m:ItemShape><m:ItemIds><t:ItemId Id="${x(id)}"/></m:ItemIds></m:GetItem>`,
    ),
    'UID',
  );

// A series' skipped and moved dates, applied to the occurrences Exchange made. id: the series or any occurrence.
// The desktop can't load web/repeat.ts, and Exchange's own expansion is the truth: each date's occurrence is
// looked up by the series' UID, not worked out as an InstanceIndex. One day per request: a view across months
// of a busy calendar passes CalendarView's 250 items. Every date is found before anything changes.
async function ewsExceptions(acct: Acct, id: string, r: Repeat): Promise<void> {
  const uid = await uidOf(acct, id);
  const skip = r.skip ?? [],
    move = r.move ?? [],
    dates = [...skip, ...move.map((m) => m.date)];
  const mine = new Map<string, string>();
  for (const d of new Map(dates.map((t) => [localDate(t), new Date(t)])).values()) {
    const from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    for (const e of await exchange.events(
      acct,
      from,
      new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(),
    )) {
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

// ---------- Microsoft 365's operations on events: calendar.ts calls them through `exchange` ----------
export const exchange: Cal = {
  // Events between two times, oldest first.
  async events(acct, from, to) {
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
  },

  async create(acct, ev) {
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
    // a series: its dates carry its UID as their series, which mail on the new series is kept by
    return rep ? { id, series: (await uidOf(acct, id).catch(() => '')) || undefined } : { id };
  },

  async meeting(acct, id) {
    const xml = await ews(
      acct,
      `<m:GetItem><m:ItemShape><t:BaseShape>AllProperties</t:BaseShape></m:ItemShape><m:ItemIds><t:ItemId Id="${x(id)}"/></m:ItemIds></m:GetItem>`,
    );
    return parseMeeting(xml, id);
  },

  async respond(acct, inv, word) {
    const answer1 = async (itemId: string) => {
      await answered(
        ews(
          acct,
          `<m:CreateItem MessageDisposition="SendAndSaveCopy"><m:Items><t:${word[1]}><t:ReferenceItemId Id="${x(itemId)}"/></t:${word[1]}></m:Items></m:CreateItem>`,
        ),
      );
      return { ok: true };
    };
    if (inv.ews) {
      return answer1(inv.ews); // the meeting request itself
    }
    const xml = await ews(
      acct,
      `<m:FindItem Traversal="Shallow"><m:ItemShape><t:BaseShape>IdOnly</t:BaseShape><t:AdditionalProperties><t:FieldURI FieldURI="calendar:UID"/><t:FieldURI FieldURI="calendar:IsCancelled"/></t:AdditionalProperties></m:ItemShape>
    <m:CalendarView MaxEntriesReturned="100" StartDate="${iso((inv.start as number) - 60e3)}" EndDate="${iso((inv.end as number) + 60e3)}"/>
    <m:ParentFolderIds><t:DistinguishedFolderId Id="calendar"/></m:ParentFolderIds></m:FindItem>`,
    );
    const found = [...xml.matchAll(/<t:CalendarItem(?:\s[^>]*)?>([\s\S]*?)<\/t:CalendarItem>/g)]
      .map((m) => m[1])
      .filter((it) => tag(it, 'UID').toLowerCase() === (inv.uid as string).toLowerCase());
    const item = found.find((it) => tag(it, 'IsCancelled') !== 'true');
    if (found.length && !item) {
      throw cancelled();
    }
    const id = item && (/<t:ItemId Id="([^"]+)"/.exec(item) || [])[1];
    if (!id) {
      return null;
    }
    return answer1(id);
  },

  // Your organisation's address book (with the calendar connected): names matching what you type.
  async people(acct, q) {
    if (!acct.cal) {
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
  },

  async detail(acct, id, series) {
    const xml = await ews(
      acct,
      `<m:GetItem><m:ItemShape><t:BaseShape>AllProperties</t:BaseShape><t:BodyType>Text</t:BodyType>${series ? '<t:AdditionalProperties><t:FieldURI FieldURI="calendar:Recurrence"/><t:FieldURI FieldURI="calendar:ModifiedOccurrences"/><t:FieldURI FieldURI="calendar:DeletedOccurrences"/></t:AdditionalProperties>' : ''}</m:ItemShape><m:ItemIds>${itemRef(id, series)}</m:ItemIds></m:GetItem>`,
    );
    const m = parseMeeting(xml, id);
    if (!m) {
      return null;
    }
    // the Resources' own address tags, each decoded once: tag() would decode the whole list first, so a name holding
    // &lt;t:EmailAddress&gt; would name any address a room
    const resources = /<t:Resources(?:\s[^>]*)?>([\s\S]*?)<\/t:Resources>/.exec(xml)?.[1] ?? '';
    const inRooms = [...resources.matchAll(/<t:EmailAddress>([^<]*)<\/t:EmailAddress>/g)].map((a) =>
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
  },

  async update(acct, id, ev, { rep, at, guests }, series) {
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
  },

  async remove(acct, id, series) {
    await ews(acct, deleteXml([id], series));
    return { ok: true };
  },
};
