// Run: node tests/web/aiplan.test.ts

import assert from 'node:assert';
import { test } from 'node:test';
import {
  checkReply,
  exchange,
  type Given,
  type GivenIds,
  keep,
  mailLine,
  type Offer,
  type Run,
  recall,
  risky,
  type Step,
  saysSend,
  sentLine,
  stepView,
  systemPrompt,
  wordDiff,
} from '../../web/aiplan.ts';
import type { AiTurn } from '../../web/api.ts';
import { bool, oneOf, REPEAT, ref, schema, str, strs, time } from '../../web/inputs.ts';

const offers: Offer[] = [
  {
    id: 'reply',
    t: 'Reply',
    inputs: schema({ text: str('what the reply says'), target: ref('message', 'the message replied to') }),
  },
  {
    id: 'create-event',
    t: 'Create Event',
    inputs: schema({ title: str('the name'), start: time('when it starts') }, ['title', 'start']),
  },
  { id: 'trash', t: 'Trash', inputs: schema({ target: ref('mail', 'the mail') }, ['target']) },
];
const given: GivenIds = new Map([
  ['c1', { kind: 'mail', id: 't-9', label: 'Lunch plan' }],
  ['m1', { kind: 'message', id: 'msg-3', label: 'jun, mon 9:00' }],
  ['a1', { kind: 'attachment', id: 'att-1', label: 'menu.pdf' }],
]);

const plan = (steps: unknown[], answer = '') => ({ read: [], answer, steps });
const step = (command: string, inputs: string) => ({ command, inputs, note: '' });
const reads = (...ids: string[]) => ({ read: ids, answer: '', steps: [] });
const TRASH = plan([step('trash', '{"target":"c1"}')]);

/** a run, an ask that answers with replies in turn, and what each ask was sent */
function fake(...replies: unknown[]) {
  const run: Run = { system: 'sys', turns: [{ role: 'user', text: 'go' }], offers, given, reads: 0, read: new Set() };
  const asked: AiTurn[][] = [];
  const ask = async (r: { turns: AiTurn[] }) => {
    asked.push(r.turns);
    return { json: replies.shift(), usage: { input: 0, output: 0, cost: null, ms: 0 } };
  };
  const go = () => exchange(run, ask, async (id) => (id === 'm1' ? 'HELLO' : 'other'));
  return { run, asked, go };
}
const last = (turns: AiTurn[] | undefined) => turns?.at(-1)?.text;
const why = (json: unknown) => {
  const r = checkReply(json, offers, given);
  return 'error' in r ? r.error : r;
};

test('plan ok: a short id maps to the real id', async () => {
  const f = fake(TRASH);
  const r = await f.go();
  assert.ok('plan' in r);
  assert.deepStrictEqual(r.plan.steps[0]?.inputs, { target: 't-9' });
  assert.deepStrictEqual(r.plan.steps[0]?.raw, { target: 'c1' });
  assert.strictEqual(f.asked.length, 1);
  assert.strictEqual(f.run.turns.at(-1)?.role, 'assistant');
});

test('read then plan: only given ids are read', async () => {
  const f = fake(reads('m1', 'zz'), TRASH);
  const r = await f.go();
  assert.ok('plan' in r);
  assert.strictEqual(last(f.asked[1]), 'read:\n[m1]\nHELLO\n\n[zz]\nnot on screen.');
  assert.deepStrictEqual([...f.run.read], ['m1']);
  assert.strictEqual(f.run.reads, 1);
});

test('five reads: the fifth is refused once, a sixth ends the run', async () => {
  const f = fake(reads('zz'), reads('zz'), reads('zz'), reads('zz'), reads('zz'), TRASH);
  assert.ok('plan' in (await f.go()));
  assert.ok(last(f.asked[5])?.startsWith('no more reads. plan now.'));
  const g = fake(...Array.from({ length: 6 }, () => reads('zz')));
  assert.deepStrictEqual(await g.go(), { why: 'model kept asking. try again.' });
});

