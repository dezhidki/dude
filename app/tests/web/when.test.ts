// Run: node tests/web/when.test.ts
process.env.TZ = 'Europe/Helsinki'; // before any Date use: the daylight-saving rows need a zone that has it

import assert from 'node:assert';

const { parseWhen, snapDay } = await import('../../web/when.ts');

const now = new Date(2026, 10, 17, 9, 15); // Tue 17 Nov 2026 09:15

const at = (r: ReturnType<typeof parseWhen>) => {
  const d = new Date((r as { start: number }).start);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};

assert.strictEqual(at(parseWhen('tomorrow', now)), '11/18 8:00');
assert.strictEqual(at(parseWhen('8 am', now)), '11/18 8:00'); // already past today
assert.strictEqual(at(parseWhen('3 pm', now)), '11/17 15:00');
assert.strictEqual(at(parseWhen('3 days', now)), '11/20 9:15');
assert.strictEqual(at(parseWhen('2h', now)), '11/17 11:15');
assert.strictEqual(at(parseWhen('next week', now)), '11/23 8:00'); // Monday
assert.strictEqual(at(parseWhen('this weekend', now)), '11/21 8:00'); // Saturday
assert.strictEqual(at(parseWhen('fri 9:30', now)), '11/20 9:30');
assert.strictEqual(at(parseWhen('aug 7', now)), '8/7 8:00');
assert.strictEqual(new Date(parseWhen('aug 7', now)?.start as number).getFullYear(), 2027);
const ev = parseWhen('tomorrow 2 pm 30 min', now);
assert.strictEqual(at(ev), '11/18 14:00');
assert.strictEqual(ev?.minutes, 30);
assert.strictEqual(parseWhen('mon 10am for 1 hour', now)?.minutes, 60);
assert.strictEqual(parseWhen('blah', now), null);
assert.strictEqual(parseWhen('', now), null);
const now2 = new Date(2026, 11, 3, 10, 15); // Thu 3 Dec 2026 10:15
const md = (t: number) => {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const span = (q: string, n = now2) => {
  const r = parseWhen(q, n);
  if (!r) {
    return null;
  }
  return r.days ? `days ${md(r.days.from)} → ${md(r.days.to)}` : `${md(r.start)} → ${r.end ? md(r.end) : '-'}`;
};
const D9_11 = 'days 12/9 0:00 → 12/12 0:00';
for (const q of [
  'dec 9 - dec 11',
  'dec 9 to dec 11',
  'dec 9 – 11',
  '9-11 dec',
  'dec 9-11',
  '9.12. - 11.12.',
  '9.12.-11.12.',
  'wed 9 - fri 11',
  'dec 9 for 3 days',
  'dec 9 3 days',
]) {
  assert.strictEqual(span(q), D9_11, q);
}
const D9 = 'days 12/9 0:00 → 12/10 0:00';
for (const q of [
  'dec 9',
  '9.12.',
  '9.12.2026',
  '9.12.26',
  '2026-12-09',
  'wed 9',
  '9th',
  'the 9th',
  'dec 9th',
  '9th of december',
  'december 9',
]) {
  assert.strictEqual(span(q), D9, q);
}
assert.strictEqual(span('wed 10'), 'days 12/10 0:00 → 12/11 0:00'); // the day number wins
for (const q of ['all day', 'allday', 'whole day']) {
  assert.strictEqual(span(q), 'days 12/3 0:00 → 12/4 0:00', q);
}
assert.strictEqual(span('fri all day'), 'days 12/4 0:00 → 12/5 0:00');
assert.strictEqual(span('tomorrow'), 'days 12/4 0:00 → 12/5 0:00');
assert.strictEqual(md(parseWhen('tomorrow', now2)?.start as number), '12/4 8:00'); // start unchanged for remind
assert.strictEqual(span('for 3 days'), '12/6 10:15 → -');
assert.strictEqual(span('3 days'), '12/6 10:15 → -'); // bare length stays relative
assert.strictEqual(span('3rd'), 'days 12/3 0:00 → 12/4 0:00');
assert.strictEqual(span('the 1st'), 'days 1/1 0:00 → 1/2 0:00');
assert.strictEqual(new Date(parseWhen('the 1st', now2)?.start as number).getFullYear(), 2027);
assert.strictEqual(span('dec 31 - jan 2'), 'days 12/31 0:00 → 1/3 0:00');
assert.strictEqual(new Date(parseWhen('dec 31 - jan 2', now2)?.days?.to as number).getFullYear(), 2027);
assert.strictEqual(new Date(parseWhen('9.12.25', now2)?.start as number).getFullYear(), 2025); // a typed year stays
for (const q of ['dec 9 10-12', 'dec 9 10:00 - 12:00', 'dec 9 10 am - noon']) {
  assert.strictEqual(span(q), '12/9 10:00 → 12/9 12:00', q);
}
assert.strictEqual(span('2-3pm'), '12/3 14:00 → 12/3 15:00');
assert.strictEqual(span('2 pm - 3:30 pm'), '12/3 14:00 → 12/3 15:30');
assert.strictEqual(span('14-15'), '12/3 14:00 → 12/3 15:00');
assert.strictEqual(span('14.30-15'), '12/3 14:30 → 12/3 15:00');
assert.strictEqual(span('22-2'), '12/3 22:00 → 12/4 2:00'); // an end before the start is the next day
assert.strictEqual(span('dec 9 10:00 - dec 11 14:00'), '12/9 10:00 → 12/11 14:00');
assert.strictEqual(md(parseWhen('14.30', now2)?.start as number), '12/3 14:30');
assert.strictEqual(md(parseWhen('14:30', now2)?.start as number), '12/3 14:30');
assert.strictEqual(md(parseWhen('9.12', now2)?.start as number), '12/4 9:12'); // hh.mm without a trailing dot is a time
assert.strictEqual(md(parseWhen('midnight', now2)?.start as number), '12/4 0:00');
assert.strictEqual(parseWhen('2-3pm', now2)?.minutes, 60);
// a weekday makes bare numbers days only when both sides name one; else they're hours
assert.strictEqual(span('fri 10-12'), '12/4 10:00 → 12/4 12:00');
assert.strictEqual(span('tue 14-15'), '12/8 14:00 → 12/8 15:00');
assert.strictEqual(span('mon 9-11'), '12/7 9:00 → 12/7 11:00');
assert.strictEqual(span('mon 9-5'), '12/7 9:00 → 12/7 17:00');
// "at" makes a number a time
assert.strictEqual(span('fri at 10'), '12/4 10:00 → -');
assert.strictEqual(span('mon at 9'), '12/7 9:00 → -');
// an end hour before the start is the afternoon, if that's under 12 h on; else the next day
assert.strictEqual(span('9-5'), '12/4 9:00 → 12/4 17:00');
assert.strictEqual(span('noon-1'), '12/3 12:00 → 12/3 13:00');
assert.strictEqual(span('11am-1'), '12/3 11:00 → 12/3 13:00');
assert.strictEqual(span('20-8'), '12/3 20:00 → 12/4 8:00');
assert.strictEqual(span('dec 9 10 - midnight'), '12/9 10:00 → 12/10 0:00'); // midnight is never the afternoon
// Finnish day ranges: "24.-26.12." as "24-26.12."
for (const q of ['24-26.12.', '24.-26.12.']) {
  assert.strictEqual(span(q), 'days 12/24 0:00 → 12/27 0:00', q);
}
// daylight saving: EU clocks change Sun 28 Mar 2027; days stay local midnights
assert.strictEqual(span('mar 27 - mar 29'), 'days 3/27 0:00 → 3/30 0:00');
assert.strictEqual(parseWhen('blah - blah', now2), null);
assert.strictEqual(parseWhen('dec 9 blah', now2), null);
// a decimal before a unit is a length, not hh.mm
assert.strictEqual(md(parseWhen('in 1.25 hours', now2)?.start as number), '12/3 11:30');
// hh.mm only when it's a real time
for (const q of ['24.12', '31.12', '9.75']) {
  assert.strictEqual(parseWhen(q, now2), null, q);
}
// a typed year on the end doesn't move the start; a range never runs backwards
assert.strictEqual(span('31.12. - 2.1.2027'), 'days 12/31 0:00 → 1/3 0:00');
assert.strictEqual(new Date(parseWhen('31.12. - 2.1.2027', now2)?.days?.to as number).getFullYear(), 2027);
assert.strictEqual(parseWhen('dec 11 - dec 9 2026', now2), null);
// a year after the day: four digits, or two from 24 up (no hour is that); on the end only, it's the start's too
for (const q of [
  'dec 1 26 - dec 2 26',
  'dec 1 2026 - dec 2 2026',
  'dec 1, 2026 - dec 2, 2026',
  '1 dec 26 - 2 dec 26',
  'dec 1 - dec 2 2026',
]) {
  assert.strictEqual(span(q), 'days 12/1 0:00 → 12/3 0:00', q);
  assert.strictEqual(new Date(parseWhen(q, now2)?.days?.from as number).getFullYear(), 2026, q);
}
assert.strictEqual(span('dec 1 - jan 2 2027'), 'days 12/1 0:00 → 1/3 0:00');
assert.strictEqual(new Date(parseWhen('dec 1 - jan 2 2027', now2)?.days?.from as number).getFullYear(), 2026);
assert.strictEqual(span('dec 9 2027 10-12'), '12/9 10:00 → 12/9 12:00');
assert.strictEqual(new Date(parseWhen('dec 9 2027 10-12', now2)?.start as number).getFullYear(), 2027);
assert.strictEqual(span('dec 9 23'), '12/9 23:00 → -'); // under 24: an hour
// snapDay: the nearest local midnight
assert.strictEqual(md(snapDay(new Date(2026, 11, 9, 2, 0).getTime())), '12/9 0:00');
assert.strictEqual(md(snapDay(new Date(2026, 11, 8, 19, 0).getTime())), '12/9 0:00');
// "every …" means something only in an event's when: remind, send later, jump to date and todos don't read it
for (const q of ['every tue 13.30', 'every day', 'every month on the 9th', 'every tue from jan 1 until feb 2']) {
  assert.strictEqual(parseWhen(q, now2), null, q);
}
console.log('when ok');
