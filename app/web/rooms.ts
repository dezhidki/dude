// Rooms for an event's where: which match what's typed, and whether the where still names the one booked.
// Pure: rooms.test.ts loads it.
import type { Guest, Person } from './api.ts';
import { fold } from './search.ts';

const roomWords = (q: string) => fold(q).split(/\s+/).filter(Boolean);

/** the folded name has w at the start of a word: "a1" in "konemiehentie 2, a106" */
function atWordStart(n: string, w: string) {
  for (let i = n.indexOf(w); i >= 0; i = n.indexOf(w, i + 1)) {
    if (!i || !/[a-z0-9]/.test(n[i - 1] as string)) {
      return true;
    }
  }
  return false;
}

/** how many typed words start a word of the room's name */
export const roomLead = (name: string, q: string) => {
  const n = fold(name);
  return roomWords(q).filter((w) => atWordStart(n, w)).length;
};

/** the rooms whose name has every typed word, in any order; those with more words starting one first, else the list's order */
export function matchRooms(rooms: Person[], q: string, max = 8): Person[] {
  const words = roomWords(q);
  return rooms
    .filter((r) => words.every((w) => fold(r.name).includes(w)))
    .map((r) => ({ r, lead: roomLead(r.name, q) }))
    .sort((a, b) => b.lead - a.lead)
    .slice(0, max)
    .map((x) => x.r);
}

/** the where text still names the room */
export const keepsRoom = (where: string, room: Person) => !!room.name && fold(where).includes(fold(room.name));

/** an edit of where frees the room: the text named it and no longer does, or is empty */
export const dropsRoom = (was: string, now: string, room: Person) =>
  !now.trim() || (keepsRoom(was, room) && !keepsRoom(now, room));

/** the room picked is the one booked: none and none too */
export const sameRoom = (picked: Person | null | undefined, booked: Guest | undefined) =>
  (picked?.address ?? '').toLowerCase() === (booked?.email ?? '').toLowerCase();