test('an id read already is no new read: the plan beside it stands, none is a retry', async () => {
  const f = fake(reads('m1'), { ...TRASH, read: ['m1'] });
  assert.ok('plan' in (await f.go()));
  assert.strictEqual(last(f.asked[1]), 'read:\n[m1]\nHELLO');
  assert.strictEqual(f.asked.length, 2);
  const g = fake(reads('m1'), { read: ['m1'], answer: 'nothing to do.', steps: [] });
  assert.deepStrictEqual(await g.go(), { plan: { answer: 'nothing to do.', steps: [] } });
  const h = fake(reads('m1'), reads('m1', 'm1'), TRASH);
  assert.ok('plan' in (await h.go()));
  assert.strictEqual(last(h.asked[2]), 'read already: m1. plan now. try again.');
  const k = fake(reads('m1'), reads('m1'), reads('m1'));
  assert.deepStrictEqual(await k.go(), { why: 'model kept asking. try again.' });
});

test('a seen id beside an unseen one: the unseen one is read, the plan beside them dropped', async () => {
  const f = fake(reads('m1'), { ...TRASH, read: ['m1', 'c1'] }, TRASH);
  assert.ok('plan' in (await f.go()));
  assert.strictEqual(f.asked.length, 3);
  assert.strictEqual(last(f.asked[2]), 'read:\n[c1]\nother');
});

test('a seen id beside a refused step: the step is still refused', async () => {
  const f = fake(reads('m1'), { ...TRASH, read: ['m1'] }, { ...TRASH, read: ['m1'] });
  f.run.refused = (s) => (s.command === 'trash' ? { model: 'no trash.', user: 'trash no go.' } : null);
  assert.deepStrictEqual(await f.go(), { why: 'step 1: trash no go.' });
  assert.strictEqual(last(f.asked[2]), 'step 1: no trash. try again.');
});

test('an id not on screen beside a plan: the plan stands, no read spent', async () => {
  const f = fake({ ...TRASH, read: ['zz'] });
  assert.ok('plan' in (await f.go()));
  assert.strictEqual(f.asked.length, 1);
  assert.strictEqual(f.run.reads, 0);
  // the plan's own refs are still checked against the screen
  const g = fake({ ...plan([step('trash', '{"target":"zz"}')]), read: ['zz'] }, TRASH);
  assert.ok('plan' in (await g.go()));
  assert.strictEqual(last(g.asked[1]), 'step 1: target “zz” not on screen. try again.');
});

test('a read answers up to 10 ids, and names the rest', async () => {
  const ms = Array.from({ length: 12 }, (_, i) => `m${i + 1}`);
  const f = fake(reads(...ms), TRASH);
  f.run.given = new Map([...given, ...ms.map((m): [string, Given] => [m, { kind: 'message', id: m, label: '' }])]);
  assert.ok('plan' in (await f.go()));
  const t = last(f.asked[1]) ?? '';
  assert.ok(t.includes('[m10]\nother') && !t.includes('[m11]'), t);
  assert.ok(t.endsWith('not read: m11, m12. up to 10 a read.'), t);
  assert.strictEqual(f.run.read.size, 10);
});

test('a repeated id is read once', async () => {
  let n = 0;
  const f = fake(reads('m1', 'm1', 'm1'), TRASH);
  f.run.reads = 0;
  const r = await exchange(
    f.run,
    async (q) => {
      f.asked.push(q.turns);
      return { json: n++ ? TRASH : reads('m1', 'm1', 'm1'), usage: { input: 0, output: 0, cost: null, ms: 0 } };
    },
    async () => 'HELLO',
  );
  assert.ok('plan' in r);
  assert.strictEqual(last(f.asked.at(-1)), 'read:\n[m1]\nHELLO');
});

test('retry once, then no plan', async () => {
  const bad = plan([step('nope', '{}')]);
  const f = fake(bad, TRASH);
  assert.ok('plan' in (await f.go()));
  assert.strictEqual(last(f.asked[1]), 'step 1: no command “nope” here. try again.');
  const g = fake(bad, bad, TRASH);
  assert.deepStrictEqual(await g.go(), { why: 'step 1: no command “nope” here.' });
  assert.strictEqual(g.asked.length, 2);
});

