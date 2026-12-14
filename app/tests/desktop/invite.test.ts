// Run: node tests/desktop/invite.test.ts
import assert from 'node:assert';
import { buildReply, parseInvite } from '../../desktop/invite.ts';
import type { Invite } from '../../web/api.ts';

const outlook = [
  'BEGIN:VCALENDAR',
  'METHOD:REQUEST',
  'PRODID:Microsoft Exchange Server 2010',
  'VERSION:2.0',
  'BEGIN:VTIMEZONE',
  'TZID:FLE Standard Time',
  'BEGIN:STANDARD',
  'DTSTART:16010101T040000',
  'TZOFFSETFROM:+0300',
  'TZOFFSETTO:+0200',
  'END:STANDARD',
  'BEGIN:DAYLIGHT',
  'DTSTART:16010101T030000',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0300',
  'END:DAYLIGHT',
  'END:VTIMEZONE',
  'BEGIN:VEVENT',
  'ORGANIZER;CN=Sara Lehtonen:mailto:sara@example.org',
  'ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=Mika Rantanen:mailto:mika@example.edu',
  'DESCRIPTION;LANGUAGE=en-US:Agenda:\\nfirst\\, then second',
  'UID:040000008200E00074C5B7101A82E0080000000',
  'SUMMARY;LANGUAGE=en-US:Course planning',
  'DTSTART;TZID=FLE Standard Time:20261118T083000',
  'DTEND;TZID=FLE Standard Time:20261118T090000',
  'SEQUENCE:2',
  'LOCATION;LANGUAGE=en-US:Teams\\, room T2',
  'STATUS:CONFIRMED',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

const inv = parseInvite(outlook) as Invite;
const at = (ics: string) => (parseInvite(ics) as Invite).start as number;
assert.strictEqual(inv.method, 'REQUEST');
assert.strictEqual(inv.title, 'Course planning');
assert.strictEqual(inv.where, 'Teams, room T2');
assert.strictEqual(new Date(inv.start as number).toISOString(), '2026-11-18T06:30:00.000Z'); // 08:30 Helsinki (UTC+2 in November)
assert.strictEqual((inv.end as number) - (inv.start as number), 30 * 60e3);
assert.strictEqual(inv.organizer?.email, 'sara@example.org');
assert.strictEqual(inv.organizer?.name, 'Sara Lehtonen');
assert.strictEqual(inv.attendees?.[0]?.status, 'NEEDS-ACTION');
assert.strictEqual(inv.sequence, 2);

// UTC times and summer time in an IANA zone
assert.strictEqual(
  new Date(at('BEGIN:VEVENT\nUID:a\nDTSTART:20260601T120000Z\nDTEND:20260601T130000Z\nEND:VEVENT')).toISOString(),
  '2026-06-01T12:00:00.000Z',
);

assert.strictEqual(
  new Date(at('BEGIN:VEVENT\nUID:b\nDTSTART;TZID=Europe/Helsinki:20260601T120000\nEND:VEVENT')).toISOString(),
  '2026-06-01T09:00:00.000Z',
);

// all-day
assert.ok(parseInvite('BEGIN:VEVENT\nUID:c\nDTSTART;VALUE=DATE:20261120\nEND:VEVENT')?.allDay);
// cancel
assert.ok(parseInvite('METHOD:CANCEL\nBEGIN:VEVENT\nUID:d\nDTSTART:20261120T100000Z\nEND:VEVENT')?.cancelled);
// an ORGANIZER naming several addresses: only the first, so an answer never goes to a list
assert.strictEqual(
  parseInvite('BEGIN:VEVENT\nUID:e\nORGANIZER;CN=Alice:mailto:alice@evil.example, ceo@corp.example\nEND:VEVENT')
    ?.organizer?.email,
  'alice@evil.example',
);
// a line of colons ending in a quote is read in one pass: one rescan per colon froze dude for minutes
const t0 = performance.now();
parseInvite(`BEGIN:VEVENT\nUID:f\nX-A:${':'.repeat(1e5)}"\nEND:VEVENT`);
const took = performance.now() - t0;
assert.ok(took < 500, `${Math.round(took)} ms`);
const quoted = parseInvite('BEGIN:VEVENT\nUID:g\nORGANIZER;CN="Doe: Jane":mailto:j@x.fi\nEND:VEVENT')?.organizer;
assert.deepStrictEqual([quoted?.name, quoted?.email], ['Doe: Jane', 'j@x.fi']); // a ":" in quotes is not the split
// reply
const r = buildReply(inv, 'mika@example.edu', 'Mika Rantanen', 'maybe');
assert.match(r, /METHOD:REPLY\r\n/);
assert.match(r, /UID:040000008200E00074C5B7101A82E0080000000\r\n/);
assert.match(r, /ATTENDEE;PARTSTAT=TENTATIVE;CN="Mika Rantanen":mailto:mika@example.edu/);
assert.match(r, /ORGANIZER;CN="Sara Lehtonen":mailto:sara@example.org/);
assert.match(r, /DTSTART:20261118T063000Z/);
console.log('invite ok');
