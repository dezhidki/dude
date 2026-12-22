// Run: node tests/desktop/calendar.test.ts (no network: each test fakes fetch, put back when it ends)
process.env.TZ = 'Europe/Helsinki'; // before any Date use: the zone asserts are exact

import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { accountFile } from '../../desktop/files.ts';
import type { Acct } from '../../desktop/oauth.ts';
import type { EventInput, Invite, Repeat } from '../../web/api.ts';
import { fakeModules } from './fake-modules.ts';

fakeModules({ './oauth.ts': "export const freshToken = async () => 't';" }); // no Electron here
const { create, detail, update, remove, respond, events, meeting, people } = await import('../../desktop/calendar.ts');
const { parseRooms, setRoomsDir, rooms, dropRooms, parseFreeBusy, roomsFree } = await import('../../desktop/rooms.ts');
const { parseEws, parseMeeting, soap, tag, ewsZone, ewsZoneRules, recurrenceXml, parseRecurrence } = await import(
  '../../desktop/ews.ts'
);
const { gWhen, gRecurrence, parseRrule } = await import('../../desktop/gcal.ts');

const reply = `<m:FindItemResponseMessage ResponseClass="Success"><m:RootFolder><t:Items>
<t:CalendarItem><t:ItemId Id="AAA=" ChangeKey="x"/><t:Subject>Thesis &amp; sync</t:Subject><t:Start>2026-11-18T12:00:00Z</t:Start><t:End>2026-11-18T12:45:00Z</t:End><t:Location>T2</t:Location><t:IsAllDayEvent>false</t:IsAllDayEvent><t:Organizer><t:Mailbox><t:Name>Maya L</t:Name></t:Mailbox></t:Organizer><t:UID>U-T</t:UID></t:CalendarItem>
<t:CalendarItem><t:ItemId Id="BBB="/><t:Subject>Holiday</t:Subject><t:Start>2026-11-18T00:00:00Z</t:Start><t:End>2026-11-19T00:00:00Z</t:End><t:IsAllDayEvent>true</t:IsAllDayEvent><t:UID>U-H</t:UID></t:CalendarItem>
</t:Items></m:RootFolder></m:FindItemResponseMessage>`;

const ev = parseEws(reply);
test('EWS replies: events, a meeting', () => {
  assert.strictEqual(ev.length, 2);
  assert.strictEqual(ev[0].title, 'Holiday');
  assert.ok(ev[0].allDay);
  assert.strictEqual(ev[1].title, 'Thesis & sync');
  assert.strictEqual(ev[1].where, 'T2');
  assert.strictEqual(ev[1].organizer, 'Maya L');
  assert.strictEqual(ev[1].end - ev[1].start, 45 * 60e3);
  assert.deepStrictEqual(
    ev.map((e) => e.uid),
    ['U-H', 'U-T'],
  );
  assert.match(soap('<x/>'), /RequestServerVersion/);

  // an Outlook meeting (as GetItem returns it) becomes an invitation
  const mt = parseMeeting(
    `<m:Items><t:CalendarItem><t:ItemId Id="AAMk1" ChangeKey="x"/><t:Subject>CS Faculty meeting</t:Subject><t:Start>2026-11-24T09:00:00Z</t:Start><t:End>2026-11-24T10:30:00Z</t:End><t:Location>Lecture hall T2</t:Location><t:IsAllDayEvent>false</t:IsAllDayEvent><t:IsCancelled>false</t:IsCancelled><t:MyResponseType>Tentative</t:MyResponseType><t:Organizer><t:Mailbox><t:Name>CS Invitations</t:Name><t:EmailAddress>cs-inv@example.edu</t:EmailAddress></t:Mailbox></t:Organizer><t:RequiredAttendees><t:Attendee><t:Mailbox><t:Name>Nieminen Oskari</t:Name><t:EmailAddress>oskari@example.edu</t:EmailAddress></t:Mailbox><t:ResponseType>Accept</t:ResponseType></t:Attendee></t:RequiredAttendees><t:UID>0400ABC</t:UID></t:CalendarItem></m:Items>`,
    'AAMk1',
  ) as Invite;

  assert.strictEqual(mt.title, 'CS Faculty meeting');
  assert.strictEqual(mt.ews, 'AAMk1');
  assert.strictEqual(mt.uid, '0400ABC');
  assert.strictEqual(mt.my, 'TENTATIVE');
  assert.strictEqual(mt.organizer?.email, 'cs-inv@example.edu');
  assert.deepStrictEqual(mt.attendees, [{ name: 'Nieminen Oskari', email: 'oskari@example.edu', status: 'ACCEPTED' }]);
  assert.strictEqual((mt.end as number) - (mt.start as number), 90 * 60e3);
  assert.ok(!mt.cancelled);
  // a title is decoded once: &amp;lt; and &#38;lt; both stay &lt;
  assert.strictEqual(
    parseMeeting('<t:CalendarItem><t:Subject>a &amp;lt; b &#38;lt; c</t:Subject></t:CalendarItem>', 'X')?.title,
    'a &lt; b &lt; c',
  );
});

// all-day: Google date-only body, EWS fixed-offset zone
const s0 = new Date(2026, 11, 9).getTime(),
  e0 = new Date(2026, 11, 12).getTime();
test('all-day: Google dates, EWS fixed-offset zones', () => {
  assert.deepStrictEqual(gWhen({ start: s0, end: e0, allDay: true }), {
    start: { date: '2026-12-09', dateTime: null },
    end: { date: '2026-12-12', dateTime: null },
  });
  assert.strictEqual(gWhen({ start: s0, end: s0 + 3600e3 }).start.date, null);
  const z = ewsZone('StartTimeZone', s0);
  assert.match(z, /^<t:StartTimeZone Id="dude\/UTC\+02:00" Name="UTC\+02:00">/);
  assert.match(z, /Bias="-PT120M"/);
  // across the 28 Mar 2027 clock change: start in winter time, end in summer time
  const ms = new Date(2027, 2, 27).getTime(),
    me = new Date(2027, 2, 30).getTime();
  assert.match(ewsZone('StartTimeZone', ms), /Id="dude\/UTC\+02:00"/);
  assert.match(ewsZone('EndTimeZone', me), /^<t:EndTimeZone Id="dude\/UTC\+03:00"[^>]*>.*Bias="-PT180M"/);
});

// the requests themselves: fetch is stubbed, its bodies recorded
let sent = '';
const stub = (async (_u: unknown, o?: RequestInit) => {
  if (String(o?.body).includes('<m:GetItem>')) {
    return new Response('<t:UID>U-X</t:UID>'); // a new series' UID, asked once it is made
  }
  sent = String(o?.body);
  const text = '<t:ItemId Id="X" ChangeKey="Y"/>';
  return new Response(sent.includes('soap:') ? text : '{"id":"X"}', { status: 200 });
}) as typeof fetch;
const ms365 = { provider: 'microsoft', email: 'me@example.edu', cal: {} } as Acct;
const goog = { provider: 'google', email: 'me@example.edu' } as Acct;
const day = { title: 'Trip', guests: ['a@example.edu'], start: s0, end: e0 };