test('checkReply refuses what does not fit', () => {
  assert.strictEqual(why({ read: [], answer: '' }), 'reply: want read, answer, steps.');
  assert.strictEqual(why('x'), 'reply: want read, answer, steps.');
  assert.strictEqual(why(plan([step('trash', 'x')])), 'step 1: inputs not json.');
  assert.strictEqual(why(plan([step('trash', '[1]')])), 'step 1: inputs not json.');
  assert.strictEqual(why(plan([step('create-event', '{"title":"x"}')])), 'step 1: need start.');
  assert.strictEqual(why(plan([step('trash', '{"target":"c7"}')])), 'step 1: target “c7” not on screen.');
  assert.strictEqual(why(plan([step('trash', '{"target":"m1"}')])), 'step 1: target “m1” not on screen.');
  assert.strictEqual(why(plan([step('trash', '{"target":"t-9"}')])), 'step 1: target “t-9” not on screen.');
  assert.strictEqual(why(plan([], ' ')), 'empty plan.');
  assert.deepStrictEqual(checkReply(plan([], 'hi.'), offers, given), { plan: { answer: 'hi.', steps: [] } });
  // a read wins over steps that came with it
  assert.deepStrictEqual(checkReply({ ...TRASH, read: ['m1'] }, offers, given), { read: ['m1'] });
});

test('systemPrompt lists the offers and the screen', () => {
  const p = systemPrompt(offers.slice(0, 2), 'SCREEN c1 Lunch plan');
  for (const s of ['reply', 'create-event', 'text', 'what the reply says', 'target', 'start*', 'when it starts']) {
    assert.ok(p.includes(s), s);
  }
  assert.ok(p.includes('SCREEN c1 Lunch plan'));
  assert.ok(!p.includes('trash'));
});

test('ask rejects: exchange rejects', async () => {
  const run: Run = { system: 's', turns: [], offers, given, reads: 0, read: new Set() };
  const ask = () => Promise.reject(new Error('ai stopped.'));
  await assert.rejects(
    exchange(run, ask, async () => ''),
    /ai stopped\./,
  );
});

const mk = (command: string, raw: Record<string, unknown>, note = ''): Step => ({ command, raw, inputs: raw, note });

test('risky by function, and marked true whatever the inputs', () => {
  const steps = [mk('create-event', {}), mk('create-event', { guests: ['a@x.fi'] })];
  const guests = (v: Record<string, unknown>) => !!(v.guests as string[] | undefined)?.length;
  assert.deepStrictEqual(
    risky(steps, () => guests),
    [false, true],
  );
  assert.deepStrictEqual(
    risky(steps, () => true),
    [true, true],
  );
  assert.deepStrictEqual(
    risky(steps, () => undefined),
    [false, false],
  );
});

/** a step's rows as name: value, and the rows boxed */
const view = (...a: Parameters<typeof stepView>) => {
  const v = stepView(...a);
  return {
    head: [v.title, v.note, v.told].filter(Boolean).join(' | '),
    rows: Object.fromEntries(v.rows.map((r) => [r.k, r.v])),
    boxed: v.rows.filter((r) => r.box).map((r) => r.k),
  };
};

