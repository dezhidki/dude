// Run: node tests/web/inputs.test.ts
process.env.TZ = 'Europe/Helsinki'; // before any Date use: the date-only rows need a zone east of UTC

import assert from 'node:assert';
import {
  bool,
  num,
  obj,
  oneOf,
  REPEAT,
  ref,
  repeatOf,
  schema,
  schemaError,
  spanOf,
  str,
  strs,
  time,
  todoDay,
  toTime,
  valuesError,
} from '../../web/inputs.ts';

const at = (d: string) => new Date(d).getTime(); // a date-time without zone is local
// a day alone is that local day, not UTC midnight
assert.strictEqual(toTime('2026-12-14'), at('2026-12-14T00:00'));
assert.strictEqual(toTime('2026-12-14T13:30'), at('2026-12-14T13:30'));
assert.strictEqual(toTime('2026-12-14T13:30:00Z'), Date.UTC(2026, 11, 14, 13, 30));
assert.throws(() => toTime('fri 2 pm'), { message: 'time? “fri 2 pm”.' });
assert.throws(() => toTime('1'), { message: 'time? “1”.' }); // only ISO shapes: Date.parse alone takes it as 2001
assert.strictEqual(toTime('2026-12-14T13:30+02:00'), Date.UTC(2026, 11, 14, 11, 30));
// a day that doesn't exist throws, never rolls over to another
assert.strictEqual(toTime('2028-02-29'), at('2028-02-29T00:00'));
for (const x of ['2026-02-30', '2026-02-30T10:00', '2026-13-01']) {
  assert.throws(() => toTime(x), { message: `time? “${x}”.` });
}

const s = schema(
  {
    target: ref('mail', 'the conversation'),
    at: time('when'),
    n: num('how many'),
    on: bool('on or off'),
    show: oneOf(['free', 'busy'], 'show as'),
    to: strs('addresses'),
    r: obj({ every: oneOf(['day', 'week'], 'how often'), count: num('times') }, 'a repeat', ['every']),
  },
  ['target'],
);
assert.strictEqual(schemaError(s), null);
assert.strictEqual(schemaError(schema({ a: str('') })), 'a: need description.');
assert.strictEqual(schemaError(schema({ a: str('two\nlines') })), 'a: description on one line.');
assert.strictEqual(schemaError(schema({ a: str('x'.repeat(121)) })), 'a: description over 120.');
assert.strictEqual(schemaError(schema({ a: obj({ b: obj({}, 'deep') }, 'x') })), 'a.b: no object in object.');
assert.strictEqual(
  schemaError(schema({ a: obj({ b: ref('event', 'the event') as never }, 'x') })),
  'a: no ref in object.',
);
// the type refuses these; the check stays for a schema built past it
assert.strictEqual(schemaError(schema({ a: str('x') }, ['b' as never])), 'required b: no such input.');
assert.strictEqual(schemaError(schema({ a: str('x') }, ['toString' as never])), 'required toString: no such input.');

