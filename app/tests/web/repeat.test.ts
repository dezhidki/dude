// Run: node tests/web/repeat.test.ts
process.env.TZ = 'Europe/Helsinki'; // before any Date use: the clock-change rows need a zone that has it

import assert from 'node:assert';
import type { Repeat, Weekday } from '../../web/api.ts';
import type { Series } from '../../web/repeat.ts';

const { isEvery, parseEvery, occurrences, everyText, whenText, seriesLine, strayDate } = await import(
  '../../web/repeat.ts'
);
const { parseWhen } = await import('../../web/when.ts');

const now = new Date(2026, 11, 11, 10, 0); // Fri 11 Dec 2026 10:00
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const at = (y: number, m: number, d: number, h: number, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const md = (t: number) => {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const pe = (q: string, n = now) => {
  const s = parseEvery(q, n);
  return s && [`${md(s.start)} → ${md(s.end)}${s.allDay ? ' all day' : ''}`, s.repeat];
};
const TUE: Repeat = { every: 'week', interval: 1, days: ['tue'] };
const WD: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

// the spec's example: Jan 1 2027 is a Friday, so the first is Tue Jan 5, and there are 5
const spec = ['1/5 13:30 → 1/5 14:30', { ...TUE, until: day(2027, 2, 2) }];
for (const q of [
  'every tue 13.30 1 h from jan 1 until feb 2',
  'every tue 13.30 1 h from jan 1 to feb 2',
  'every tue 13.30-14.30 from jan 1 - feb 2',
  'EVERY Tuesday 13:30 - 14:30 from jan 1 until feb 2',
]) {
  assert.deepStrictEqual(pe(q), spec, q);
}
assert.strictEqual(occurrences(parseEvery('every tue 13.30 from jan 1 until feb 2', now) as Series).length, 5);
for (const [q, when, repeat] of [
  ['every tue from jan 1 until feb 2', '1/5 0:00 → 1/6 0:00 all day', { ...TUE, until: day(2027, 2, 2) }], // no time: all day
  ['every day', '12/11 0:00 → 12/12 0:00 all day', { every: 'day', interval: 1 }], // from today, today included
  ['every 2 days 8.00 10 times', '12/11 8:00 → 12/11 8:30', { every: 'day', interval: 2, count: 10 }], // 30 min unless a length
  ['every weekday 9-10', '12/11 9:00 → 12/11 10:00', { every: 'week', interval: 1, days: WD }],
  ['every week 13.30', '12/11 13:30 → 12/11 14:00', { every: 'week', interval: 1 }],
  ['every thu and tue 13.30', '12/15 13:30 → 12/15 14:00', { every: 'week', interval: 1, days: ['tue', 'thu'] }], // Mon-first order
  ['every tue, thu 13.30', '12/15 13:30 → 12/15 14:00', { every: 'week', interval: 1, days: ['tue', 'thu'] }],
  ['every 2 weeks on tue 13.30', '12/15 13:30 → 12/15 14:00', { every: 'week', interval: 2, days: ['tue'] }],
  ['every monday 10.00', '12/14 10:00 → 12/14 10:30', { every: 'week', interval: 1, days: ['mon'] }],
  ['every month', '12/11 0:00 → 12/12 0:00 all day', { every: 'month', interval: 1 }], // "month" is not Monday
  ['every month on the 9th 10-11', '1/9 10:00 → 1/9 11:00', { every: 'month', interval: 1, monthDay: 9 }],
  [
    'every month on the 2nd tue 13.30',
    '1/12 13:30 → 1/12 14:00',
    { every: 'month', interval: 1, nth: { n: 2, day: 'tue' } },
  ],
  [
    'every month on the last fri 15-16',
    '12/25 15:00 → 12/25 16:00',
    { every: 'month', interval: 1, nth: { n: -1, day: 'fri' } },
  ],
  ['every tue all day 3 times', '12/15 0:00 → 12/16 0:00 all day', { ...TUE, count: 3 }],
  ['every tue from jan 1 until dec 20', '1/5 0:00 → 1/6 0:00 all day', { ...TUE, until: day(2027, 12, 20) }], // until is read from the from day
] as [string, string, object][]) {
  assert.deepStrictEqual(pe(q), [when, repeat], q);
}
for (const q of [
  'every',
  'every year',
  'every blah',
  'every tue dec 9',
  'every tue 13.30 until blah',
  'every 0 days',
  'every tue 0 times',
  'every tue until dec 12' /* no tuesday by then */,
  'tue 13.30',
  'meet every tue',
  'standup tue 10',
  'everyday 9',
]) {
  assert.strictEqual(parseEvery(q, now), null, q);
}
assert.ok(isEvery(' Every tue') && !isEvery('everyday') && !isEvery('tue'));

// a weekly 13:30 keeps 13:30 across both clock changes (Sun 28 Mar and Sun 31 Oct 2027)
const hm = (s: Series, max?: number) => occurrences(s, max).map((o) => md(o.start));
const w = (from: number, until: number) => ({
  start: from,
  end: from + 3600e3,
  allDay: false,
  repeat: { ...TUE, until },
});
assert.deepStrictEqual(hm(w(at(2027, 3, 16, 13, 30), day(2027, 4, 6))), [
  '3/16 13:30',
  '3/23 13:30',
  '3/30 13:30',
  '4/6 13:30',
]);
assert.deepStrictEqual(hm(w(at(2027, 10, 19, 13, 30), day(2027, 11, 9))), [
  '10/19 13:30',
  '10/26 13:30',
  '11/2 13:30',
  '11/9 13:30',
]);
// all-day: local midnights, over the change too
assert.deepStrictEqual(
  occurrences({
    start: day(2027, 3, 21),
    end: day(2027, 3, 22),
    allDay: true,
    repeat: { every: 'week', interval: 1, count: 3 },
  }),
  [
    [21, 22],
    [28, 29],
    [35, 36],
  ].map(([a, b]) => ({ start: day(2027, 3, a), end: day(2027, 3, b) })),
);
// the 31st: months without one are left out
assert.deepStrictEqual(
  hm({
    start: at(2027, 1, 31, 10),
    end: at(2027, 1, 31, 11),
    allDay: false,
    repeat: { every: 'month', interval: 1, monthDay: 31, count: 4 },
  }),
  ['1/31 10:00', '3/31 10:00', '5/31 10:00', '7/31 10:00'],
);
// Outlook (Exchange's DayOfMonth): those months on their last day; the line and its count follow
const on31: Series = {
  start: at(2027, 1, 31, 10),
  end: at(2027, 1, 31, 11),
  allDay: false,
  repeat: { every: 'month', interval: 1, monthDay: 31, count: 12 },
};
assert.deepStrictEqual(
  occurrences(on31, Infinity, true).map((o) => md(o.start)),
  ['1/31', '2/28', '3/31', '4/30', '5/31', '6/30', '7/31', '8/31', '9/30', '10/31', '11/30', '12/31'].map(
    (d) => `${d} 10:00`,
  ),
);
assert.strictEqual(
  seriesLine(on31, now, true),
  'every month on the 31st 10:00–11:00, jan 31 2027 – dec 31 2027. 12 times.',
);
assert.strictEqual(seriesLine(on31, now), 'every month on the 31st 10:00–11:00, jan 31 2027 – aug 31 2028. 12 times.');
assert.deepStrictEqual(
  occurrences(
    { start: day(2028, 2, 29), end: day(2028, 3, 1), allDay: true, repeat: { every: 'year', interval: 1, count: 3 } },
    Infinity,
    true,
  ).map((o) => md(o.start)),
  ['2/29 0:00', '2/28 0:00', '2/28 0:00'],
);
// skip drops a date, move puts one at another time; count counts the rule's dates
assert.deepStrictEqual(
  hm({
    start: at(2027, 1, 5, 13, 30),
    end: at(2027, 1, 5, 14, 30),
    allDay: false,
    repeat: {
      ...TUE,
      count: 4,
      skip: [day(2027, 1, 12)],
      move: [{ date: day(2027, 1, 19), start: at(2027, 1, 20, 10), end: at(2027, 1, 20, 11) }],
    },
  }),
  ['1/5 13:30', '1/20 10:00', '1/26 13:30'],
);
// a skip or move date the rule doesn't have is found before anything is made
const four = (r: Partial<Repeat>) =>
  strayDate({
    start: at(2027, 1, 5, 13, 30),
    end: at(2027, 1, 5, 14, 30),
    allDay: false,
    repeat: { ...TUE, count: 4, ...r },
  });
assert.strictEqual(four({}), null);
assert.strictEqual(
  four({ skip: [day(2027, 1, 12)], move: [{ date: at(2027, 1, 26, 13, 30), start: 0, end: 0 }] }),
  null,
);
assert.strictEqual(four({ skip: [day(2027, 1, 12), day(2027, 1, 13)] }), day(2027, 1, 13)); // a wednesday
assert.strictEqual(four({ move: [{ date: day(2027, 2, 2), start: 0, end: 0 }] }), day(2027, 2, 2)); // after the 4th
assert.strictEqual(
  occurrences({ start: day(2027, 1, 5), end: day(2027, 1, 6), allDay: true, repeat: { every: 'day', interval: 1 } }, 50)
    .length,
  50,
);
// dates before the start are left out for every frequency
const early = (repeat: Repeat) =>
  occurrences({ start: at(2027, 1, 5, 9), end: at(2027, 1, 5, 10), allDay: false, repeat })[0].start;
assert.strictEqual(early({ every: 'year', interval: 1, monthDay: 3, count: 2 }), at(2028, 1, 3, 9));
assert.strictEqual(early({ every: 'month', interval: 1, monthDay: 3, count: 2 }), at(2027, 2, 3, 9));
assert.strictEqual(early({ every: 'week', interval: 1, days: ['mon', 'tue'], count: 2 }), at(2027, 1, 5, 9));

// a step below 1 lists nothing (and does not hang)
for (const interval of [0, -1]) {
  assert.deepStrictEqual(
    occurrences({
      start: at(2027, 1, 5, 9),
      end: at(2027, 1, 5, 10),
      allDay: false,
      repeat: { every: 'week', interval, days: ['mon'] },
    }),
    [],
  );
}
// "to" between two times is a range; before a date it is the end date
assert.deepStrictEqual(pe('every tue 13.30 to 14.30'), pe('every tue 13.30-14.30'));
assert.deepStrictEqual(pe('every tue 13.30-14.30 to feb 2'), ['12/15 13:30 → 12/15 14:30', spec[1]]);

// every … text: what Edit Series puts in when; read again on a later day (another year), it is the same series
const s1 = {
  start: at(2027, 1, 5, 13, 30),
  end: at(2027, 1, 5, 14, 30),
  allDay: false,
  repeat: { ...TUE, until: day(2027, 2, 2) },
};
for (const [s, t] of [
  [s1, 'every tue 13.30-14.30 from jan 5 2027 until feb 2 2027'],
  [
    { start: day(2027, 1, 5), end: day(2027, 1, 6), allDay: true, repeat: { ...TUE, count: 3 } },
    'every tue all day from jan 5 2027 3 times',
  ],
  [
    {
      start: at(2027, 1, 4, 9),
      end: at(2027, 1, 4, 10),
      allDay: false,
      repeat: { every: 'week', interval: 1, days: WD },
    },
    'every weekday 9.00-10.00 from jan 4 2027',
  ],
  [
    { ...s1, repeat: { every: 'week', interval: 1, days: ['tue', 'thu'] } },
    'every tue, thu 13.30-14.30 from jan 5 2027',
  ],
  [
    { ...s1, repeat: { every: 'week', interval: 2, days: ['tue', 'thu'] } },
    'every 2 weeks on tue, thu 13.30-14.30 from jan 5 2027',
  ],
  [{ ...s1, repeat: { every: 'day', interval: 2 } }, 'every 2 days 13.30-14.30 from jan 5 2027'],
  [
    {
      start: at(2027, 1, 9, 10),
      end: at(2027, 1, 9, 11),
      allDay: false,
      repeat: { every: 'month', interval: 1, monthDay: 9 },
    },
    'every month on the 9th 10.00-11.00 from jan 9 2027',
  ],
  [
    {
      start: at(2027, 1, 12, 13, 30),
      end: at(2027, 1, 12, 14, 30),
      allDay: false,
      repeat: { every: 'month', interval: 1, nth: { n: 2, day: 'tue' } },
    },
    'every month on the 2nd tue 13.30-14.30 from jan 12 2027',
  ],
  [
    {
      start: at(2027, 1, 29, 15),
      end: at(2027, 1, 29, 16),
      allDay: false,
      repeat: { every: 'month', interval: 2, nth: { n: -1, day: 'fri' } },
    },
    'every 2 months on the last fri 15.00-16.00 from jan 29 2027',
  ],
] as [Series, string][]) {
  assert.strictEqual(everyText(s), t);
  assert.deepStrictEqual(parseEvery(t, new Date(2028, 5, 1)), s, t);
}
// what every … can't say: Edit Series then shows the first time and "repeats as set elsewhere."
for (const repeat of [
  { every: 'year', interval: 1 },
  { ...TUE, skip: [day(2027, 1, 12)] },
  { ...TUE, move: [{ date: day(2027, 1, 12), start: at(2027, 1, 13, 9), end: at(2027, 1, 13, 10) }] },
]) {
  assert.strictEqual(everyText({ ...s1, repeat } as Series), null);
}
assert.strictEqual(everyText({ ...s1, end: s1.start + 25 * 3600e3 } as Series), null);
// …and its first time in when instead, which parseWhen reads back
for (const [s, t] of [
  [{ start: at(2027, 1, 5, 13, 30), end: at(2027, 1, 5, 14, 30), allDay: false }, 'jan 5 2027 13.30-14.30'],
  [{ start: day(2027, 1, 5), end: day(2027, 1, 6), allDay: true }, 'jan 5 2027 all day'],
  [{ start: day(2027, 1, 5), end: day(2027, 1, 8), allDay: true }, 'jan 5 2027 - jan 7 2027'],
  [{ start: at(2027, 1, 5, 22), end: at(2027, 1, 6, 1), allDay: false }, 'jan 5 2027 22.00 - jan 6 2027 1.00'],
] as [Omit<Series, 'repeat'>, string][]) {
  assert.strictEqual(whenText(s), t);
  const p = parseWhen(t, now, 9);
  assert.deepStrictEqual(p?.days ? [p.days.from, p.days.to] : [p?.start, p?.end], [s.start, s.end], t);
}

// the line under when; the year shows when a date isn't in this year
const n27 = new Date(2027, 0, 2);
assert.strictEqual(seriesLine(s1 as Series, n27), 'every tue 13:30–14:30, jan 5 – feb 2. 5 times.');
assert.strictEqual(
  seriesLine({ ...s1, repeat: { every: 'week', interval: 2, days: ['tue'] } } as Series, n27),
  'every 2 weeks on tue 13:30–14:30. from jan 5. no end.',
);
assert.strictEqual(
  seriesLine(
    { start: day(2027, 1, 5), end: day(2027, 1, 6), allDay: true, repeat: { ...TUE, count: 3 } } as Series,
    n27,
  ),
  'every tue all day, jan 5 – jan 19. 3 times.',
);
assert.strictEqual(
  seriesLine({ ...s1, repeat: { ...TUE, count: 1 } } as Series, n27),
  'every tue 13:30–14:30, jan 5. 1 time.',
);
assert.strictEqual(seriesLine(s1 as Series, now), 'every tue 13:30–14:30, jan 5 2027 – feb 2 2027. 5 times.');

// counts past 1000 dates: the line and the toast count them all
const p1 = parseEvery('every weekday 9-9.15 until dec 31 2031', now) as Series;
assert.strictEqual(occurrences(p1, Infinity).length, 1319);
assert.ok(seriesLine(p1, now).endsWith('dec 31 2031. 1319 times.'), seriesLine(p1, now));
const p2 = parseEvery('every day 9-10 2000 times', now) as Series;
assert.ok(seriesLine(p2, now).endsWith('. 2000 times.'), seriesLine(p2, now));
assert.ok(seriesLine(p2, now).includes('jun 1 2032'), seriesLine(p2, now));
// 1 time writes and reads back
const one = { ...s1, repeat: { ...TUE, count: 1 } } as Series;
assert.ok(everyText(one)?.endsWith(' 1 time'), String(everyText(one)));
assert.strictEqual(parseEvery(everyText(one) as string, now)?.repeat.count, 1);
console.log('repeat ok');