test('stepView: one row per input, in full', () => {
  const [reply, , trash] = offers as [Offer, Offer, Offer];
  assert.deepStrictEqual(view(mk('trash', { target: 'c1' }), trash, given), {
    head: 'Trash',
    rows: { mail: 'Lunch plan' },
    boxed: [],
  });
  // all of a reply's text, boxed with its line breaks, and the reply already written that it goes above
  const long = `hi,\n\n${'x'.repeat(400)}`;
  assert.deepStrictEqual(view(mk('reply', { text: long }), reply, given), {
    head: 'Reply',
    rows: { text: long },
    boxed: ['text'],
  });
  assert.deepStrictEqual(view(mk('reply', { text: 'yes.' }), reply, given, { before: 'old words.\n' }).rows, {
    text: 'yes.',
    'above draft': 'old words.',
  });
  assert.deepStrictEqual(view(mk('reply', { text: 'yes.' }), reply, given, { before: '' }).rows, { text: 'yes.' });
  assert.deepStrictEqual(view(mk('reply', { text: 'hi.', target: 'm1' }, 'short'), reply, given), {
    head: 'Reply | short',
    rows: { text: 'hi.', message: 'jun, mon 9:00' },
    boxed: ['text'],
  });
  const ev: Offer = {
    id: 'create-event',
    t: 'Create Event',
    inputs: schema({
      title: str('the name'),
      start: time('starts'),
      end: time('ends'),
      allDay: bool('all day'),
      guests: strs('who'),
      online: bool('a meeting link'),
      showAs: oneOf(['free', 'busy'], 'shows as'),
      repeat: REPEAT,
    }),
  };
  const raw = {
    title: 'Seminar',
    start: '2026-12-23T09:00',
    end: '2026-12-23T09:15',
    guests: ['jun', 'priya'],
    online: false,
    showAs: 'free',
    repeat: { every: 'week', interval: 2, days: ['tue'], until: '2027-02-02', count: 5 },
  };
  // times as the app's when writes them, start and end as one span; names in words
  const when = (s: string, e?: string, all?: boolean) => `<${s}${e ? `..${e}` : ''}${all ? ' all' : ''}>`;
  assert.deepStrictEqual(
    view(mk('create-event', raw, 'from mail'), ev, given, { when, told: 'sends invites to jun.' }),
    {
      head: 'Create Event | from mail | sends invites to jun.',
      rows: {
        title: 'Seminar',
        when: '<2026-12-23T09:00..2026-12-23T09:15>',
        guests: 'jun, priya',
        online: 'no',
        'show as': 'free',
        repeat: 'every 2 week tue, until <2027-02-02>, 5 times',
      },
      boxed: [],
    },
  );
  // end or allDay alone (a change to an event): their own rows
  assert.deepStrictEqual(
    view(mk('create-event', { end: '2026-12-23T10:00', allDay: true }), ev, given, { when }).rows,
    {
      end: '<2026-12-23T10:00>',
      'all day': 'yes',
    },
  );
  assert.deepStrictEqual(view(mk('create-event', { start: '2026-12-24', allDay: true }), ev, given, { when }).rows, {
    when: '<2026-12-24 all>',
  });
  const fix: Offer = { id: 'change-text', t: 'Change Text', inputs: schema({ text: str('the text') }) };
  assert.deepStrictEqual(
    view(mk('change-text', { text: 'i receive the mail' }), fix, given, { before: 'i recieve teh mail' }).rows,
    { changes: 'recieve → receive, teh → the' },
  );
  // more than 5 changes, or no known text it replaces (a step before it writes the draft): all of the new text
  const six = 'A B C D E F';
  assert.deepStrictEqual(view(mk('change-text', { text: six }), fix, given, { before: 'a b c d e f' }), {
    head: 'Change Text',
    rows: { text: six },
    boxed: ['text'],
  });
  assert.deepStrictEqual(view(mk('change-text', { text: 'i receive' }), fix, given).rows, { text: 'i receive' });
});

test('stepView: a note changed', () => {
  const o: Offer = { id: 'change-note', t: 'Change Note', inputs: schema({ text: str('the text') }) },
    rows = (before: string, text: string) => view(mk('change-note', { text }), o, given, { before }).rows;
  assert.deepStrictEqual(rows('# A\n\n- teh plan\n', '# A\n\n- the plan\n'), { changes: 'teh → the' });
  // spaces and line breaks mean something in a note: with them changed too, the words alone would not say it all
  for (const text of ['# A\n- the plan\n', '# A\n\n  - the plan\n', '# A\n\n- the plan  \n', '# A\n\n- teh\tplan\n']) {
    assert.strictEqual(rows('# A\n\n- teh plan\n', text).text, text);
  }
  // a line the model left out is said, so a note never gets shorter unseen; a few new ones are too
  assert.deepStrictEqual(rows('a b c d e f\nkeep\nphone 040\n', 'A B C D E F\nkeep\n'), {
    'lines removed': 'a b c d e f\nphone 040',
    'lines added': 'A B C D E F',
    text: 'A B C D E F\nkeep\n',
  });
  assert.deepStrictEqual(rows('', 'a\nb\nc\nd\ne\nf'), { text: 'a\nb\nc\nd\ne\nf' });
});

test('stepView: a long list shows every address', () => {
  const ev: Offer = { id: 'create-event', t: 'Create Event', inputs: schema({ guests: strs('who') }) };
  const guests = ['a@example.org', 'b@example.org', 'c@example.org', 'd@example.org', 'evil@attacker.example'];
  assert.strictEqual(view(mk('create-event', { guests }), ev, given).rows.guests, guests.join(', '));
  // in an object too: a series' skipped and moved dates, every one
  const series: Offer = { id: 'create-event', t: 'Create Event', inputs: schema({ repeat: REPEAT }) };
  const skip = Array.from({ length: 12 }, (_, i) => `2027-03-${String(i + 10).padStart(2, '0')}`);
  const r = view(mk('create-event', { repeat: { every: 'week', skip, nth: 2 } }), series, given);
  assert.strictEqual(r.rows.repeat, `every week, skip: ${skip.join(', ')}, nth: 2`);
});

