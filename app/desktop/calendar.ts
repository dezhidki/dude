// Your real calendar, as main.ts calls it: each operation on events, sent to the account's calendar service, picked
// once (cal): Microsoft 365's (Exchange Web Services, ews.ts) or Google's (Calendar API, gcal.ts). Rooms live in
// rooms.ts; main.ts reaches them through here.
import type { Answer, EventInput, Invite, Ok, Person } from '../web/api.ts';
import type { AnswerWord, Cal } from './calshared.ts';
import { exchange } from './ews.ts';
import { google } from './gcal.ts';
import type { Acct } from './oauth.ts';

export { dropRooms, rooms, roomsFree, setRoomsDir } from './rooms.ts';

const cal = (acct: Acct): Cal => (acct.provider === 'google' ? google : exchange);

// Events between two times, oldest first.
export const events = (acct: Acct, from: number, to: number) => cal(acct).events(acct, from, to);

// A new event in your calendar; guests get real invitations from the calendar service.
export const create = (acct: Acct, ev: EventInput) => cal(acct).create(acct, ev);

// An Outlook meeting request by its item id (Microsoft only).
export const meeting = (acct: Acct, id: string) => cal(acct).meeting(acct, id);

// Answer an invitation in your own calendar, so it's marked there and the organiser hears back.
// Returns null when the calendar doesn't have that event (then it's answered by mail). One it has only as cancelled is
// refused, not answered by mail either: the organiser never gets an answer to it.
export async function respond(acct: Acct, inv: Invite, answer: Answer): Promise<Ok | null> {
  const word = (
    {
      yes: ['accepted', 'AcceptItem'],
      maybe: ['tentative', 'TentativelyAcceptItem'],
      no: ['declined', 'DeclineItem'],
    } satisfies Record<Answer, AnswerWord>
  )[answer];
  if (!word || !inv) {
    throw new Error('bad answer');
  }
  if (!(inv.uid || inv.ews || inv.gid)) {
    return null; // nothing to find it by
  }
  return cal(acct).respond(acct, inv, word);
}

// Your organisation's address book (Microsoft, with the calendar connected): names matching what you type.
export async function people(acct: Acct, q: string): Promise<Person[]> {
  q = String(q || '').trim();
  return q.length < 3 ? [] : cal(acct).people(acct, q);
}

// ---------- one event: read, change, delete ----------
// Guests, organiser and notes of an event (the list view only has times and titles).
// series: those of the series the occurrence id belongs to, and the series itself with its rule.
export const detail = (acct: Acct, id: string, series = false) => cal(acct).detail(acct, id, series);

// Change an event; guests hear about it from the calendar service. A field left out stays as it is.
// series: the whole series the occurrence id belongs to. Its time and rule change only when start comes with repeat
// (its `when` changed); that drops its skipped and moved dates, then repeat's own are applied.
export async function update(acct: Acct, id: string, ev: Partial<EventInput>, series = false): Promise<Ok> {
  const rep = series && ev.start !== undefined ? ev.repeat : undefined;
  if (series && !rep && (ev.repeat?.skip?.length || ev.repeat?.move?.length)) {
    // ponytail: skips and moves added to a series as it is; the LLM project adds them (ewsExceptions, gMoves, instance deletes)
    throw new Error('cannot skip or move a date of a series yet.');
  }
  const at = !series || rep ? (ev as EventInput) : null; // the times that go out: one event's always, a series' with its rule
  const guests = (ev.guests || []).filter((g) => /@/.test(g));
  return cal(acct).update(acct, id, ev, { rep, at, guests }, series);
}

// Delete an event you own (guests get a cancellation). series: the whole series the occurrence id belongs to.
export const remove = (acct: Acct, id: string, series = false) => cal(acct).remove(acct, id, series);