assert.strictEqual(valuesError(s, { target: 'd1' }), null);
assert.strictEqual(valuesError(s, { target: 'd1', to: [], r: { every: 'day', count: 3 } }), null);
assert.strictEqual(valuesError(s, {}), 'need target.');
assert.strictEqual(valuesError(s, { target: ' ' }), 'need target.');
assert.strictEqual(valuesError(s, []), 'inputs: want object.');
assert.strictEqual(valuesError(s, { target: 'd1', x: 1 }), 'no input x.');
// a key named like an Object.prototype member is still a stray key
assert.strictEqual(valuesError(s, { target: 'd1', constructor: 1 }), 'no input constructor.');
assert.strictEqual(valuesError(s, JSON.parse('{"target":"d1","__proto__":{"x":1}}')), 'no input __proto__.');
assert.strictEqual(valuesError(s, { target: 3 }), 'target: want text.');
assert.strictEqual(valuesError(s, { target: 'd1', at: 'soon' }), 'at: time? “soon”.');
assert.strictEqual(valuesError(s, { target: 'd1', n: '2' }), 'n: want number.');
assert.strictEqual(valuesError(s, { target: 'd1', on: 'yes' }), 'on: want true or false.');
assert.strictEqual(valuesError(s, { target: 'd1', show: 'away' }), 'show: one of free, busy.');
assert.strictEqual(valuesError(s, { target: 'd1', to: 'a@b.c' }), 'to: want list of text.');
assert.strictEqual(valuesError(s, { target: 'd1', to: null }), 'to: want list of text.');
assert.strictEqual(valuesError(s, { target: 'd1', r: 'daily' }), 'r: want object.');
assert.strictEqual(valuesError(s, { target: 'd1', r: { count: 3 } }), 'need r.every.');
assert.strictEqual(valuesError(s, { target: 'd1', r: { every: 'day', x: 1 } }), 'no input r.x.');

const span = (start: string, end: string, allDay: boolean) => ({ start: at(start), end: at(end), allDay });
// a new timed event: 30 minutes unless an end is given
assert.deepStrictEqual(spanOf({ start: '2026-12-14T13:00' }), span('2026-12-14T13:00', '2026-12-14T13:30', false));
// a day alone is all-day; the end day is inclusive, across the spring-forward night
assert.deepStrictEqual(
  spanOf({ start: '2026-03-28', end: '2026-03-29' }),
  span('2026-03-28T00:00', '2026-03-30T00:00', true),
);
assert.deepStrictEqual(spanOf({ start: '2026-03-29' }), span('2026-03-29T00:00', '2026-03-30T00:00', true));
// a moved event keeps its length: two whole days over DST, an hour for a timed one
const twoDays = span('2026-03-27T00:00', '2026-03-29T00:00', true);
assert.deepStrictEqual(spanOf({ start: '2026-03-29' }, twoDays), span('2026-03-29T00:00', '2026-03-31T00:00', true));
const hour = span('2026-12-14T15:00', '2026-12-14T16:00', false);
assert.deepStrictEqual(
  spanOf({ start: '2026-12-15T17:00' }, hour),
  span('2026-12-15T17:00', '2026-12-15T18:00', false),
);
assert.deepStrictEqual(spanOf({}, hour), hour); // nothing about time: as it was
assert.deepStrictEqual(spanOf({ allDay: true }, hour), span('2026-12-14T00:00', '2026-12-15T00:00', true));
assert.throws(() => spanOf({ start: '2026-12-14T13:00', end: '2026-12-14T12:00' }), {
  message: 'ends before it starts.',
});
assert.throws(() => spanOf({}), { message: 'need start.' });

// a todo's day: that local day, or someday
assert.strictEqual(todoDay('2026-12-14'), '2026-12-14');
assert.strictEqual(todoDay('2026-12-14T23:30'), '2026-12-14');
assert.strictEqual(todoDay('someday'), null);
assert.throws(() => todoDay('fri'), { message: 'day? “fri”.' });

