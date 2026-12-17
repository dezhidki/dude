// Run: node tests/web/todos.test.ts
import assert from 'node:assert';
import type { Thread } from '../../web/api.ts';
import {
  addLabel,
  dayWord,
  evCard,
  evIsDone,
  keepTicks,
  labelChoices,
  mailRef,
  moveDay,
  normLabel,
  normLabels,
  normTodo,
  sameAcct,
  sortDay,
  stepCard,
  type TodoMail,
  todoTitle,
  toSeries,
  whenText,
  whenToDay,
  withAcct,
  withEventMail,
  withoutEventMail,
} from '../../web/todos.ts';
import { dayKey, keyDay } from '../../web/when.ts';

const now = new Date(2026, 10, 23, 9, 15); // Mon 23 Nov 2026 09:15
const t = (id: string) => normTodo({ id, title: id }) as NonNullable<ReturnType<typeof normTodo>>;
const thread: Thread = {
  id: '1',
  folder: 'INBOX',
  subject: 's',
  from: { name: 'A', address: 'a@x' },
  to: [],
  date: 0,
  unread: false,
  starred: false,
  list: false,
  count: 1,
  snippet: '',
  size: 1,
};

assert.strictEqual(dayKey(new Date(2026, 10, 23, 23, 59).getTime()), '2026-11-23');
assert.strictEqual(keyDay('2026-11-23'), new Date(2026, 10, 23).getTime());
assert.strictEqual(dayWord(null, now), 'someday');
assert.strictEqual(dayWord('2026-11-23', now), 'today');
assert.strictEqual(dayWord('2026-11-24', now), 'tomorrow');
assert.strictEqual(dayWord('2026-11-27', now), 'fri');
assert.strictEqual(whenText('2026-11-27', now), 'nov 27');
assert.deepStrictEqual(whenToDay('', now), { ok: true, day: null });
assert.deepStrictEqual(whenToDay('someday', now), { ok: true, day: null });
assert.deepStrictEqual(whenToDay('today', now), { ok: true, day: '2026-11-23' });
assert.deepStrictEqual(whenToDay('fri', now), { ok: true, day: '2026-11-27' });
assert.deepStrictEqual(whenToDay('nov 30', now), { ok: true, day: '2026-11-30' });
assert.deepStrictEqual(whenToDay('blah', now), { ok: false, day: null });
// an old todo keeps its day when "when" is saved untouched (parseWhen would say next year)
assert.deepStrictEqual(whenToDay(whenText('2026-11-20', now), now, '2026-11-20'), { ok: true, day: '2026-11-20' });
for (let i = 0; i < 300; i++) {
  const k = dayKey(now.getTime() + i * 864e5);
  assert.strictEqual(whenToDay(whenText(k, now), now).day, k);
}
// the label field offers what's typed first (Enter takes it), then the labels it starts; never one on the todo
const lb = (...ids: string[]) => ids.map((id, hue) => ({ id, hue }));
assert.deepStrictEqual(labelChoices(lb('poster-draft', 'poster'), 'poster', []), ['poster', 'poster-draft']);
assert.deepStrictEqual(labelChoices(lb('poster'), 'po', []), ['po', 'poster']);
assert.deepStrictEqual(labelChoices(lb('poster'), ' #Poster ', []), ['poster']);
assert.deepStrictEqual(labelChoices(lb('poster-draft', 'poster'), 'poster', ['poster']), ['poster-draft']);
assert.deepStrictEqual(labelChoices(lb('poster'), 'po', ['poster']), ['po']);
assert.deepStrictEqual(labelChoices(lb('poster'), '  ', []), []);
assert.strictEqual(normLabel(' #Thesis '), 'thesis');
assert.strictEqual(normLabel('two  words'), 'two-words');
assert.deepStrictEqual(addLabel([{ id: 'thesis', hue: 0 }], 'Thesis'), [{ id: 'thesis', hue: 0 }]);
assert.deepStrictEqual(addLabel([{ id: 'thesis', hue: 0 }], 'code'), [
  { id: 'thesis', hue: 0 },
  { id: 'code', hue: 1 },
]);
// hand-edited labels: only ones with a name and a hue
assert.deepStrictEqual(normLabels([null, 'thesis', { id: 1, hue: 0 }, { id: 'x' }, { id: 'ok', hue: 2 }]), [
  { id: 'ok', hue: 2 },
]);
assert.deepStrictEqual(normLabels({ id: 'ok', hue: 2 }), []);
assert.deepStrictEqual(normTodo({ id: 'a', title: 'x' }), {
  id: 'a',
  title: 'x',
  day: null,
  done: false,
  labels: [],
  mails: [],
  tasks: [],
  notes: '',
});
const bad = normTodo({
  id: 'a',
  title: 'x',
  tasks: [null, 'y', { t: 'ok', done: 1 }],
  labels: [1, ' #Thesis ', 'thesis', ''],
  mails: [null, { id: 'm' }, { id: 'm2', folder: 'inbox' }],
  day: 'junk',
});
assert.deepStrictEqual(bad?.tasks, [{ t: 'ok', done: true }]);
assert.deepStrictEqual(bad?.labels, ['thesis']);
assert.deepStrictEqual(
  bad?.mails.map((m) => m.id),
  ['m2'],
);
assert.strictEqual(bad?.day, null);
assert.strictEqual(normTodo({ id: 'a', day: '2026-11-23' })?.day, '2026-11-23');
assert.strictEqual(normTodo('junk'), null);
assert.strictEqual(normTodo({ title: 'no id' }), null);
const cols = ['2026-11-22', '2026-11-23', null];
assert.strictEqual(moveDay(cols, '2026-11-22', -1), '2026-11-22');
assert.strictEqual(moveDay(cols, null, 1), null);
assert.strictEqual(moveDay(cols, '2026-11-23', 1), null);
assert.deepStrictEqual(
  sortDay([{ ...t('a'), done: true }, t('b'), t('c')]).map((x) => x.id),
  ['b', 'c', 'a'],
);
assert.strictEqual(todoTitle('Re: Fwd: Poster layout'), 'Poster layout');
assert.strictEqual('atts' in mailRef({ ...thread, atts: [] }), false);
// a Scheduled row's mail is kept as a plain reference: opening it never unschedules the send
const row = mailRef({ ...thread, sched: { at: 1, msg: { to: 'a@x.example' } }, _leaving: true } as Thread);
assert.strictEqual('sched' in row, false);
assert.strictEqual('_leaving' in row, false);
// AK13: and with the account it is in: its uid names some other mail in another one
assert.strictEqual(mailRef(thread, 'me@x.example').acct, 'me@x.example');
assert.strictEqual(evIsDone('d|1', 100, 200, [], []), true); // past: done
assert.strictEqual(evIsDone('d|1', 100, 200, [], ['d|1']), false); // past, unticked
assert.strictEqual(evIsDone('d|1', 300, 200, [], []), false); // future
assert.strictEqual(evIsDone('d|1', 300, 200, ['d|1'], []), true); // future, ticked
assert.strictEqual(evIsDone('d|1', 100, 200, ['d|1'], []), true); // an old tick keeps its meaning
console.log('todos ok');