test('a new event and a change: all-day, notes and show as', async (t) => {
  t.mock.method(globalThis, 'fetch', stub);
  await create(ms365, { ...day, id: 'i', allDay: true });
  assert.match(sent, /<\/t:End><t:IsAllDayEvent>true<\/t:IsAllDayEvent>/);
  assert.match(
    sent,
    /<\/t:RequiredAttendees><t:StartTimeZone [\s\S]*<\/t:StartTimeZone><t:EndTimeZone [\s\S]*<\/t:EndTimeZone><\/t:CalendarItem>/,
  );

  await update(ms365, 'X', { ...day, allDay: true });
  assert.match(sent, /FieldURI="calendar:IsAllDayEvent"\/><t:CalendarItem><t:IsAllDayEvent>true</);
  assert.match(sent, /FieldURI="calendar:StartTimeZone"\/><t:CalendarItem><t:StartTimeZone/);
  await update(ms365, 'X', day);
  assert.match(sent, /<t:IsAllDayEvent>false<\/t:IsAllDayEvent>/);
  assert.ok(!sent.includes('StartTimeZone'));

  await create(goog, { ...day, id: 'i', allDay: true });
  assert.ok(sent.includes('"start":{"date":"2026-12-09","dateTime":null}'));
  await update(goog, 'X', day);
  assert.ok(sent.includes('"date":null'));

  // notes the form never loaded (undefined) are left alone; empty notes clear them
  await update(ms365, 'X', day);
  assert.ok(!sent.includes('item:Body'));
  await update(ms365, 'X', { ...day, notes: '' });
  assert.match(sent, /<t:DeleteItemField><t:FieldURI FieldURI="item:Body"\/>/);
  await update(goog, 'X', day);
  assert.ok(!sent.includes('description'));
  await update(goog, 'X', { ...day, notes: '' });
  assert.ok(sent.includes('"description":""'));
  // notes of more lines: sent as typed, and read back with Exchange's CRLF as one line break
  await update(ms365, 'X', { ...day, notes: 'a\nb & c' });
  assert.ok(sent.includes('<t:Body BodyType="Text">a\nb &amp; c</t:Body>'));
  await update(goog, 'X', { ...day, notes: 'a\nb' });
  assert.ok(sent.includes('"description":"a\\nb"'));
  assert.strictEqual(tag('<t:Body BodyType="Text">a\r\nb &amp; c</t:Body>', 'Body'), 'a\nb & c');

  // show as: read and write
  const sa = parseEws(
    `<t:Items><t:CalendarItem><t:ItemId Id="S1"/><t:Subject>a</t:Subject><t:Start>2026-11-18T10:00:00Z</t:Start><t:End>2026-11-18T11:00:00Z</t:End><t:LegacyFreeBusyStatus>OOF</t:LegacyFreeBusyStatus></t:CalendarItem><t:CalendarItem><t:ItemId Id="S2"/><t:Subject>b</t:Subject><t:Start>2026-11-18T12:00:00Z</t:Start><t:End>2026-11-18T13:00:00Z</t:End><t:LegacyFreeBusyStatus>NoData</t:LegacyFreeBusyStatus></t:CalendarItem></t:Items>`,
  );
  assert.strictEqual(sa[0].showAs, 'away');
  // a Book with Me booking comes typed, as Exchange sends it
  const bk = parseEws(
    `<t:Items><t:CalendarItem xsi:type="t:BookingItemType"><t:ItemId Id="B1"/><t:ItemClass>IPM.Appointment.Microsoft.OnlineBooking</t:ItemClass><t:Subject>Zakir - Meeting</t:Subject><t:Start>2026-12-18T08:00:00Z</t:Start><t:End>2026-12-18T09:00:00Z</t:End></t:CalendarItem></t:Items>`,
  );
  assert.deepStrictEqual([bk.length, bk[0]?.id, bk[0]?.title], [1, 'B1', 'Zakir - Meeting']);
  assert.strictEqual(sa[1].showAs, undefined);
  assert.strictEqual(ev[1].showAs, undefined);
  await events(ms365, s0, e0);
  assert.match(sent, /FieldURI="calendar:LegacyFreeBusyStatus"/);
  await create(ms365, { ...day, id: 'i', showAs: 'elsewhere' });
  assert.match(sent, /<\/t:IsAllDayEvent><t:LegacyFreeBusyStatus>WorkingElsewhere<\/t:LegacyFreeBusyStatus>/);
  await update(ms365, 'X', { ...day, showAs: 'maybe' });
  assert.match(sent, /FieldURI="calendar:LegacyFreeBusyStatus"\/><t:CalendarItem><t:LegacyFreeBusyStatus>Tentative</);
  await update(ms365, 'X', day);
  assert.ok(!sent.includes('LegacyFreeBusyStatus'));
  await create(goog, { ...day, id: 'i', showAs: 'free' });
  assert.ok(sent.includes('"transparency":"transparent"'));
  await create(goog, { ...day, id: 'i', showAs: 'away' });
  assert.ok(sent.includes('"transparency":"opaque"'));
  await update(goog, 'X', day);
  assert.ok(!sent.includes('transparency'));
});
test('a Google event shown as free reads free', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        '{"items":[{"id":"g","transparency":"transparent","start":{"dateTime":"2026-11-18T10:00:00Z"},"end":{"dateTime":"2026-11-18T11:00:00Z"}}]}',
        { status: 200 },
      ),
  );
  assert.strictEqual((await events(goog, s0, e0))[0].showAs, 'free');
});

test("a Google event and a series' date both carry the iCalUID", async (t) => {
  const when = '"start":{"dateTime":"2026-11-18T10:00:00Z"},"end":{"dateTime":"2026-11-18T11:00:00Z"}';
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        `{"items":[{"id":"g1","iCalUID":"g1@google.com",${when}},{"id":"g1_20261118","recurringEventId":"g1","iCalUID":"g1@google.com",${when}}]}`,
        { status: 200 },
      ),
  );
  assert.deepStrictEqual(
    (await events(goog, s0, e0)).map((e) => e.uid),
    ['g1@google.com', 'g1@google.com'],
  );
});

