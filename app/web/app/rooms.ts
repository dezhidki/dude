// ---------- rooms (an event's where) ----------
// The organisation's rooms the where names, with their free/busy for the event's time, and the rooms booked
// from here before. The list sits under the field, as people.ts's does.

import type { Person } from '../api.ts';
import { errText } from '../errors.ts';
import { occurrences } from '../repeat.ts';
import { matchRooms, roomLead, sameRoom } from '../rooms.ts';
import { eventTimes, lastDay, noEnd } from './calendar.ts';
import { meAddr } from './compose.ts';
import { B, change, LS, now, S, type SuggHint, toast } from './core.ts';
import { askSoon, closeSugg, type Src } from './people.ts';

let rooms: { for: string; list: Person[] } | null = null, // for an account and calendar link: sign-out keeps the window
  roomsAsked: string | null = null,
  lastAsk = '', // the rooms and time free/busy was last asked for
  lastForm: typeof S.eventForm = null; // the event form the free/busy answers are for
/** the rooms' free/busy answers, by `address|start|end` */
const roomFree = new Map<string, 'free' | 'busy'>();

/** signed out: the next account asks for its own rooms, even while the last one's ask never answers */
export function forgetRooms() {
  roomsAsked = null;
}

/** rooms booked from here, newest first, per account: an empty where offers them */
export const recentRooms = () => LS.get<Person[]>(`rooms:${meAddr()}`, []);

export function rememberRoom(r: Person) {
  const a = r.address.toLowerCase();
  LS.cache(`rooms:${meAddr()}`, [r, ...recentRooms().filter((x) => x.address.toLowerCase() !== a)].slice(0, 8));
}

/** An event's where: the organisation's rooms its text names (empty: the rooms booked before), free first, busy last. */
export function roomSuggest(el: HTMLInputElement) {
  const f = S.eventForm,
    q = el.value.trim();
  if (f !== lastForm) {
    lastForm = f; // a new form asks afresh: a room booked since then reads busy
    roomFree.clear();
    lastAsk = '';
  }
  if (!f || f.kind === 'local' || (f.room && el.value === f.room.name)) {
    return closeSugg(); // an event kept here books nothing; a room just taken: its name is the text
  }
  // per account and calendar link: a list asked before Connect Calendar is empty
  const me = `${S.account?.email ?? ''}|${!!S.cal.status?.connected}`;
  if (rooms?.for !== me) {
    if (roomsAsked !== me) {
      roomsAsked = me;
      B.calRooms()
        .then((list) => {
          if (roomsAsked !== me) {
            return; // another account or calendar link since: its own ask is under way
          }
          rooms = { for: me, list };
          if (document.activeElement === el) {
            change(() => roomSuggest(el));
          }
        })
        .catch(() => {
          if (roomsAsked === me) {
            roomsAsked = null; // the next keystroke asks again
          }
        });
    }
    return closeSugg();
  }
  const byAddr = new Map(rooms.list.map((r) => [r.address.toLowerCase(), r]));
  const shown = q
    ? matchRooms(rooms.list, q)
    : recentRooms() // still in the organisation's list, by its name now
        .map((r) => byAddr.get(r.address.toLowerCase()))
        .filter((r): r is Person => !!r);
  if (!shown.length || document.activeElement !== el) {
    return closeSugg();
  }
  const tm = eventTimes(f),
    rule = JSON.stringify(tm.repeat ?? null),
    booked = (r: Person) => !!f.roomWas && sameRoom(r, f.roomWas), // by this event: it would read busy, so it's never asked
    key = (r: Person) => `${r.address.toLowerCase()}|${tm.start}|${tm.end}|${rule}`,
    rank = (h: SuggHint) => (h.hint === 'free.' ? 0 : h.hint === 'busy.' ? 2 : 1);
  // rooms with more typed words starting a word first; then what's known: free, unknown, busy; by name within each
  const lead = (h: { room: Person }) => roomLead(h.room.name, q);
  const rows = () =>
    shown
      .map((r) => {
        const v = tm.ok && !booked(r) ? roomFree.get(key(r)) : undefined;
        return { label: r.name, hint: v ? `${v}.` : '', insert: r.name, room: r };
      })
      .sort((a, b) => lead(b) - lead(a) || rank(a) - rank(b));
  // the highlighted room, by address: never another room by place
  const follow = (l: { room: Person }[]) => {
    const h = S.sugg?.el === el ? S.sugg.items[S.sugg.i] : undefined,
      at = h && 'insert' in h ? h.room?.address : undefined;
    return at ? l.findIndex((x) => x.room.address === at) : -1;
  };
  const items = rows();
  // nothing highlighted at first, nor once the room is gone: Enter or Tab take a room only once ↑ ↓ pick it
  S.sugg = { el, start: 0, end: el.value.length, items, i: follow(items) };
  askSoon();
  const addrs = (l: (Person | SuggHint)[]) =>
    l
      .map((h) => ('insert' in h ? h.room?.address : h.address))
      .sort()
      .join();
  const spans =
    tm.repeat && !noEnd(tm.repeat)
      ? occurrences({ start: tm.start, end: tm.end, allDay: tm.allDay, repeat: tm.repeat }, Infinity, lastDay()).filter(
          (o) => o.end > now(),
        )
      : undefined; // every date still to come; past ones don't count
  const asking = shown.filter((r) => !booked(r)),
    ask = asking.filter((r) => !roomFree.has(key(r))),
    sig = `${addrs(asking)}|${tm.start}|${tm.end}|${rule}`,
    free = B.calRoomsFree;
  if (!tm.ok || !ask.length || sig === lastAsk || noEnd(tm.repeat) || (spans && !spans.length)) {
    return; // asked already for these rooms and time, even if still waiting, failed or answered in part; no end: save refuses
  }
  askSoon(async () => {
    lastAsk = sig;
    const got = await free(
      ask.map((r) => r.address),
      tm.start,
      tm.end,
      spans, // every date to come
    ).catch((e): Record<string, 'free' | 'busy'> => {
      if (lastAsk === sig) {
        lastAsk = ''; // the next change asks again
      }
      toast(`room check fail: ${errText(e)}`);
      return {};
    });
    ask.forEach((r) => {
      const v = got[r.address.toLowerCase()];
      if (v) {
        roomFree.set(key(r), v);
      }
    });
    const sg = S.sugg;
    if (document.activeElement !== el || !sg || sg.el !== el || addrs(sg.items) !== addrs(shown)) {
      return; // late: the rows changed
    }
    const again = rows(),
      i = follow(again);
    change(() => {
      sg.items = again;
      sg.i = i;
    });
  }, 300);
}

/** an event's where: its list as it gets the cursor too, and Tab past a typed place just leaves the field */
export const ROOMS: Src = { refresh: roomSuggest, focus: roomSuggest, tab: 'picked' };
