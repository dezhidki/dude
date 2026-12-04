// Builds an iCalendar invitation (RFC 5545 / iMIP REQUEST) that Outlook and Google Calendar accept.
import type { EventInput } from '../web/api.ts';

export const stamp = (t: number) =>
  new Date(t)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

// 'YYYY-MM-DD' from local date parts.
export const localDate = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const text = (s: string | undefined) =>
  String(s || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

// Lines longer than 75 octets are folded with CRLF + space.
function fold(line: string) {
  const out: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
    }
    cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function buildInvite(ev: EventInput, organizer: string): string {
  const attendees = ev.guests.length ? ev.guests : [organizer];
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//dude//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${ev.id}@dude.mail`,
    `DTSTAMP:${stamp(Date.now())}`,
    ev.allDay ? `DTSTART;VALUE=DATE:${localDate(ev.start).replace(/-/g, '')}` : `DTSTART:${stamp(ev.start)}`,
    ev.allDay ? `DTEND;VALUE=DATE:${localDate(ev.end).replace(/-/g, '')}` : `DTEND:${stamp(ev.end)}`,
    `SUMMARY:${text(ev.title)}`,
    ...(ev.where ? [`LOCATION:${text(ev.where)}`] : []),
    ...(ev.notes ? [`DESCRIPTION:${text(ev.notes)}`] : []),
    `ORGANIZER:mailto:${organizer}`,
    ...attendees.map((a) => `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${a}`),
    'SEQUENCE:0',
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