{
  const days = [['a', 'b'], [], ['c']];
  assert.strictEqual(stepCard(days, 'a', 1), 'b');
  assert.strictEqual(stepCard(days, 'b', 1), 'c'); // skips the empty day
  assert.strictEqual(stepCard(days, 'c', 1), 'a'); // wraps
  assert.strictEqual(stepCard(days, 'a', -1), 'c');
  assert.strictEqual(stepCard(days, null, 1), 'a');
  assert.strictEqual(stepCard(days, 'gone', -1), 'c');
  assert.strictEqual(stepCard([[], []], null, 1), null);
  assert.strictEqual(evCard('2026-12-09', 'x1'), 'ev:2026-12-09|x1');
}

// a plan step's steps: in its order, each ticked as the one of that name was
assert.deepStrictEqual(
  keepTicks(
    [
      { t: 'one', done: true },
      { t: 'two', done: false },
    ],
    ['three', 'one'],
  ),
  [
    { t: 'three', done: false },
    { t: 'one', done: true },
  ],
);
// item 5: a name as typed, trimmed, keeps its tick; a blank one refuses
assert.deepStrictEqual(keepTicks([{ t: 'one', done: true }], [' one ']), [{ t: 'one', done: true }]);
assert.throws(() => keepTicks([], ['one', ' ']), { message: 'task need name.' });
// a name twice: each keeps its own tick, in order, not the first one's
assert.deepStrictEqual(
  keepTicks(
    [
      { t: 'a', done: true },
      { t: 'a', done: false },
    ],
    ['a', 'a'],
  ),
  [
    { t: 'a', done: true },
    { t: 'a', done: false },
  ],
);

// Mail on an event: a map by the event's id, kept in dude only
const m1 = { id: 'c1', subject: 'a' } as TodoMail,
  m2 = { id: 'c2', subject: 'b' } as TodoMail;