// a series' rule from a plan step's repeat: interval 1 unless given, until a day's local midnight
assert.deepStrictEqual(repeatOf({ every: 'week', days: ['tue', 'thu'], until: '2027-02-02' }), {
  every: 'week',
  interval: 1,
  days: ['tue', 'thu'],
  until: at('2027-02-02T00:00'),
});
assert.deepStrictEqual(repeatOf({ every: 'month', interval: 2, nth: -1, nthDay: 'fri', count: 5 }), {
  every: 'month',
  interval: 2,
  nth: { n: -1, day: 'fri' },
  count: 5,
});
assert.deepStrictEqual(repeatOf({ every: 'day', until: '2027-02-02T15:00' }), {
  every: 'day',
  interval: 1,
  until: at('2027-02-02T00:00'),
});
assert.throws(() => repeatOf({ every: 'week', days: ['tues'] }), {
  message: 'repeat.days: mon, tue, wed, thu, fri, sat or sun.',
});
// no weekday at all: Outlook and Google refuse it, and only once made
assert.throws(() => repeatOf({ every: 'week', days: [] }), {
  message: 'repeat.days: mon, tue, wed, thu, fri, sat or sun.',
});
assert.throws(() => repeatOf({ every: 'day', interval: 0 }), { message: 'repeat.interval: 1 or more.' });
assert.throws(() => repeatOf({ every: 'day', interval: 1.5 }), { message: 'repeat.interval: 1 or more.' });
assert.throws(() => repeatOf({ every: 'day', count: 0 }), { message: 'repeat.count: 1 or more.' });
assert.throws(() => repeatOf({ every: 'month', monthDay: 32 }), { message: 'repeat.monthDay: 1 to 31.' });
assert.throws(() => repeatOf({ every: 'month', nth: 5, nthDay: 'fri' }), { message: 'repeat.nth: 1, 2, 3, 4 or -1.' });
assert.throws(() => repeatOf({ every: 'month', nth: 2 }), { message: 'need repeat.nthDay.' });
// TQ1/TQ2: a plan step's series as the calendars keep it: yearly, and with dates left out or moved (to the first
// date's length). Each takes its rule as is: no "every …" text between
assert.strictEqual(valuesError(schema({ repeat: REPEAT }), { repeat: { every: 'year' } }), null);
assert.deepStrictEqual(repeatOf({ every: 'year', count: 3 }), { every: 'year', interval: 1, count: 3 });
const first = { start: at('2027-02-02T09:00'), end: at('2027-02-02T09:30'), allDay: false };
assert.deepStrictEqual(
  repeatOf({ every: 'week', count: 4, skip: ['2027-02-09'], move: ['2027-02-16 > 2027-02-17T10:00'] }, first),
  {
    every: 'week',
    interval: 1,
    count: 4,
    skip: [at('2027-02-09T00:00')],
    move: [{ date: at('2027-02-16T00:00'), start: at('2027-02-17T10:00'), end: at('2027-02-17T10:30') }],
  },
);
// an all-day move keeps its days
assert.deepStrictEqual(
  repeatOf(
    { every: 'week', move: ['2027-02-09 > 2027-02-10'] },
    { start: at('2027-02-02T00:00'), end: at('2027-02-04T00:00'), allDay: true },
  ).move,
  [{ date: at('2027-02-09T00:00'), start: at('2027-02-10T00:00'), end: at('2027-02-12T00:00') }],
);
assert.throws(() => repeatOf({ every: 'week', move: ['2027-02-09'] }, first), {
  message: 'repeat.move? “2027-02-09”.',
});
assert.throws(() => repeatOf({ every: 'week', skip: ['feb 9'] }, first), { message: 'time? “feb 9”.' });
// item 5: a field that doesn't fit the rule refuses, never dropped
assert.throws(() => repeatOf({ every: 'day', days: ['mon'] }), { message: 'repeat.days: only with every week.' });
assert.throws(() => repeatOf({ every: 'month', days: ['mon'] }), { message: 'repeat.days: only with every week.' });
assert.throws(() => repeatOf({ every: 'week', monthDay: 3 }), { message: 'repeat.monthDay: only with every month.' });
assert.throws(() => repeatOf({ every: 'year', nth: 2, nthDay: 'mon' }), {
  message: 'repeat.nth: only with every month.',
});
assert.throws(() => repeatOf({ every: 'month', nthDay: 'fri' }), { message: 'need repeat.nth.' });
assert.throws(() => repeatOf({ every: 'month', monthDay: 3, nth: 2, nthDay: 'mon' }), {
  message: 'repeat.monthDay or repeat.nth. not both.',
});
// until and count both are refused by the series, as the form refuses them (ruleRefusal; smoke: cmd series hour)
