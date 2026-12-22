// Smallest check for the invitation builder: run with `npm test`.
import assert from 'node:assert';
import { buildInvite } from '../../desktop/ics.ts';

const ev = {
  id: 'ev1',
  title: 'Thesis, chapter 3; review',
  start: Date.UTC(2026, 10, 19, 12),
  end: Date.UTC(2026, 10, 19, 13),
  where: 'Room T2',
  notes: `Line 1\nLine 2 ${'x'.repeat(120)}`,
  guests: ['a@example.org'],
};

const raw = buildInvite(ev, 'me@example.edu');
const ics = raw.replace(/\r\n /g, ''); // unfold
assert.match(ics, /METHOD:REQUEST\r\n/);
assert.match(ics, /DTSTART:20261119T120000Z\r\n/);
assert.match(ics, /SUMMARY:Thesis\\, chapter 3\\; review\r\n/);
assert.match(ics, /ATTENDEE;[^\r]*mailto:a@example.org/);
assert.match(ics, /DESCRIPTION:Line 1\\nLine 2 x/); // the notes' lines kept

assert.ok(
  raw.split('\r\n').every((l) => Buffer.byteLength(l) <= 75),
  'lines folded',
);

assert.match(
  buildInvite({ ...ev, guests: [] }, 'me@example.edu').replace(/\r\n /g, ''),
  /ATTENDEE;[^\r]*mailto:me@example.edu/,
);

const ad = buildInvite(
  { ...ev, allDay: true, start: new Date(2026, 11, 9).getTime(), end: new Date(2026, 11, 12).getTime() },
  'me@example.edu',
);
assert.match(ad, /DTSTART;VALUE=DATE:20261209\r\n/);
assert.match(ad, /DTEND;VALUE=DATE:20261212\r\n/);
console.log('ics ok');