const one = withEventMail({}, 'e1', m1);
assert.deepStrictEqual(one, { e1: [m1] });
assert.deepStrictEqual(withEventMail(one, 'e1', m1), { e1: [m1] }); // once
assert.deepStrictEqual(withEventMail(one, 'e2', m2), { e1: [m1], e2: [m2] }); // per id
assert.deepStrictEqual(one, { e1: [m1] }); // not mutated
assert.deepStrictEqual(withoutEventMail({ e1: [m1, m2] }, 'e1', 'c1'), { e1: [m2] });
assert.deepStrictEqual(withoutEventMail({ e1: [m1] }, 'e1', 'c1'), {}); // empty list: key gone
// C12: a series' mail is on all its dates, kept under the series. Mail kept on single dates before moves onto it once,
// each mail once (by Message-ID too: one followed to Done is still the same mail), and another series' stays
const d1 = { id: 's1_100', series: 's1' },
  d2 = { id: 's1_200', series: 's1' },
  moved1 = { ...m1, id: 'done:9', mids: ['<m1@x>'] },
  m3 = { id: 'c3', subject: 'c' } as TodoMail,
  old = { s1_100: [{ ...m1, mids: ['<m1@x>'] }, m2], s1_200: [moved1], s1_50: [m3], s2_100: [m2], e9: [m1] };
const merged = toSeries(old, [d1, d2, { id: 'e9' }]);
assert.deepStrictEqual(merged, { s2_100: [m2], e9: [m1], s1: [{ ...m1, mids: ['<m1@x>'] }, m2, m3] });
assert.strictEqual(toSeries(merged, [d1, d2]), merged); // once: nothing left to move
assert.deepStrictEqual(toSeries({ s1: [m2], s1_100: [m2, m1] }, [d1]), { s1: [m2, m1] });
// AK2: Google's "this and following" makes a series of its own, <old>_R<time>: its mail stays with it, while a date of
// the old one (<old>_<start>) still moves
const s1R = 's1_R20261216T090000';
assert.deepStrictEqual(
  toSeries({ s1_20261209T090000Z: [m1], [s1R]: [m2] }, [d1, { id: `${s1R}_20261216T090000Z`, series: s1R }]),
  { s1: [m1], [s1R]: [m2] },
);
// an Outlook date: its id (an ItemId) shares nothing with its series (the UID)
assert.deepStrictEqual(toSeries({ AAMkOcc: [m1], AAMkOther: [m2] }, [{ id: 'AAMkOcc', series: 'UID1' }]), {
  AAMkOther: [m2],
  UID1: [m1],
});
assert.deepStrictEqual(withEventMail({ s1: [moved1] }, 's1', { ...m1, mids: ['<m1@x>'] }), { s1: [moved1] });
// AK12: ✕ on a series' mail keeps it as gone, so an Outlook date's key from before that still holds it doesn't bring it
// back as that date loads; attached again, it is back
const m5 = { id: 'INBOX:5', subject: 'plan', mids: ['<plan@x>'] } as TodoMail;
let o1 = toSeries({ AAMkDate1: [m5], AAMkDate5: [m5] }, [{ id: 'AAMkDate1', series: 'UID-S' }]);
o1 = toSeries(withoutEventMail(o1, 'UID-S', 'INBOX:5', true), [{ id: 'AAMkDate5', series: 'UID-S' }]);
assert.deepStrictEqual(o1, { 'UID-S': [{ ...m5, gone: true }] });
assert.deepStrictEqual(withEventMail(o1, 'UID-S', m5), { 'UID-S': [m5] });
// AM3: two mails with no Message-ID are two mails: one taken off a series doesn't keep the other off it as its date
// loads, and attaching the other adds it
const noId1 = { id: 'INBOX:1', subject: 'a', mids: [''] } as TodoMail,
  noId3 = { id: 'INBOX:3', subject: 'b', mids: [''] } as TodoMail;
assert.deepStrictEqual(toSeries({ S: [{ ...noId1, gone: true }], AAMkD: [noId3] }, [{ id: 'AAMkD', series: 'S' }]), {
  S: [{ ...noId1, gone: true }, noId3],
});
assert.deepStrictEqual(withEventMail({ e1: [noId1] }, 'e1', noId3), { e1: [noId1, noId3] });

// AM5: an account is the same in any letter case (the address as typed at sign-in)
assert.ok(sameAcct('Denis.Zhidkikh@Aalto.fi', 'denis.zhidkikh@aalto.fi') && sameAcct(undefined, 'a@x.fi'));
assert.ok(!sameAcct('b@x.fi', 'a@x.fi'));
// AM4: mail kept before refs said whose is this account's; a ref with its account keeps it, and none to stamp: as it was
const oldRef = { id: 'INBOX:4', subject: 'a' } as TodoMail,
  bRef = { ...oldRef, id: 'INBOX:5', acct: 'b@x.fi' };
assert.deepStrictEqual(withAcct([oldRef, bRef], 'a@x.fi'), [{ ...oldRef, acct: 'a@x.fi' }, bRef]);
const stamped = [bRef];
assert.strictEqual(withAcct(stamped, 'a@x.fi'), stamped);
