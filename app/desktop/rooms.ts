// Your organisation's bookable rooms (Microsoft, calendar connected): every room of every room list, kept a day
// in memory and on disk, and which of them are free over an event's times.
import fs from 'node:fs';
import path from 'node:path';
import type { Person } from '../web/api.ts';
import { DAY } from './calshared.ts';
import { ews, tag, x } from './ews.ts';
import { accountFile, writeJson } from './files.ts';
import type { Acct } from './oauth.ts';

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

// in a folder of their own: dir/rooms-x@y.json is the folder lists of an account named rooms-x@y (lists.ts)
const roomsFile = (email: string) => roomsDir && accountFile(path.join(roomsDir, 'rooms'), email, '.json');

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