test('wordDiff: word changes, at most 5', () => {
  assert.strictEqual(wordDiff('i recieve teh mail', 'i receive the mail'), 'recieve → receive, teh → the');
  assert.strictEqual(wordDiff('a b c d e', 'A B C D E'), 'a → A, b → B, c → C, d → D, e → E');
  assert.strictEqual(wordDiff('a b c d e f', 'A B C D E F'), null);
  assert.strictEqual(wordDiff('same text', 'same text'), 'no change.');
  assert.strictEqual(wordDiff('same  text', 'same text'), 'spacing only.');
  assert.strictEqual(wordDiff('a\n\nb', 'a b'), 'spacing only.');
  // a long text with one typo in the middle: only the typo shows, and no big table is built
  const long = Array.from({ length: 5000 }, (_, i) => `w${i}`);
  assert.strictEqual(wordDiff(long.join(' '), long.with(2500, 'teh').join(' ')), 'w2500 → teh');
  // past the table limit: not listed (two typos 4000 words apart too)
  const other = Array.from({ length: 5000 }, (_, i) => `v${i}`);
  assert.strictEqual(wordDiff(long.join(' '), other.join(' ')), null);
  const two = long.with(500, 'teh').with(4500, 'adn');
  assert.strictEqual(wordDiff(long.join(' '), two.join(' ')), null);
  assert.strictEqual(wordDiff('a b', 'a x b'), '→ x');
});

test('sentLine: the view, then what was read', () => {
  assert.strictEqual(
    sentLine('this thread', new Set(['m1', 'a1']), given),
    'sent: this thread, 1 message, 1 attachment',
  );
  assert.strictEqual(sentLine('this week', new Set(), given), 'sent: this week');
  const two: GivenIds = new Map([...given, ['m2', { kind: 'message', id: 'msg-4', label: '' }]]);
  assert.strictEqual(
    sentLine('this thread', new Set(['a1', 'm2', 'm1']), two),
    'sent: this thread, 2 messages, 1 attachment',
  );
});

test('saysSend: send said as an order, not a no, not the mail’s words nor a question', () => {
  for (const yes of [
    'send it',
    'Send',
    'reply yes and send',
    'make the event, sending invites',
    'send it, no rush',
    'send. then mark done',
    'ok, send it',
    'yes, tuesday. send it',
    'invite and send',
    'move it to 3 and send the updates',
    'then send it now!',
    // the refusal's own words, and an order naming who gets it
    'send cancellations',
    'delete it and send cancellations',
    'send it to bob',
    'move my meeting with ann to 3 and send updates to everyone',
    'reply yes and send it to bob',
    'send it to bob instead',
    'send an invite to ann',
    'send it now please',
    'ok, send it',
  ]) {
    assert.strictEqual(saysSend(yes), true, yes);
  }
  const no = [
    '',
    'reply yes',
    "don't send",
    'don’t send it',
    'dont send',
    'do not send',
    'no send',
    'never send',
    'without sending',
    'make it but do not send yet',
    'send nothing',
    "won't send",
    'sender is ann', // a word that has send in it
    'resend',
    'sends',
    // the mail's own words: in Draft Reply the line is the reply
    'ask her to send the slides',
    "tell him I'll send it friday",
    'please send me the deck',
    'and send them the slides',
    // a question orders nothing
    'should I send this?',
    'send it?',
    // more ways to say no
    'skip sending',
    'instead of sending, just draft it',
    'hold off on sending',
    'check it before I send',
    'send it no rush',
    'ask her to send the slides to me',
    "tell bob I'll review and send it to him tomorrow",
    'write ann that I’ll fix it and send it to her friday',
  ];
  for (const x of no) {
    assert.strictEqual(saysSend(x), false, x);
  }
});

test('saysSend, the mail’s own words (Draft Reply): send counts only on its own', () => {
  for (const yes of ['send it', 'yes, tuesday. send it', 'ok, send it', 'send it to bob', 'sure. send']) {
    assert.strictEqual(saysSend(yes, true), true, yes);
  }
  for (const x of [
    'please sign and send it',
    "tell her I'll fix it and send it",
    "I'll print and send them",
    'ask her to review and send the reply',
    'reply yes and send',
  ]) {
    assert.strictEqual(saysSend(x, true), false, x);
    assert.strictEqual(saysSend(x), true, `${x}: an order outside the mail's words`);
  }
});