// deleting an event cancels it for the guests
test('deleting an event cancels it for the guests', async (t) => {
  let call: { url: string; method?: string } = { url: '' };
  t.mock.method(globalThis, 'fetch', async (u: unknown, o?: RequestInit) => {
    call = { url: String(u), method: o?.method };
    return stub(u as string, o);
  });
  await remove(ms365, 'AAMk=1');
  assert.match(sent, /<m:DeleteItem[^>]*SendMeetingCancellations="SendToAllAndSaveCopy"/);
  assert.ok(sent.includes('<t:ItemId Id="AAMk=1"/>'));
  await remove(goog, 'a/b');
  assert.strictEqual(call.method, 'DELETE');
  assert.ok(call.url.endsWith('/a%2Fb?sendUpdates=all'), call.url);
});
// a refused Google token says so on every call: a new event and an answer too, not only a read
test('a refused Google token says so on every call; a gone event is done for a delete only', async (t) => {
  let st = [401];
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('{"id":"e","attendees":[]}', { status: st.shift() ?? 401 }),
  );
  const no = { message: 'calendar sign-in refused', authenticationFailed: true };
  await assert.rejects(create(goog, day), no);
  st = [200, 401]; // the event is read, the answer refused
  await assert.rejects(respond(goog, { gid: 'e' }, 'yes'), no);
  // an event gone (410) is done for a delete, not for an answer: that throws, so main.ts tells the organizer by mail
  st = [410];
  assert.deepStrictEqual(await remove(goog, 'e'), { ok: true });
  st = [200, 410];
  await assert.rejects(respond(goog, { gid: 'e' }, 'yes'), { message: 'calendar: 410' });
  // an invitation with nothing to find it by isn't in the calendar: null, so main.ts answers by mail (a throw now
  // answers by mail only when it is the calendar's no)
  assert.strictEqual(await respond(goog, { title: 'x' }, 'yes'), null);
});
// B10: a Google event someone else organised is theirs, guests or none: the window opens it to answer, not to change.
// Google's 403 for a change only the organiser may make is the calendar's no, not a refused sign-in; a token without
// the calendar's scope still is one
test("B10: a Google event someone else organised is theirs; a 403 is the calendar's no unless a scope is missing", async (t) => {
  let res = { body: '', status: 200 };
  t.mock.method(globalThis, 'fetch', async () => new Response(res.body, { status: res.status }));
  res = {
    body: '{"items":[{"id":"o","organizer":{"email":"maya@example.edu"},"start":{"dateTime":"2026-11-18T10:00:00Z"},"end":{"dateTime":"2026-11-18T11:00:00Z"}},{"id":"m","organizer":{"email":"me@example.edu","self":true},"start":{"dateTime":"2026-11-18T12:00:00Z"},"end":{"dateTime":"2026-11-18T13:00:00Z"}}]}',
    status: 200,
  };
  const [o, m] = await events(goog, s0, e0);
  assert.deepStrictEqual([o.isMeeting, o.isOrganizer], [true, false]);
  assert.deepStrictEqual([m.isMeeting, m.isOrganizer], [false, true]);
  res = {
    body: '{"error":{"errors":[{"domain":"calendar","reason":"forbiddenForNonOrganizer","message":"Shared properties can only be changed by the organizer of the event."}],"code":403,"message":"Shared properties can only be changed by the organizer of the event."}}',
    status: 403,
  };
  await assert.rejects(update(goog, 'o', day), (e: Error & { authenticationFailed?: boolean }) => {
    assert.strictEqual(e.message, 'calendar: Shared properties can only be changed by the organizer of the event.');
    assert.ok(!e.authenticationFailed);
    return true;
  });
  res = {
    body: '{"error":{"code":403,"message":"Request had insufficient authentication scopes.","errors":[{"message":"Insufficient Permission","domain":"global","reason":"insufficientPermissions"}],"status":"PERMISSION_DENIED"}}',
    status: 403,
  };
  await assert.rejects(update(goog, 'o', day), { message: 'calendar sign-in refused', authenticationFailed: true });
});
// B11: an rsvp to an event the calendar has as cancelled is refused, not sent: the organiser never gets an answer to
// it. Found by its UID, the first copy that isn't cancelled is the one answered
test('B11: an rsvp to a cancelled event is refused; the first copy not cancelled is answered', async (t) => {
  const calls: { url: string; method?: string; body?: string }[] = [];
  let answer = '';
  t.mock.method(globalThis, 'fetch', async (u: unknown, o?: RequestInit) => {
    calls.push({ url: String(u), method: o?.method, body: o?.body as string });
    // AK5: as Google, a list leaves cancelled events out unless asked for them
    const listed =
      String(u).includes('showDeleted=true') || !answer.startsWith('{"items"')
        ? answer
        : JSON.stringify({
            items: JSON.parse(answer).items.filter((e: { status: string }) => e.status !== 'cancelled'),
          });
    return new Response(o?.method === 'PATCH' || String(o?.body).includes('AcceptItem') ? '{}' : listed);
  });
  const gone = { message: 'event cancelled. nothing to rsvp.' };
  answer = '{"id":"e","status":"cancelled"}';
  await assert.rejects(respond(goog, { gid: 'e' }, 'yes'), gone);
  answer = '{"items":[{"id":"c","status":"cancelled"}]}';
  await assert.rejects(respond(goog, { uid: 'U' }, 'yes'), gone);
  assert.ok(!calls.some((c) => c.method === 'PATCH'));
  answer = '{"items":[{"id":"c","status":"cancelled"},{"id":"ok","status":"confirmed","attendees":[]}]}';
  await respond(goog, { uid: 'U' }, 'yes');
  assert.ok(calls.at(-1)?.method === 'PATCH' && calls.at(-1)?.url.includes('/ok?'), calls.at(-1)?.url);
  calls.length = 0;
  const item = (id: string, cancelled: boolean) =>
    `<t:CalendarItem><t:ItemId Id="${id}"/><t:UID>U</t:UID><t:IsCancelled>${cancelled}</t:IsCancelled></t:CalendarItem>`;
  answer = item('X1', true);
  const inv = { uid: 'U', start: s0, end: e0 };
  await assert.rejects(respond(ms365, inv, 'yes'), gone);
  assert.ok(!calls.some((c) => c.body?.includes('AcceptItem')));
  answer = item('X1', true) + item('X2', false);
  await respond(ms365, inv, 'yes');
  assert.ok(calls.at(-1)?.body?.includes('<t:ReferenceItemId Id="X2"/>'), calls.at(-1)?.body);
});
// AK8: the answer itself lost on the way (a dropped line, a gateway's 5xx) may have gone: said so (RSVP_LOST), so it
// isn't sent again, nor by mail. A lost look-up sent nothing, and says it failed
test('AK8: an answer lost on the way says RSVP_LOST; a lost look-up just fails', async (t) => {
  let lose: 'look' | 'answer' | '' = '';
  t.mock.method(globalThis, 'fetch', async (u: unknown, o?: RequestInit) => {
    const answering = o?.method === 'PATCH' || String(o?.body).includes('AcceptItem');
    if (lose === (answering ? 'answer' : 'look')) {
      throw new TypeError('fetch failed');
    }
    if (answering && String(u).includes('/EWS/')) {
      return new Response('', { status: 504 });
    }
    return new Response(
      String(u).includes('/EWS/')
        ? '<t:CalendarItem><t:ItemId Id="X"/><t:UID>U</t:UID><t:IsCancelled>false</t:IsCancelled></t:CalendarItem>'
        : '{"items":[{"id":"ok","status":"confirmed","attendees":[]}]}',
    );
  });
  const inv = { uid: 'U', start: s0, end: e0 };
  lose = 'answer';
  await assert.rejects(respond(goog, inv, 'yes'), { message: 'RSVP_LOST fetch failed' });
  lose = '';
  await assert.rejects(respond(ms365, inv, 'yes'), { message: 'RSVP_LOST calendar: HTTP 504' });
  lose = 'look';
  await assert.rejects(respond(goog, inv, 'yes'), { message: 'fetch failed' });
  await assert.rejects(respond(ms365, inv, 'yes'), { message: 'fetch failed' });
});
// Google has no meeting request items: reading one says the calendar can't, never an empty answer. Only Exchange has an
// address book, asked only with the calendar connected
test('meeting and people: Google has neither; Exchange people only with the calendar connected', async (t) => {
  const asked = t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response('<t:Mailbox><t:Name>Maya L</t:Name><t:EmailAddress>maya@example.edu</t:EmailAddress></t:Mailbox>'),
  );
  await assert.rejects(meeting(goog, 'AAMk1'), { message: 'CAL_NOT_CONNECTED' });
  assert.deepStrictEqual(await people(goog, 'maya'), []);
  assert.deepStrictEqual(await people({ ...ms365, cal: null }, 'maya'), []);
  assert.strictEqual(asked.mock.callCount(), 0);
  assert.deepStrictEqual(await people(ms365, 'maya'), [{ name: 'Maya L', address: 'maya@example.edu' }]);
});
// rooms: parsed from both replies; listed in parallel, deduplicated, sorted, kept a day in memory and on disk
test('rooms: both replies parse', () => {
  assert.deepStrictEqual(
    parseRooms(
      '<m:RoomLists><t:Address><t:Name>Main</t:Name><t:EmailAddress>main@example.edu</t:EmailAddress><t:MailboxType>PublicDL</t:MailboxType></t:Address></m:RoomLists>',
    ),
    [{ name: 'Main', address: 'main@example.edu' }],
  );
  assert.deepStrictEqual(
    parseRooms(
      '<m:Rooms><t:Room><t:Id><t:Name>Main, U356 (Seminar) [24]</t:Name><t:EmailAddress>u356@example.edu</t:EmailAddress></t:Id></t:Room></m:Rooms>',
    ),
    [{ name: 'Main, U356 (Seminar) [24]', address: 'u356@example.edu' }],
  );
});
test('rooms: listed in parallel, deduplicated, sorted, kept a day in memory and on disk', async (t) => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-')), 'cache');
  setRoomsDir(dir);
  const file = path.join(dir, 'rooms', 'me@example.edu.json');
  let calls = 0,
    failLists = false,
    failB = false,
    gate: Promise<void> | null = null;
  const room = (n: string, a: string) =>
    `<t:Room><t:Id><t:Name>${n}</t:Name><t:EmailAddress>${a}</t:EmailAddress></t:Id></t:Room>`;
  t.mock.method(globalThis, 'fetch', async (_u: unknown, o?: RequestInit) => {
    calls++;
    const b = String(o?.body);
    await gate;
    if (b.includes('GetRoomLists')) {
      return failLists
        ? new Response('', { status: 500 })
        : new Response(
            '<t:Address><t:Name>A</t:Name><t:EmailAddress>a@example.edu</t:EmailAddress></t:Address><t:Address><t:Name>B</t:Name><t:EmailAddress>b@example.edu</t:EmailAddress></t:Address>',
          );
    }
    if (failB && b.includes('>b@example.edu<')) {
      return new Response('', { status: 500 });
    }
    return new Response(
      b.includes('>a@example.edu<')
        ? room('U357', 'u357@example.edu') + room('U356', 'u356@example.edu')
        : room('U356', 'U356@EXAMPLE.EDU') + room('U358', 'u358@example.edu'),
    );
  });
  failLists = true;
  await assert.rejects(rooms(ms365));
  assert.ok(!fs.existsSync(file));
  failLists = false;
  calls = 0;
  assert.deepStrictEqual(
    (await rooms(ms365)).map((r) => r.address.toLowerCase()),
    ['u356@example.edu', 'u357@example.edu', 'u358@example.edu'],
  );
  assert.strictEqual(calls, 3);
  await rooms(ms365);
  assert.strictEqual(calls, 3); // cached
  if (process.platform !== 'win32') {
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600); // Windows has no such modes
  }
  // an account named rooms-me@example.edu keeps its folder lists in the same folder (lists.ts): signing it out
  // deletes its file, not me@example.edu's rooms
  fs.rmSync(accountFile(dir, 'rooms-me@example.edu', '.json'), { force: true });
  assert.ok(fs.existsSync(file));
  dropRooms('me@example.edu');
  assert.ok(!fs.existsSync(file));
  calls = 0;
  assert.deepStrictEqual(await rooms(goog), []);
  assert.deepStrictEqual(await rooms({ ...ms365, cal: null }), []);
  assert.strictEqual(calls, 0);
  // other accounts, so memory from the run above is not shared
  const acct = (email: string): Acct => ({ ...ms365, email });
  const fileOf = (email: string) => path.join(dir, 'rooms', `${email}.json`);
  const names = async (a: Acct) => (await rooms(a)).map((r) => r.address);

  // a cold start reads a fresh file, no call
  fs.writeFileSync(
    fileOf('cold@example.edu'),
    JSON.stringify({ at: Date.now(), rooms: [{ name: 'X', address: 'x@e.edu' }] }),
  );
  calls = 0;
  assert.deepStrictEqual(await names(acct('cold@example.edu')), ['x@e.edu']);
  assert.strictEqual(calls, 0);

  // a day-old file is answered at once and refreshed behind
  const old = { at: Date.now() - 25 * 3600e3, rooms: [{ name: 'Old', address: 'old@e.edu' }] };
  fs.writeFileSync(fileOf('stale@example.edu'), JSON.stringify(old));
  calls = 0;
  assert.deepStrictEqual(await names(acct('stale@example.edu')), ['old@e.edu']);
  for (let i = 0; i < 50 && calls < 3; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(calls, 3);
  assert.deepStrictEqual(await names(acct('stale@example.edu')), [
    'u356@example.edu',
    'u357@example.edu',
    'u358@example.edu',
  ]);
  assert.ok(JSON.parse(fs.readFileSync(fileOf('stale@example.edu'), 'utf8')).at > old.at);

  // one list failing: the rest is kept in memory only
  failB = true;
  calls = 0;
  assert.deepStrictEqual(await names(acct('part@example.edu')), ['u356@example.edu', 'u357@example.edu']);
  assert.ok(!fs.existsSync(fileOf('part@example.edu')));
  await rooms(acct('part@example.edu'));
  assert.strictEqual(calls, 3);
  failB = false;

  // callers at the same time share one load
  calls = 0;
  await Promise.all([
    rooms(acct('same@example.edu')),
    rooms(acct('same@example.edu')),
    rooms(acct('same@example.edu')),
  ]);
  assert.strictEqual(calls, 3);

  // signing out during a load: nothing cached, no file
  let open!: () => void;
  gate = new Promise<void>((r) => {
    open = r;
  });
  const slow = rooms(acct('out@example.edu'));
  await new Promise((r) => setTimeout(r, 10));
  dropRooms('out@example.edu');
  open();
  gate = null;
  await slow;
  assert.ok(!fs.existsSync(fileOf('out@example.edu')));
  calls = 0;
  await rooms(acct('out@example.edu'));
  assert.strictEqual(calls, 3); // asked again: no memory entry was left

  // a file that can't be removed never stops a sign-out
  fs.mkdirSync(fileOf('stuck@example.edu'));
  assert.doesNotThrow(() => dropRooms('stuck@example.edu'));
});

