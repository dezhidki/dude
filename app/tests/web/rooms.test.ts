// Run: node tests/web/rooms.test.ts
import assert from 'node:assert';
import { dropsRoom, keepsRoom, matchRooms, roomLead, sameRoom } from '../../web/rooms.ts';

// rooms for an event's where: every typed word, any order, accents folded; the list's order kept
const rs = [
  { name: 'Main, U356 (Seminar) [24]', address: 'u356@x.fi' },
  { name: 'Dipoli, 0.041 (Järvinen) [6]', address: 'j@x.fi' },
];
assert.deepStrictEqual(
  matchRooms(rs, 'u356').map((r) => r.address),
  ['u356@x.fi'],
);
assert.deepStrictEqual(
  matchRooms(rs, 'jarvinen dipoli').map((r) => r.address),
  ['j@x.fi'],
); // accents fold, every word, any order
assert.deepStrictEqual(matchRooms(rs, 'dipoli u356'), []);
// one letter is enough; a room with a word starting with it comes first, the list's order kept within
const ka = [
  { name: 'Dipoli, 1.073 (Poli) [16]', address: 'poli@x.fi' },
  { name: 'Main, U356 (Seminar) [24]', address: 'u356@x.fi' },
  { name: 'Konemiehentie 2, A106 [30]', address: 'a106@x.fi' },
  { name: 'Konemiehentie 2, A112 [12]', address: 'a112@x.fi' },
];
assert.deepStrictEqual(
  matchRooms(ka, 'a').map((r) => r.address),
  ['a106@x.fi', 'a112@x.fi', 'u356@x.fi'],
); // Main has an a inside a word
assert.deepStrictEqual(
  matchRooms(ka, 'a1').map((r) => r.address),
  ['a106@x.fi', 'a112@x.fi'],
);
assert.deepStrictEqual(
  matchRooms(ka, 'poli').map((r) => r.address),
  ['poli@x.fi'],
); // (Poli) starts a word, Dipoli holds it inside: one room
assert.deepStrictEqual(
  matchRooms(ka, '1.0').map((r) => r.address),
  ['poli@x.fi'],
);
assert.strictEqual(roomLead('Konemiehentie 2, A106 [30]', 'a 2'), 2);
assert.strictEqual(roomLead('Main, U356 (Seminar) [24]', 'a'), 0);
assert.deepStrictEqual(matchRooms(ka, '').length, 4); // empty matches all: the caller shows rooms booked before instead
assert.strictEqual(keepsRoom('Main, U356 (Seminar) [24] – bring laptop', rs[0]), true);
assert.strictEqual(keepsRoom('main, u356 (seminar) [24]', rs[0]), true);
assert.strictEqual(keepsRoom('Zoom', rs[0]), false);
assert.strictEqual(keepsRoom('', rs[0]), false);
// an edit of where frees the room only when the text named it and no longer does, or is empty
const u356 = 'Main, U356 (Seminar) [24]';
assert.strictEqual(dropsRoom(u356, 'Zoom', rs[0]), true); // another place
assert.strictEqual(dropsRoom(u356, 'Main, U356 (Seminar) [2', rs[0]), true); // mid-name
assert.strictEqual(dropsRoom(u356, `${u356} – laptop`, rs[0]), false);
assert.strictEqual(dropsRoom('Room B204', 'Room B204, 2nd floor', rs[0]), false); // never named: an Outlook booking stays
assert.strictEqual(dropsRoom('Room B204', '  ', rs[0]), true); // cleared
// the room picked against the one booked: by address, any case; none against none is the same
const booked = { name: 'Main, U356 (Seminar) [24]', email: 'U356@x.fi', status: 'yes' as const };
assert.strictEqual(sameRoom(rs[0], booked), true);
assert.strictEqual(sameRoom(rs[1], booked), false);
assert.strictEqual(sameRoom(null, booked), false);
assert.strictEqual(sameRoom(undefined, undefined), true);
console.log('rooms ok');