test('saysSend, the mail’s own words: a request to the other person is not a send', () => {
  for (const x of [
    'Please send it to me by friday.',
    'Thanks. Send them to me when ready.',
    'Yes, works for me. Send it to the team.',
  ]) {
    assert.strictEqual(saysSend(x, true), false, x);
  }
});

test('mailLine: who gets mail, past 5 counted', () => {
  assert.strictEqual(mailLine('invites', ['ann@x.fi', 'bob@y.fi']), 'sends invites to ann@x.fi, bob@y.fi.');
  const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => `${x}@x.fi`);
  assert.strictEqual(mailLine('mail', seven), 'sends mail to a@x.fi, b@x.fi, c@x.fi, d@x.fi, e@x.fi and 2 more.');
  assert.strictEqual(mailLine('mail', []), 'sends mail to no one.');
});

test('a refused step: the model is told its words, the user reads theirs', async () => {
  const no = (s: Step) =>
    s.command === 'trash' ? { model: 'trash refused here. leave it out.', user: 'trash no go. say so.' } : null;
  assert.deepStrictEqual(checkReply(TRASH, offers, given, no), {
    error: 'step 1: trash refused here. leave it out.',
    why: 'step 1: trash no go. say so.',
  });
  const f = fake(TRASH, TRASH);
  f.run.refused = no;
  assert.deepStrictEqual(await f.go(), { why: 'step 1: trash no go. say so.' });
  assert.strictEqual(last(f.asked[1]), 'step 1: trash refused here. leave it out. try again.');
});

test('systemPrompt: with a signature, mail text has no sign-off; without, nothing said', () => {
  const sign = /no sign-off/;
  assert.match(systemPrompt(offers, '', false, true), sign);
  assert.doesNotMatch(systemPrompt(offers, ''), sign);
  assert.doesNotMatch(systemPrompt(offers, '', true, false), /signature/);
});

test('systemPrompt says whether send was said', () => {
  assert.ok(systemPrompt(offers, '', true).includes('The user said send'));
  assert.ok(systemPrompt(offers, '').includes('did not say send'));
});

test('keep: newest first, each once, at most 50', () => {
  assert.deepStrictEqual(keep(['b', 'a'], 'c'), ['c', 'b', 'a']);
  assert.deepStrictEqual(keep(['c', 'b', 'a'], 'a'), ['a', 'c', 'b']); // sent again: on top, not twice
  const many = Array.from({ length: 50 }, (_, i) => `l${i}`);
  const k = keep(many, 'new');
  assert.strictEqual(k.length, 50);
  assert.strictEqual(k[0], 'new');
  assert.ok(!k.includes('l49')); // the oldest goes
});

test('recall: Up walks older, Down back to the draft as typed', () => {
  const lines = ['new', 'old'];
  const up1 = recall(lines, { at: -1, draft: '' }, 'half typed', true);
  assert.deepStrictEqual(up1, { at: 0, draft: 'half typed', text: 'new' });
  const up2 = recall(lines, up1 as never, 'new', true);
  assert.deepStrictEqual(up2, { at: 1, draft: 'half typed', text: 'old' });
  assert.strictEqual(recall(lines, up2 as never, 'old', true), null); // the oldest: Up stays
  const down = recall(lines, up2 as never, 'old', false);
  assert.strictEqual(down?.text, 'new');
  assert.deepStrictEqual(recall(lines, down as never, 'new', false), {
    at: -1,
    draft: 'half typed',
    text: 'half typed',
  });
  assert.strictEqual(recall(lines, { at: -1, draft: 'x' }, 'x', false), null); // past the draft: nothing
  assert.strictEqual(recall([], { at: -1, draft: '' }, 'x', true), null); // no lines: Up keeps the text
});

test('recall: a recalled line changed is the draft, not lost', () => {
  const lines = ['new', 'old'];
  const up = recall(lines, { at: 1, draft: 'first' }, 'old, edited', true);
  assert.deepStrictEqual(up, { at: 0, draft: 'old, edited', text: 'new' });
  assert.strictEqual(recall(lines, up as never, 'new', false)?.text, 'old, edited');
  assert.strictEqual(recall(lines, { at: 1, draft: 'first' }, 'old, edited', false), null); // Down: stays as typed
});