// room free/busy: the real reply has no prefixes; Exchange answers in request order
test('room free/busy: the real reply, request order, a series in windows of 42 days', async (t) => {
  const MSG = 'http://schemas.microsoft.com/exchange/services/2006/messages';
  const TYP = 'http://schemas.microsoft.com/exchange/services/2006/types';
  // per room, per block: [start, end, busyType]
  const fb = (each: string[][][], pre = '', cls: string[] = []) =>
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><${pre}GetUserAvailabilityResponse xmlns${pre ? `:${pre.slice(0, -1)}` : ''}="${MSG}"><${pre}FreeBusyResponseArray>` +
    each
      .map(
        (blocks, i) =>
          `<${pre}FreeBusyResponse><${pre}ResponseMessage ResponseClass="${cls[i] || 'Success'}"><${pre}ResponseCode>NoError</${pre}ResponseCode></${pre}ResponseMessage><${pre}FreeBusyView><${pre}FreeBusyViewType>Detailed</${pre}FreeBusyViewType><${pre}CalendarEventArray xmlns="${TYP}">` +
          blocks
            .map(
              ([a, b, k]) =>
                `<${pre}CalendarEvent><${pre}StartTime>${a}</${pre}StartTime><${pre}EndTime>${b}</${pre}EndTime><${pre}BusyType>${k}</${pre}BusyType></${pre}CalendarEvent>`,
            )
            .join('') +
          `</${pre}CalendarEventArray></${pre}FreeBusyView></${pre}FreeBusyResponse>`,
      )
      .join('') +
    `</${pre}FreeBusyResponseArray></${pre}GetUserAvailabilityResponse></s:Body></s:Envelope>`;
  const start = Date.UTC(2026, 11, 10, 11, 0),
    end = Date.UTC(2026, 11, 10, 12, 0);
  const two = [
    [['2026-12-10T10:30:00', '2026-12-10T11:30:00', 'Busy']],
    [
      ['2026-12-10T10:00:00', '2026-12-10T11:00:00', 'Busy'],
      ['2026-12-10T11:00:00', '2026-12-10T12:00:00', 'Free'],
    ],
  ];
  assert.deepStrictEqual(parseFreeBusy(fb(two), ['A@x.fi', 'b@x.fi'], [{ start, end }]), {
    'a@x.fi': 'busy',
    'b@x.fi': 'free',
  });
  assert.deepStrictEqual(parseFreeBusy(fb(two, 'm:'), ['A@x.fi', 'b@x.fi'], [{ start, end }]), {
    'a@x.fi': 'busy',
    'b@x.fi': 'free',
  });
  const kinds = ['Tentative', 'OOF', 'WorkingElsewhere', 'Free', 'NoData'].map((k) => [
    ['2026-12-10T11:00:00', '2026-12-10T12:00:00', k],
  ]);
  assert.deepStrictEqual(
    Object.values(parseFreeBusy(fb(kinds), ['1@x', '2@x', '3@x', '4@x', '5@x'], [{ start, end }])),
    ['busy', 'busy', 'free', 'free', 'free'],
  );
  assert.deepStrictEqual(parseFreeBusy(fb(two, '', ['Error', 'Success']), ['a@x.fi', 'b@x.fi'], [{ start, end }]), {
    'b@x.fi': 'free',
  });
  let body = '',
    n = 0;
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_u: unknown, o?: RequestInit) => {
    n++;
    body = String(o?.body);
    return new Response(fb(two));
  });
  const nine = Array.from({ length: 9 }, (_, i) => `r${i}@x.fi`);
  await roomsFree(ms365, nine, start, end);
  assert.strictEqual(body.split('<t:MailboxData>').length - 1, 8);
  assert.ok(!body.includes('r8@x.fi'));
  for (const s of [
    '<t:AttendeeType>Room</t:AttendeeType>',
    '<t:RequestedView>FreeBusy</t:RequestedView>',
    '<t:TimeZone><t:Bias>0</t:Bias>',
    '<t:StartTime>2026-12-10T00:00:00</t:StartTime><t:EndTime>2026-12-11T00:00:00</t:EndTime>',
  ]) {
    assert.ok(body.includes(s), s);
  }
  n = 0;
  assert.deepStrictEqual(await roomsFree(ms365, [], start, end), {});
  assert.deepStrictEqual(await roomsFree(goog, ['a@x.fi'], start, end), {});
  assert.strictEqual(n, 0);
  // a series: every date asked, in windows of at most 42 days, all rooms in each
  {
    const windows: string[] = [];
    let errA = false;
    fetchMock.mock.mockImplementation(async (_u: unknown, o?: RequestInit) => {
      const w = /<t:StartTime>([^<]*)<\/t:StartTime><t:EndTime>([^<]*)</.exec(String(o?.body)) as RegExpExecArray;
      windows.push(`${w[1]} ${w[2]}`);
      if (errA) {
        return new Response(fb([[], []], '', windows.length === 1 ? ['Error', 'Success'] : []));
      }
      return new Response(
        fb(windows.length === 2 ? [[['2027-02-22T11:30:00', '2027-02-22T12:00:00', 'Busy']], []] : [[], []]),
      );
    });
    const spans = Array.from({ length: 100 }, (_, i) => ({
      start: Date.UTC(2027, 0, 4 + i, 11),
      end: Date.UTC(2027, 0, 4 + i, 12),
    }));
    assert.deepStrictEqual(await roomsFree(ms365, ['a@x.fi', 'b@x.fi'], spans[0].start, spans[0].end, spans), {
      'a@x.fi': 'busy',
      'b@x.fi': 'free',
    });
    assert.deepStrictEqual(windows, [
      '2027-01-04T00:00:00 2027-02-15T00:00:00',
      '2027-02-15T00:00:00 2027-03-29T00:00:00',
      '2027-03-29T00:00:00 2027-04-14T00:00:00',
    ]);
    // a room unread in one window and free in the rest is unknown: left out
    windows.length = 0;
    errA = true;
    assert.deepStrictEqual(await roomsFree(ms365, ['a@x.fi', 'b@x.fi'], spans[0].start, spans[0].end, spans), {
      'b@x.fi': 'free',
    });
  }
});

// a room: booked on create, set or freed on update; Google ignores it
test('a room: booked on create, set or freed on update; Google ignores it; detail marks it', async (t) => {
  const room = { name: 'U356', address: 'u356@example.edu' };
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_u: unknown, o?: RequestInit) => {
    sent = String(o?.body);
    return new Response(sent.includes('soap:') ? '<t:ItemId Id="X" ChangeKey="Y"/>' : '{"id":"X"}');
  });
  await create(ms365, { title: 'R', guests: [], start: s0, end: e0, room });
  assert.match(sent, /SendMeetingInvitations="SendToAllAndSaveCopy"/);
  assert.match(
    sent,
    /<t:Resources><t:Attendee><t:Mailbox><t:EmailAddress>u356@example\.edu<\/t:EmailAddress><\/t:Mailbox><\/t:Attendee><\/t:Resources>/,
  );
  await create(ms365, { title: 'R', guests: [], start: s0, end: e0 });
  assert.match(sent, /SendToNone/);
  assert.ok(!sent.includes('Resources'));
  await update(ms365, 'X', { ...day, room });
  assert.match(sent, /<t:SetItemField><t:FieldURI FieldURI="calendar:Resources"\/><t:CalendarItem><t:Resources>/);
  await update(ms365, 'X', { ...day, room: null });
  assert.match(sent, /<t:DeleteItemField><t:FieldURI FieldURI="calendar:Resources"\/>/);
  await update(ms365, 'X', day);
  assert.ok(!sent.includes('calendar:Resources'));
  await create(goog, { ...day, room });
  assert.ok(!sent.includes('u356'));
  // detail marks the attendees that sit in Resources
  fetchMock.mock.mockImplementation(
    async () =>
      new Response(
        `<m:Items><t:CalendarItem><t:ItemId Id="D1"/><t:Subject>S</t:Subject><t:Start>2026-11-24T09:00:00Z</t:Start><t:End>2026-11-24T10:00:00Z</t:End><t:Organizer><t:Mailbox><t:Name>Me</t:Name><t:EmailAddress>me@example.edu</t:EmailAddress></t:Mailbox></t:Organizer><t:RequiredAttendees><t:Attendee><t:Mailbox><t:Name>Nieminen Oskari</t:Name><t:EmailAddress>oskari@example.edu</t:EmailAddress></t:Mailbox><t:ResponseType>Accept</t:ResponseType></t:Attendee></t:RequiredAttendees><t:Resources><t:Attendee><t:Mailbox><t:Name>U356</t:Name><t:EmailAddress>u356@example.edu</t:EmailAddress></t:Mailbox><t:ResponseType>Decline</t:ResponseType></t:Attendee></t:Resources></t:CalendarItem></m:Items>`,
      ),
  );
  const d = await detail(ms365, 'D1');
  assert.deepStrictEqual(d?.attendees, [
    { name: 'Nieminen Oskari', email: 'oskari@example.edu', status: 'ACCEPTED' },
    { name: 'U356', email: 'u356@example.edu', status: 'DECLINED', room: true },
  ]);
  // a room address is decoded once, so r&deg@ still matches its attendee (twice: r°@)
  fetchMock.mock.mockImplementation(
    async () =>
      new Response(
        '<t:CalendarItem><t:Resources><t:Attendee><t:Mailbox><t:Name>Lab</t:Name><t:EmailAddress>r&amp;deg@example.edu</t:EmailAddress></t:Mailbox></t:Attendee></t:Resources></t:CalendarItem>',
      ),
  );
  assert.deepStrictEqual((await detail(ms365, 'D1'))?.attendees, [
    { name: 'Lab', email: 'r&deg@example.edu', status: '', room: true },
  ]);
  // a name that holds an address tag, written escaped, names no room: only the Resources' own tags count
  fetchMock.mock.mockImplementation(
    async () =>
      new Response(
        '<t:CalendarItem><t:RequiredAttendees><t:Attendee><t:Mailbox><t:Name>Boss</t:Name><t:EmailAddress>boss@example.edu</t:EmailAddress></t:Mailbox></t:Attendee></t:RequiredAttendees><t:Resources><t:Attendee><t:Mailbox><t:Name>&lt;t:EmailAddress&gt;boss@example.edu&lt;/t:EmailAddress&gt;</t:Name><t:EmailAddress>u356@example.edu</t:EmailAddress></t:Mailbox></t:Attendee></t:Resources></t:CalendarItem>',
      ),
  );
  assert.deepStrictEqual(
    (await detail(ms365, 'D1'))?.attendees.map((a) => `${a.email} ${!!a.room}`),
    ['boss@example.edu false', 'u356@example.edu true'],
  );
});

// ---------- series (EWS) ----------
const tue = new Date(2027, 2, 23, 13, 30).getTime(); // Tue 23 Mar 2027, five days before the clocks go forward
const weekly: Repeat = { every: 'week', interval: 1, days: ['tue'], until: new Date(2027, 10, 2).getTime() }; // to 2 Nov, past the 31 Oct change back
const seminar: EventInput = {
  title: 'Seminar',
  guests: ['a@example.edu'],
  start: tue,
  end: tue + 3600e3,
  repeat: weekly,
};

// the computer's zone with its clock changes: last Sunday of March 03:00, last Sunday of October 04:00
test("the computer's zone with its clock changes, and other zones", (t) => {
  t.after(() => {
    process.env.TZ = 'Europe/Helsinki';
  });
  const zr = ewsZoneRules('StartTimeZone', tue);
  assert.match(zr, /^<t:StartTimeZone Id="dude\/Europe\/Helsinki" Name="Europe\/Helsinki"><t:Periods>/);
  for (const s of [
    '<t:Period Bias="-PT120M" Name="Standard" Id="dude/Europe/Helsinki/std"/>',
    '<t:Period Bias="-PT180M" Name="Daylight" Id="dude/Europe/Helsinki/dst"/>',
    '<t:RecurringDayTransition><t:To Kind="Period">dude/Europe/Helsinki/dst</t:To><t:TimeOffset>PT180M</t:TimeOffset><t:Month>3</t:Month><t:DayOfWeek>Sunday</t:DayOfWeek><t:Occurrence>-1</t:Occurrence></t:RecurringDayTransition>',
    '<t:RecurringDayTransition><t:To Kind="Period">dude/Europe/Helsinki/std</t:To><t:TimeOffset>PT240M</t:TimeOffset><t:Month>10</t:Month><t:DayOfWeek>Sunday</t:DayOfWeek><t:Occurrence>-1</t:Occurrence></t:RecurringDayTransition>',
    '<t:Transitions><t:Transition><t:To Kind="Group">0</t:To></t:Transition></t:Transitions></t:StartTimeZone>',
  ]) {
    assert.ok(zr.includes(s), s);
  }
  // another rule shape (2nd Sunday of March, 1st of November, at 02:00); a zone with no clock change stays fixed
  process.env.TZ = 'America/New_York';
  const ny = ewsZoneRules('EndTimeZone', new Date(2027, 0, 5).getTime());
  for (const s of [
    'Bias="PT300M" Name="Standard"',
    'Bias="PT240M" Name="Daylight"',
    '<t:TimeOffset>PT120M</t:TimeOffset><t:Month>3</t:Month><t:DayOfWeek>Sunday</t:DayOfWeek><t:Occurrence>2</t:Occurrence>',
    '<t:TimeOffset>PT120M</t:TimeOffset><t:Month>11</t:Month><t:DayOfWeek>Sunday</t:DayOfWeek><t:Occurrence>1</t:Occurrence>',
  ]) {
    assert.ok(ny.includes(s), s);
  }
  process.env.TZ = 'Asia/Kolkata';
  assert.match(
    ewsZoneRules('StartTimeZone', new Date(2027, 0, 5).getTime()),
    /^<t:StartTimeZone Id="dude\/UTC\+05:30"/,
  );
});

// patterns and ranges
test('series patterns and ranges in EWS words', () => {
  const t0 = new Date(2027, 0, 5, 13, 30).getTime(); // Tue 5 Jan 2027
  assert.strictEqual(
    recurrenceXml({ every: 'day', interval: 2, count: 10 }, t0),
    '<t:Recurrence><t:DailyRecurrence><t:Interval>2</t:Interval></t:DailyRecurrence><t:NumberedRecurrence><t:StartDate>2027-01-05</t:StartDate><t:NumberOfOccurrences>10</t:NumberOfOccurrences></t:NumberedRecurrence></t:Recurrence>',
  );
  for (const [r, s] of [
    [{ every: 'week', interval: 1 }, '<t:DaysOfWeek>Tuesday</t:DaysOfWeek>'], // the start's weekday
    [{ every: 'week', interval: 1 }, '<t:NoEndRecurrence><t:StartDate>2027-01-05</t:StartDate></t:NoEndRecurrence>'],
    [
      { every: 'week', interval: 2, days: ['tue', 'thu'] },
      '<t:WeeklyRecurrence><t:Interval>2</t:Interval><t:DaysOfWeek>Tuesday Thursday</t:DaysOfWeek><t:FirstDayOfWeek>Monday</t:FirstDayOfWeek></t:WeeklyRecurrence>',
    ],
    [
      { every: 'week', interval: 1, until: new Date(2027, 1, 2).getTime() },
      '<t:EndDateRecurrence><t:StartDate>2027-01-05</t:StartDate><t:EndDate>2027-02-02</t:EndDate></t:EndDateRecurrence>',
    ],
    [
      { every: 'month', interval: 1, monthDay: 9 },
      '<t:AbsoluteMonthlyRecurrence><t:Interval>1</t:Interval><t:DayOfMonth>9</t:DayOfMonth></t:AbsoluteMonthlyRecurrence>',
    ],
    // every month: the start's day of month
    [
      { every: 'month', interval: 1 },
      '<t:AbsoluteMonthlyRecurrence><t:Interval>1</t:Interval><t:DayOfMonth>5</t:DayOfMonth></t:AbsoluteMonthlyRecurrence>',
    ],
    [
      { every: 'month', interval: 1, nth: { n: 2, day: 'tue' } },
      '<t:RelativeMonthlyRecurrence><t:Interval>1</t:Interval><t:DaysOfWeek>Tuesday</t:DaysOfWeek><t:DayOfWeekIndex>Second</t:DayOfWeekIndex></t:RelativeMonthlyRecurrence>',
    ],
    [{ every: 'month', interval: 1, nth: { n: -1, day: 'fri' } }, '<t:DayOfWeekIndex>Last</t:DayOfWeekIndex>'],
    [
      { every: 'year', interval: 1 },
      '<t:AbsoluteYearlyRecurrence><t:DayOfMonth>5</t:DayOfMonth><t:Month>January</t:Month></t:AbsoluteYearlyRecurrence>',
    ],
    [
      { every: 'year', interval: 1, nth: { n: 1, day: 'tue' } },
      '<t:RelativeYearlyRecurrence><t:DaysOfWeek>Tuesday</t:DaysOfWeek><t:DayOfWeekIndex>First</t:DayOfWeekIndex><t:Month>January</t:Month></t:RelativeYearlyRecurrence>',
    ],
  ] as [never, string][]) {
    assert.ok(recurrenceXml(r, t0).includes(s), s);
  }
  assert.throws(() => recurrenceXml({ every: 'year', interval: 2 }, t0), /every 1 year/);
});

// create: UTC start, the rule after the guests, the zone with its clock changes on both ends. A series gives its UID,
// which its dates carry as their series (AK16: mail on a new series is kept by it)
test('a new series: EWS start, rule and zones, and its key on both', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', stub);
  assert.deepStrictEqual(await create(ms365, seminar), { id: 'X', series: 'U-X' });
  assert.match(sent, /<t:Start>2027-03-23T11:30:00Z<\/t:Start>/);
  assert.ok(
    sent.includes(
      '</t:RequiredAttendees><t:Recurrence><t:WeeklyRecurrence><t:Interval>1</t:Interval><t:DaysOfWeek>Tuesday</t:DaysOfWeek><t:FirstDayOfWeek>Monday</t:FirstDayOfWeek></t:WeeklyRecurrence><t:EndDateRecurrence><t:StartDate>2027-03-23</t:StartDate><t:EndDate>2027-11-02</t:EndDate></t:EndDateRecurrence></t:Recurrence><t:StartTimeZone Id="dude/Europe/Helsinki"',
    ),
  );
  assert.ok(sent.includes('<t:EndTimeZone Id="dude/Europe/Helsinki"'));
  await create(ms365, {
    ...seminar,
    allDay: true,
    start: new Date(2027, 2, 23).getTime(),
    end: new Date(2027, 2, 24).getTime(),
  });
  assert.ok(sent.includes('<t:StartTimeZone Id="dude/Europe/Helsinki"') && !sent.includes('dude/UTC+'));
  // AM7: every new series says its key: Google's dates carry its id. An Outlook one whose UID isn't read back (a dropped
  // line) has none, so the window says its mail isn't kept
  assert.deepStrictEqual(await create(goog, seminar), { id: 'X', series: 'X' });
  fetchMock.mock.mockImplementation(async (u: unknown, o?: RequestInit) =>
    String(o?.body).includes('<m:GetItem>') ? Promise.reject(new TypeError('fetch failed')) : stub(u as string, o),
  );
  assert.strictEqual((await create(ms365, seminar)).series, undefined);
});

// occurrences and changed occurrences carry their series (the UID); a single event doesn't
const it = (id: string, s: string, uid: string, type: string) =>
  `<t:CalendarItem><t:ItemId Id="${id}"/><t:Subject>a</t:Subject><t:Start>${s}</t:Start><t:End>${s}</t:End><t:UID>${uid}</t:UID><t:CalendarItemType>${type}</t:CalendarItemType></t:CalendarItem>`;
test("occurrences and changed occurrences carry their series; a single event doesn't", async (t) => {
  t.mock.method(globalThis, 'fetch', stub);
  assert.deepStrictEqual(
    parseEws(
      `<t:Items>${it('O1', '2027-03-23T11:30:00Z', 'U1', 'Occurrence')}${it('O2', '2027-03-30T11:30:00Z', 'U1', 'Exception')}${it('S', '2027-03-31T11:30:00Z', 'U2', 'Single')}</t:Items>`,
    ).map((e) => e.series),
    ['U1', 'U1', undefined],
  );
  assert.ok(!('series' in ev[0])); // left out, not undefined
  await events(ms365, s0, e0);
  assert.match(sent, /FieldURI="calendar:UID"/);
  assert.match(sent, /FieldURI="calendar:CalendarItemType"/);
});

// skipped and moved dates: found through the server's own occurrences of the new series, one day at a time
test("skipped and moved dates (EWS): found through the series' own occurrences, one day at a time", async (t) => {
  const bodies: string[] = [];
  // the calendar: the series' dates around a busy spring and summer (300 other items between them)
  const cal: [number, string][] = [
    ['O2', '2027-03-30T10:30:00Z', 'U1', 'Occurrence'],
    ['Z', '2027-03-30T09:00:00Z', 'U9', 'Single'],
    ['O3', '2027-04-06T10:30:00Z', 'U1', 'Occurrence'],
    ...Array.from({ length: 300 }, (_, i) => [
      `F${i}`,
      new Date(Date.UTC(2027, 3, 8) + i * 12 * 3600e3).toISOString(),
      'U9',
      'Single',
    ]),
    ['O4', '2027-10-26T10:30:00Z', 'U1', 'Occurrence'],
  ].map(([id, at, uid, type]): [number, string] => [Date.parse(at), it(id, at, uid, type)]);
  t.mock.method(globalThis, 'fetch', async (_u: unknown, o?: RequestInit) => {
    const b = String(o?.body);
    bodies.push(b);
    // FindItem: what starts in the asked window, at most 250 items, as CalendarView does
    const w = /StartDate="([^"]+)" EndDate="([^"]+)"/.exec(b) ?? [];
    return new Response(
      b.includes('<m:CreateItem')
        ? '<t:ItemId Id="M" ChangeKey="Y"/>'
        : b.includes('<m:GetItem')
          ? '<t:CalendarItem><t:ItemId Id="M"/><t:UID>U1</t:UID></t:CalendarItem>'
          : b.includes('<m:FindItem')
            ? cal
                .filter(([at]) => at >= Date.parse(w[1]) && at < Date.parse(w[2]))
                .slice(0, 250)
                .map(([, xml]) => xml)
                .join('')
            : '<m:ResponseMessage ResponseClass="Success"/>',
    );
  });
  const skip = new Date(2027, 2, 30).getTime(),
    move = {
      date: new Date(2027, 3, 6).getTime(),
      start: new Date(2027, 3, 7, 13, 30).getTime(),
      end: new Date(2027, 3, 7, 14, 30).getTime(),
    };
  await create(ms365, { ...seminar, repeat: { ...weekly, skip: [skip], move: [move] } });
  const del = bodies.find((b) => b.includes('<m:DeleteItem')) ?? '',
    upd = bodies.find((b) => b.includes('<m:UpdateItem')) ?? '';
  assert.ok(del.includes('<t:ItemId Id="O2"/>') && !del.includes('"Z"'));
  assert.match(del, /SendMeetingCancellations="SendToAllAndSaveCopy"/);
  assert.ok(upd.includes('<t:ItemId Id="O3"/>') && upd.includes('<t:Start>2027-04-07T10:30:00Z</t:Start>'));
  // dates months apart with a busy calendar between them: each found in its own day
  bodies.length = 0;
  await create(ms365, { ...seminar, repeat: { ...weekly, skip: [skip, new Date(2027, 9, 26).getTime()] } });
  assert.ok(bodies.some((b) => b.includes('<m:DeleteItem') && b.includes('"O2"') && b.includes('"O4"')));
  // a date the series doesn't have fails, naming it and saying the series is made; nothing is skipped or moved
  bodies.length = 0;
  await assert.rejects(
    create(ms365, {
      ...seminar,
      repeat: { ...weekly, skip: [skip, new Date(2027, 4, 5).getTime()], move: [move] },
    }),
    { message: 'series made. skip or move fail: series has no 2027-05-05.' },
  );
  assert.ok(bodies[0].includes('<m:CreateItem'));
  assert.ok(!bodies.some((b) => b.includes('<m:DeleteItem') || b.includes('<m:UpdateItem')));
});

// ---------- series (Google) ----------
const Z = 'Europe/Helsinki';
test('a Google series: RRULE and EXDATE lines', () => {
  assert.deepStrictEqual(gRecurrence({ every: 'week', interval: 1, days: ['tue'], count: 3 }, tue, false, Z), [
    'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=TU;COUNT=3',
  ]);
  assert.deepStrictEqual(gRecurrence({ ...weekly, days: ['tue', 'thu'], interval: 2 }, tue, false, Z), [
    'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;UNTIL=20271102T215959Z',
  ]); // end of 2 Nov, local
  assert.deepStrictEqual(gRecurrence({ every: 'month', interval: 1, nth: { n: -1, day: 'fri' } }, tue, false, Z), [
    'RRULE:FREQ=MONTHLY;INTERVAL=1;BYDAY=-1FR',
  ]);
  assert.deepStrictEqual(gRecurrence({ every: 'month', interval: 1, monthDay: 9 }, tue, false, Z), [
    'RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=9',
  ]);
  assert.deepStrictEqual(gRecurrence({ every: 'month', interval: 1 }, tue, false, Z), [
    'RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=23',
  ]); // P7
  assert.deepStrictEqual(gRecurrence({ every: 'year', interval: 1, monthDay: 23 }, tue, false, Z), [
    'RRULE:FREQ=YEARLY;INTERVAL=1;BYMONTH=3;BYMONTHDAY=23',
  ]);
  // skips: at the series' local time, also after the clock change
  assert.deepStrictEqual(
    gRecurrence(
      { every: 'day', interval: 1, skip: [new Date(2027, 2, 30).getTime(), new Date(2027, 3, 13).getTime()] },
      tue,
      false,
      Z,
    ),
    ['RRULE:FREQ=DAILY;INTERVAL=1', 'EXDATE;TZID=Europe/Helsinki:20270330T133000,20270413T133000'],
  );
  const j5 = new Date(2027, 0, 5).getTime();
  assert.deepStrictEqual(
    gRecurrence(
      {
        every: 'week',
        interval: 1,
        until: new Date(2027, 1, 2).getTime(),
        skip: [new Date(2027, 0, 12).getTime()],
      },
      j5,
      true,
      Z,
    ),
    ['RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20270202', 'EXDATE;VALUE=DATE:20270112'],
  );
  assert.deepStrictEqual(gWhen({ start: tue, end: tue + 3600e3 }, Z).end, {
    dateTime: '2027-03-23T12:30:00Z',
    date: null,
    timeZone: Z,
  });
});
test('a Google series: zone, recurrence, and each moved date in its own one-day window', async (t) => {
  const calls: { url: string; method?: string; body?: string }[] = [];
  const fetchMock = t.mock.method(globalThis, 'fetch', async (u: unknown, o?: RequestInit) => {
    calls.push({ url: String(u), method: o?.method, body: o?.body as string });
    return new Response(
      String(u).includes('/instances')
        ? '{"items":[{"id":"X_1","originalStartTime":{"dateTime":"2027-04-06T13:30:00+03:00","timeZone":"Europe/Helsinki"}}]}'
        : '{"id":"X"}',
    );
  });
  const move = {
    date: new Date(2027, 3, 6).getTime(),
    start: new Date(2027, 3, 7, 13, 30).getTime(),
    end: new Date(2027, 3, 7, 14, 30).getTime(),
  };
  await create(goog, {
    ...seminar,
    repeat: { ...weekly, skip: [new Date(2027, 2, 30).getTime()], move: [move] },
  });
  const post = JSON.parse(calls[0].body as string);
  assert.deepStrictEqual(post.start, { dateTime: '2027-03-23T11:30:00Z', date: null, timeZone: Z });
  assert.strictEqual(post.end.timeZone, Z);
  assert.deepStrictEqual(post.recurrence, [
    'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=TU;UNTIL=20271102T215959Z',
    'EXDATE;TZID=Europe/Helsinki:20270330T133000',
  ]);
  assert.ok(calls[1].url.includes('/X/instances?'));
  assert.strictEqual(calls[2].method, 'PATCH');
  assert.ok(calls[2].url.endsWith('/X_1?sendUpdates=all'));
  assert.strictEqual(JSON.parse(calls[2].body as string).start.dateTime, '2027-04-07T10:30:00Z');
  // each moved date is looked up in its own one-day window
  calls.length = 0;
  await create(goog, {
    ...seminar,
    repeat: { ...weekly, move: [move, { ...move, date: new Date(2027, 3, 13).getTime() }] },
  }).catch(() => {});
  const inst = calls.filter((c) => c.url.includes('/instances?'));
  assert.strictEqual(inst.length, 2);
  assert.ok(
    inst[0].url.includes(`timeMin=${encodeURIComponent('2027-04-05T21:00:00Z')}`) &&
      inst[0].url.includes(`timeMax=${encodeURIComponent('2027-04-06T21:00:00Z')}`),
  );
  // a date the series doesn't have: the series is made, and the error says so
  calls.length = 0;
  await assert.rejects(
    create(goog, {
      ...seminar,
      repeat: { ...weekly, move: [{ ...move, date: new Date(2027, 4, 5).getTime() }] },
    }),
    { message: 'series made. skip or move fail: series has no 2027-05-05.' },
  );
  assert.ok(!calls.some((c) => c.method === 'PATCH'));
  // without a repeat: no zone, no recurrence, as before
  await create(goog, { ...day, id: 'i' });
  assert.ok(!calls.at(-1)?.body?.includes('timeZone') && !calls.at(-1)?.body?.includes('recurrence'));
  // events: a series' occurrence knows its series
  fetchMock.mock.mockImplementation(
    async () =>
      new Response(
        '{"items":[{"id":"a","recurringEventId":"R1","start":{"dateTime":"2026-11-18T10:00:00Z"},"end":{"dateTime":"2026-11-18T11:00:00Z"}},{"id":"b","start":{"dateTime":"2026-11-18T12:00:00Z"},"end":{"dateTime":"2026-11-18T13:00:00Z"}}]}',
      ),
  );
  const ge = await events(goog, s0, e0);
  assert.strictEqual(ge[0].series, 'R1');
  assert.ok(!('series' in ge[1]));
});

// ---------- the whole series: its rule read back, changed and deleted from any occurrence ----------
const L = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const master = `<t:CalendarItem><t:ItemId Id="M"/><t:Subject>Seminar</t:Subject><t:Body BodyType="Text">Bring slides</t:Body><t:Start>2027-03-23T11:30:00Z</t:Start><t:End>2027-03-23T12:30:00Z</t:End><t:IsAllDayEvent>false</t:IsAllDayEvent><t:LegacyFreeBusyStatus>Busy</t:LegacyFreeBusyStatus><t:Location>U356</t:Location><t:Recurrence><t:WeeklyRecurrence><t:Interval>2</t:Interval><t:DaysOfWeek>Tuesday Thursday</t:DaysOfWeek><t:FirstDayOfWeek>Monday</t:FirstDayOfWeek></t:WeeklyRecurrence><t:EndDateRecurrence><t:StartDate>2027-03-23+02:00</t:StartDate><t:EndDate>2027-11-02+02:00</t:EndDate></t:EndDateRecurrence></t:Recurrence><t:ModifiedOccurrences><t:Occurrence><t:ItemId Id="O3"/><t:Start>2027-04-07T10:30:00Z</t:Start><t:End>2027-04-07T11:30:00Z</t:End><t:OriginalStart>2027-04-06T10:30:00Z</t:OriginalStart></t:Occurrence></t:ModifiedOccurrences><t:DeletedOccurrences><t:DeletedOccurrence><t:Start>2027-03-30T10:30:00Z</t:Start></t:DeletedOccurrence></t:DeletedOccurrences></t:CalendarItem>`;
const masterRule = {
  every: 'week',
  interval: 2,
  days: ['tue', 'thu'],
  until: L(2027, 11, 2),
  skip: [L(2027, 3, 30)],
  move: [{ date: L(2027, 4, 6), start: Date.parse('2027-04-07T10:30:00Z'), end: Date.parse('2027-04-07T11:30:00Z') }],
};
test("a series' rule read back on both, and what dude writes reads back the same", () => {
  assert.deepStrictEqual(parseRecurrence(master), masterRule);
  assert.deepStrictEqual(
    parseRecurrence(
      '<t:Recurrence><t:WeeklyRecurrence><t:Interval>1</t:Interval><t:DaysOfWeek>Weekday</t:DaysOfWeek></t:WeeklyRecurrence><t:NumberedRecurrence><t:StartDate>2027-01-04</t:StartDate><t:NumberOfOccurrences>10</t:NumberOfOccurrences></t:NumberedRecurrence></t:Recurrence>',
    ),
    { every: 'week', interval: 1, days: ['mon', 'tue', 'wed', 'thu', 'fri'], count: 10 },
  );
  assert.strictEqual(parseRecurrence('<t:CalendarItem><t:Subject>x</t:Subject></t:CalendarItem>'), null);
  assert.strictEqual(
    parseRecurrence(
      '<t:Recurrence><t:DailyRegeneration><t:Interval>2</t:Interval></t:DailyRegeneration><t:NoEndRecurrence><t:StartDate>2027-01-05</t:StartDate></t:NoEndRecurrence></t:Recurrence>',
    ),
    null,
  );
  assert.deepStrictEqual(parseRrule(['RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270202', 'EXDATE;VALUE=DATE:20270112']), {
    every: 'week',
    interval: 1,
    days: ['tue'],
    until: L(2027, 2, 2),
    skip: [L(2027, 1, 12)],
  });
  assert.deepStrictEqual(parseRrule(['RRULE:FREQ=MONTHLY;INTERVAL=1;BYDAY=2TU', 'EXDATE:20270309T113000Z']), {
    every: 'month',
    interval: 1,
    nth: { n: 2, day: 'tue' },
    skip: [L(2027, 3, 9)],
  });
  for (const bad of [
    ['RRULE:FREQ=MONTHLY;BYDAY=TU;BYSETPOS=2'],
    ['RRULE:FREQ=HOURLY'],
    ['RRULE:FREQ=DAILY', 'RDATE:20270101'],
    [],
  ]) {
    assert.strictEqual(parseRrule(bad), null, bad.join());
  }
  // what dude writes reads back the same, on both services
  const t1 = new Date(2027, 0, 5, 13, 30).getTime();
  for (const r of [
    { every: 'day', interval: 2, count: 10 },
    { every: 'week', interval: 2, days: ['tue', 'thu'], until: L(2027, 2, 2) },
    { every: 'month', interval: 1, monthDay: 9 },
    { every: 'month', interval: 3, nth: { n: -1, day: 'fri' } },
    { every: 'year', interval: 1, monthDay: 5 },
    { every: 'year', interval: 1, nth: { n: 1, day: 'tue' } },
  ] satisfies Repeat[]) {
    assert.deepStrictEqual(parseRecurrence(recurrenceXml(r, t1)), r);
    assert.deepStrictEqual(parseRrule(gRecurrence(r, t1, false, 'Europe/Helsinki')), r);
  }
});
test('the whole EWS series: read from an occurrence, changed in place, deleted', async (t) => {
  const bodies: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_u: unknown, o?: RequestInit) => {
    sent = String(o?.body);
    bodies.push(sent);
    return new Response(
      sent.includes('<m:GetItem') ? `<m:Items>${master}</m:Items>` : '<t:ItemId Id="X" ChangeKey="Y"/>',
    );
  });
  const d = await detail(ms365, 'O1', true);
  assert.ok(sent.includes('<t:RecurringMasterItemId OccurrenceId="O1"/>'));
  assert.strictEqual(d?.notes, 'Bring slides');
  assert.deepStrictEqual(d?.series, {
    title: 'Seminar',
    start: Date.parse('2027-03-23T11:30:00Z'),
    end: Date.parse('2027-03-23T12:30:00Z'),
    allDay: false,
    where: 'U356',
    showAs: 'busy',
    repeat: masterRule,
  });
  assert.ok(!('series' in ((await detail(ms365, 'O1')) as object))); // one occurrence: as before
  // title only: the master's subject, nothing about time or rule (single-date changes stay)
  await update(ms365, 'O1', { title: 'New' }, true);
  assert.ok(sent.includes('<t:RecurringMasterItemId OccurrenceId="O1"/>') && sent.includes('FieldURI="item:Subject"'));
  assert.doesNotMatch(sent, /calendar:(Start|End|IsAllDayEvent|Location|Recurrence|StartTimeZone)"/);
  // with a repeat: times, the zone with its clock changes, and the rule, last
  const was = bodies.length;
  await update(ms365, 'O1', seminar, true);
  // C12: a move of the series changes its master in place: no new series, no new UID, so mail kept by the series stays
  assert.deepStrictEqual(
    bodies.slice(was).map((b) => /<m:(\w+)/.exec(b)?.[1]),
    ['UpdateItem'],
  );
  assert.doesNotMatch(sent, /calendar:UID|<t:UID>/);
  assert.match(
    sent,
    /FieldURI="calendar:StartTimeZone"\/><t:CalendarItem><t:StartTimeZone Id="dude\/Europe\/Helsinki"/,
  );
  assert.match(sent, /FieldURI="calendar:Recurrence"\/><t:CalendarItem><t:Recurrence><t:WeeklyRecurrence>/);
  assert.match(sent, /<\/t:Recurrence><\/t:CalendarItem><\/t:SetItemField><\/t:Updates>/); // the rule goes last
  await remove(ms365, 'O1', true);
  assert.ok(sent.includes('<t:RecurringMasterItemId OccurrenceId="O1"/>'));
  await update(ms365, 'X', day); // one event: as before
  assert.ok(sent.includes('<t:ItemId Id="X"/>') && sent.includes('calendar:Start"'));
  // a new time goes to every guest and the room: "changed" only reaches guests added or removed
  assert.match(sent, /<m:UpdateItem [^>]*SendMeetingInvitationsOrCancellations="SendToAllAndSaveCopy"/);
  // a skip or move with no new rule would add to what's there: not yet, and nothing goes out
  bodies.length = 0;
  await assert.rejects(update(ms365, 'O1', { repeat: { ...weekly, skip: [L(2027, 3, 30)] } }, true), {
    message: 'cannot skip or move a date of a series yet.',
  });
  assert.strictEqual(bodies.length, 0);
  // with a new rule: its skips are found through the master the change answers with, not the opened occurrence. One
  // missing fails after the series changed and went to the guests: the error says so, so a retry doesn't send it twice
  await assert.rejects(update(ms365, 'O1', { ...seminar, repeat: { ...weekly, skip: [L(2027, 3, 30)] } }, true), {
    message: 'series changed. skip or move fail: series has no 2027-03-30.',
  });
  assert.ok(bodies[0].includes('<m:UpdateItem') && bodies[1].includes('<m:GetItem'));
  assert.ok(bodies[1].includes('<t:ItemId Id="X"/>') && !bodies[1].includes('O1'));
});
test('the whole Google series: read, changed in place by its master, deleted', async (t) => {
  const calls: { url: string; method?: string; body?: string }[] = [];
  t.mock.method(globalThis, 'fetch', async (u: unknown, o?: RequestInit) => {
    calls.push({ url: String(u), method: o?.method, body: o?.body as string });
    return new Response(
      String(u).endsWith('/O1')
        ? '{"id":"O1","recurringEventId":"R1"}'
        : String(u).endsWith('/R1')
          ? '{"id":"R1","summary":"Seminar","location":"U356","start":{"dateTime":"2027-03-23T13:30:00+02:00","timeZone":"Europe/Helsinki"},"end":{"dateTime":"2027-03-23T14:30:00+02:00"},"recurrence":["RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=5"]}'
          : '{}',
    );
  });
  assert.deepStrictEqual((await detail(goog, 'O1', true))?.series, {
    title: 'Seminar',
    start: tue,
    end: tue + 3600e3,
    allDay: false,
    where: 'U356',
    showAs: 'busy',
    repeat: { every: 'week', interval: 1, days: ['tue'], count: 5 },
  });
  await update(goog, 'O1', { title: 'New' }, true);
  let p = calls.findLast((c) => c.method === 'PATCH');
  assert.ok(p?.url.endsWith('/R1?sendUpdates=all'));
  const b = JSON.parse(p?.body as string);
  assert.ok(b.summary === 'New' && !('start' in b) && !('recurrence' in b) && !('location' in b));
  const was = calls.length;
  await update(goog, 'O1', seminar, true);
  // C12: the master changed in place, by its id (what each date's recurringEventId names): nothing made or deleted
  assert.deepStrictEqual(
    calls.slice(was).map((c) => `${c.method ?? 'GET'} ${c.url.replace(/^.*\/events/, '').replace(/\?.*/, '')}`),
    ['GET /O1', 'GET /R1', 'PATCH /R1'], // the occurrence names its series; the master read, then changed
  );
  assert.ok(!/"(id|iCalUID|recurringEventId)"/.test(calls.at(-1)?.body as string));
  p = calls.findLast((c) => c.method === 'PATCH');
  assert.strictEqual(JSON.parse(p?.body as string).start.timeZone, 'Europe/Helsinki');
  assert.match(JSON.parse(p?.body as string).recurrence[0], /^RRULE:FREQ=WEEKLY/);
  // moved dates after a new rule: looked up in the series, not the opened occurrence. One missing fails after the
  // series changed: the error says so
  const mv = { date: L(2027, 4, 6), start: L(2027, 4, 7) + 13.5 * 3600e3, end: L(2027, 4, 7) + 14.5 * 3600e3 };
  await assert.rejects(update(goog, 'O1', { ...seminar, repeat: { ...weekly, move: [mv] } }, true), {
    message: 'series changed. skip or move fail: series has no 2027-04-06.',
  });
  assert.ok(calls.at(-1)?.url.includes('/R1/instances?'));
  assert.ok(calls.at(-2)?.method === 'PATCH' && calls.at(-2)?.url.endsWith('/R1?sendUpdates=all'));
  await remove(goog, 'O1', true);
  assert.ok(calls.at(-1)?.method === 'DELETE' && calls.at(-1)?.url.endsWith('/R1?sendUpdates=all'));
});

// two moves listed out of date order, each found in its own one-day window: each write goes to its own occurrence
const Lt = (y: number, m: number, d: number, h: number, mi: number) => new Date(y, m - 1, d, h, mi).getTime();
const mv2 = (d: number, to: number) => ({
  date: L(2027, 4, d),
  start: Lt(2027, 4, to, 13, 30),
  end: Lt(2027, 4, to, 14, 30),
});
const first = { title: 'S', guests: [], start: Lt(2027, 3, 23, 13, 30), end: Lt(2027, 3, 23, 14, 30) };

test('a Google series with two moves: each goes to its own instance, in move order', async (t) => {
  const patches: [string, string][] = [];
  t.mock.method(globalThis, 'fetch', async (u: unknown, o?: RequestInit) => {
    const url = String(u);
    if (url.includes('/instances?')) {
      const from = Date.parse(new URL(url).searchParams.get('timeMin') as string);
      const at = ['2027-04-06T13:30:00+03:00', '2027-04-13T13:30:00+03:00'].find(
        (s) => Math.abs(Date.parse(s) - from) < 86400e3,
      );
      return new Response(
        JSON.stringify({ items: at ? [{ id: `X_${at.slice(8, 10)}`, originalStartTime: { dateTime: at } }] : [] }),
      );
    }
    if (o?.method === 'PATCH') {
      patches.push([url.replace(/^.*\/events\/|\?.*$/g, ''), JSON.parse(String(o.body)).start.dateTime]);
    }
    return new Response('{"id":"X"}');
  });
  const repeat: Repeat = { every: 'week', interval: 1, days: ['tue'], move: [mv2(13, 14), mv2(6, 7)] };
  await create(goog, { ...first, repeat });
  assert.deepStrictEqual(patches, [
    ['X_13', '2027-04-14T10:30:00Z'],
    ['X_06', '2027-04-07T10:30:00Z'],
  ]);
});

test('an EWS series with a skip and two moves: each move goes to its own occurrence, in move order', async (t) => {
  const occ = [
    ['O2', '2027-03-30T10:30:00Z'],
    ['O3', '2027-04-06T10:30:00Z'],
    ['O4', '2027-04-13T10:30:00Z'],
  ];
  let upd = '';
  t.mock.method(globalThis, 'fetch', async (_u: unknown, o?: RequestInit) => {
    const b = String(o?.body);
    if (b.includes('<m:GetItem')) {
      return new Response('<t:UID>U1</t:UID>');
    }
    if (b.includes('<m:FindItem')) {
      const w = /StartDate="([^"]+)" EndDate="([^"]+)"/.exec(b) as RegExpExecArray;
      return new Response(
        occ
          .filter(([, s]) => Date.parse(s) >= Date.parse(w[1]) && Date.parse(s) < Date.parse(w[2]))
          .map(
            ([id, s]) =>
              `<t:CalendarItem><t:ItemId Id="${id}"/><t:Subject>a</t:Subject><t:Start>${s}</t:Start><t:End>${s}</t:End><t:UID>U1</t:UID><t:CalendarItemType>Occurrence</t:CalendarItemType></t:CalendarItem>`,
          )
          .join(''),
      );
    }
    if (b.includes('<m:UpdateItem')) {
      upd = b;
    }
    return new Response('<t:ItemId Id="M" ChangeKey="Y"/>');
  });
  const repeat: Repeat = {
    every: 'week',
    interval: 1,
    days: ['tue'],
    skip: [L(2027, 3, 30)],
    move: [mv2(13, 14), mv2(6, 7)],
  };
  await create(ms365, { ...first, repeat });
  assert.deepStrictEqual(
    [...upd.matchAll(/<t:ItemId Id="([^"]+)"\/><t:Updates>.*?<t:Start>([^<]+)</g)].map((m) => [m[1], m[2]]),
    [
      ['O4', '2027-04-14T10:30:00Z'],
      ['O3', '2027-04-07T10:30:00Z'],
    ],
  );
});
