// Run: node tests/web/aiplan.test.ts

import assert from 'node:assert';
import { test } from 'node:test';
import { checkReply, exchange, type GivenIds, type Offer, type Run, systemPrompt } from '../../web/aiplan.ts';
import type { AiTurn } from '../../web/api.ts';
import { ref, schema, str, time } from '../../web/inputs.ts';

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
  const f = fake(reads('m1'), reads('m1'), reads('m1'), reads('m1'), reads('m1'), TRASH);
  assert.ok('plan' in (await f.go()));
  assert.ok(last(f.asked[5])?.startsWith('no more reads. plan now.'));
  const g = fake(...Array.from({ length: 6 }, () => reads('m1')));
  assert.deepStrictEqual(await g.go(), { why: 'no more reads. plan now.' });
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
