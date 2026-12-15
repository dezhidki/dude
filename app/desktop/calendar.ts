// Your real calendar. Microsoft 365: Exchange Web Services with Thunderbird's own client and its EWS
// scope (a separate "connect calendar" sign-in). Google: Calendar API with the calendar scope that
// Thunderbird's Google sign-in already asks for.
import fs from 'node:fs';
import type { Answer, CalDetail, CalEvent, EventInput, Guest, Invite, Ok, Person, Repeat } from '../web/api.ts';
import { DAY, iso } from './calshared.ts';
import {
  attendeesXml,
  del,
  deleteXml,
  ews,
  ewsShown,
  ewsWord,
  idOf,
  itemRef,
  parseEws,
  parseMeeting,
  parseRecurrence,
  recurrenceXml,
  resourcesXml,
  SHOW,
  set,
  setTimes,
  tag,
  updateXml,
  x,
  zones,
} from './ews.ts';
import { accountFile, writeJson } from './files.ts';
import {
  G_ANSWER,
  G_STATUS,
  type GAttendee,
  GCAL,
  type GEvent,
  type GReply,
  gfetch,
  gMoves,
  gRecurrence,
  gSeries,
  gShown,
  gTimes,
  parseRrule,
  transp,
} from './gcal.ts';
import { localDate } from './ics.ts';
import type { Acct } from './oauth.ts';

// Events between two times, oldest first.
export async function events(acct: Acct, from: number, to: number): Promise<CalEvent[]> {
  if (acct.provider === 'google') {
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
        isMeeting: (e.attendees || []).length > 0,
        isOrganizer: !e.organizer || !!e.organizer.self,
        response: (() => {
          const me = (e.attendees || []).find((a) => a.self);
          return me ? ewsWord(G_STATUS[me.responseStatus as string]) : 'Organizer';
        })(),
      }));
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
    const rep = ev.repeat,
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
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
    return { id };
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

export async function meeting(acct: Acct, id: string): Promise<Invite | null> {
  if (acct.provider !== 'microsoft') {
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
    const j = (await gfetch(
      acct,
      inv.gid ? `${GCAL}/${encodeURIComponent(inv.gid)}` : `${GCAL}?iCalUID=${encodeURIComponent(inv.uid as string)}`,
      {},
      true,
    )) as (GReply & GEvent) | null;
    const ev = inv.gid ? j : (j?.items || [])[0];
    if (!ev) {
      return null;
    }
    const me = String(acct.email).toLowerCase(),
      mine = (a: GAttendee) => a.self || String(a.email).toLowerCase() === me;
    const attendees = (ev.attendees || []).map((a): GAttendee => (mine(a) ? { ...a, responseStatus: word[0] } : a));
    if (!attendees.some(mine)) {
      attendees.push({ email: acct.email, responseStatus: word[0] });
    }
    await gfetch(acct, `${GCAL}/${encodeURIComponent(ev.id)}?sendUpdates=all`, {
      method: 'PATCH',
      body: JSON.stringify({ attendees }),
    });
    return { ok: true };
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

const roomsFile = (email: string) => roomsDir && accountFile(roomsDir, `rooms-${email}`, '.json');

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
      writeJson(f, got);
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

// ---------- one event: read, change, delete ----------
// Guests, organiser and notes of an event (the list view only has times and titles).
// series: those of the series the occurrence id belongs to, and the series itself with its rule.
export async function detail(acct: Acct, id: string, series = false): Promise<CalDetail | null> {
  if (acct.provider === 'google') {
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
  }
  const xml = await ews(
    acct,
    `<m:GetItem><m:ItemShape><t:BaseShape>AllProperties</t:BaseShape><t:BodyType>Text</t:BodyType>${series ? '<t:AdditionalProperties><t:FieldURI FieldURI="calendar:Recurrence"/><t:FieldURI FieldURI="calendar:ModifiedOccurrences"/><t:FieldURI FieldURI="calendar:DeletedOccurrences"/></t:AdditionalProperties>' : ''}</m:ItemShape><m:ItemIds>${itemRef(id, series)}</m:ItemIds></m:GetItem>`,
  );
  const m = parseMeeting(xml, id);
  if (!m) {
    return null;
  }
  const inRooms = [...tag(xml, 'Resources').matchAll(/<t:EmailAddress>([^<]*)<\/t:EmailAddress>/g)].map(
    (a) => a[1].toLowerCase(), // tag() decoded it already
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
  await ews(acct, deleteXml([id], series));
  return { ok: true };
}
