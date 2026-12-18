// Run: node tests/web/reply.test.ts
import assert from 'node:assert';

const { keptList, replyAllOf, replyRecipients, rtaOf, rtaReplyTo, toPeople } = await import('../../web/reply.ts');

const me = 'me@a.fi';
const p = (address: string, name = '') => ({ name, address });
const addrs = (l: { address: string }[]) => l.map((x) => x.address);
const base = { from: p('f@x.fi'), to: [p(me), p('t@y.fi')], cc: [p('c@z.fi')] };

// no Reply-To: as before
let r = replyRecipients(base, 'reply', me);
assert.deepStrictEqual(addrs(r.to), ['f@x.fi']);
r = replyRecipients(base, 'replyall', me);
assert.deepStrictEqual([addrs(r.to), addrs(r.cc)], [['f@x.fi'], ['t@y.fi', 'c@z.fi']]);
r = replyRecipients({ ...base, from: p(me), to: [p('t@y.fi')] }, 'reply', me); // your own mail
assert.deepStrictEqual(addrs(r.to), ['t@y.fi']);

// Reply-To = From, other case: same
const same = { ...base, replyTo: [p('F@X.fi')] };
assert.deepStrictEqual(replyRecipients(same, 'reply', me), replyRecipients(base, 'reply', me));
assert.deepStrictEqual(replyRecipients(same, 'replyall', me), replyRecipients(base, 'replyall', me));

// a list
const list = { ...base, replyTo: [p('list@x.fi')] };
assert.deepStrictEqual(addrs(replyRecipients(list, 'reply', me).to), ['list@x.fi']);
r = replyRecipients(list, 'replyall', me);
assert.deepStrictEqual([addrs(r.to), addrs(r.cc)], [['list@x.fi'], ['t@y.fi', 'c@z.fi']]);

// sent with RTA by someone else
const rta = { from: p('f@x.fi'), to: [p('s@y.fi')], cc: [p('c@z.fi')], replyTo: [p(me), p('s@y.fi'), p('c@z.fi')] };
assert.deepStrictEqual(addrs(replyRecipients(rta, 'reply', me).to), ['s@y.fi', 'c@z.fi']);

// your own mail ignores its Reply-To
const own = { from: p(me), to: [p('t@y.fi')], cc: [p('c@z.fi')], replyTo: [p('team@x.fi')] };
assert.deepStrictEqual(addrs(replyRecipients(own, 'reply', me).to), ['t@y.fi']);
r = replyRecipients(own, 'replyall', me);
assert.deepStrictEqual([addrs(r.to), addrs(r.cc)], [['t@y.fi'], ['c@z.fi']]);

// Reply-To entries with no address fall back to From
for (const bad of [[p('')], [p('', 'noreply')], [{ name: 'undisclosed-recipients', address: '' }]]) {
  r = replyRecipients({ ...base, replyTo: bad }, 'reply', me);
  assert.deepStrictEqual(addrs(r.to), ['f@x.fi']);
}

// Reply all on an RTA mail: never you
r = replyRecipients(rta, 'replyall', me);
assert.deepStrictEqual([addrs(r.to), addrs(r.cc)], [['s@y.fi', 'c@z.fi'], []]);
// Reply-To is only you: the normal rules
assert.deepStrictEqual(replyRecipients({ ...base, replyTo: [p(me)] }, 'reply', me), replyRecipients(base, 'reply', me));
assert.deepStrictEqual(
  replyRecipients({ ...base, replyTo: [p(me)] }, 'replyall', me),
  replyRecipients(base, 'replyall', me),
);

// a lone To (you don't count) is the one who replies: left out; two or more stay in
assert.strictEqual(replyAllOf(me, 'S <s@y.fi>, me@a.fi', 'c@z.fi, S@Y.fi'), 'me@a.fi, c@z.fi, S@Y.fi');
assert.strictEqual(replyAllOf(me, 'S <s@y.fi>, s@y.fi', ''), 'me@a.fi');
assert.strictEqual(replyAllOf(me, 'S <s@y.fi>, t@y.fi', 'c@z.fi, S@Y.fi'), 'me@a.fi, S <s@y.fi>, t@y.fi, c@z.fi');

// a lone To that is the mailing list stays in
assert.strictEqual(replyAllOf(me, 'Dev <DEV@l.fi>', 'c@z.fi', 'dev@l.fi'), 'me@a.fi, Dev <DEV@l.fi>, c@z.fi');
assert.strictEqual(replyAllOf(me, 's@y.fi', 'c@z.fi', 'dev@l.fi'), 'me@a.fi, c@z.fi');
assert.strictEqual(rtaReplyTo(true, me, 'dev@l.fi', '', '', 'dev@l.fi'), 'me@a.fi, dev@l.fi');
// a saved draft's list: its lone To, when its Reply-To kept it
assert.strictEqual(keptList(me, 'Dev <dev@l.fi>, me@a.fi', 'me@a.fi, DEV@l.fi'), 'Dev <dev@l.fi>');
assert.strictEqual(keptList(me, 'dev@l.fi', 'me@a.fi'), undefined);
assert.strictEqual(keptList(me, 's@y.fi, dev@l.fi', 'me@a.fi, s@y.fi, dev@l.fi'), undefined);

assert.strictEqual(rtaOf({ ...rta, to: [p('s@y.fi')], cc: [p('c@z.fi')] }, me), true); // before 0.5.4: lone To in
assert.strictEqual(rtaOf({ ...rta, to: [p('s@y.fi')], cc: [p('c@z.fi')], replyTo: [p(me), p('c@z.fi')] }, me), true);
assert.strictEqual(rtaOf({ ...rta, to: [p('s@y.fi'), p('t@y.fi')], cc: [], replyTo: [p(me)] }, me), false);
assert.strictEqual(rtaOf(base, me), false);
assert.strictEqual(rtaOf(list, me), false);
// a draft reopened from Drafts with an entry kept aside (nope): it is in To or Cc but in no Reply-To, and RTA is still on
const two = { from: p(me), replyTo: [p(me), p('a@x.fi'), p('b@y.fi'), p('c@z.fi')] };
assert.strictEqual(
  rtaOf({ ...two, to: [p('a@x.fi'), p('b@y.fi'), p('nope')], cc: [p('c@z.fi'), p('"Doe, Ja')] }, me),
  true,
);

// RTA and Bcc never mix
assert.strictEqual(rtaReplyTo(true, me, 's@y.fi', '', ''), 'me@a.fi');
assert.strictEqual(rtaReplyTo(true, me, 's@y.fi', '', ' b@z.fi '), undefined);
assert.strictEqual(rtaReplyTo(false, me, 's@y.fi', '', ''), undefined);
assert.strictEqual(rtaOf({ ...rta, bcc: [p('b@z.fi')] }, me), false);
assert.strictEqual(rtaOf({ ...rta, bcc: [] }, me), true);
// a To box as people: a quoted name keeps its comma
assert.deepStrictEqual(toPeople('"Doe, Jane" <j@x.fi>; b@y.fi, Bo Ek <bo@z.fi>'), [
  p('j@x.fi', 'Doe, Jane'),
  p('b@y.fi'),
  p('bo@z.fi', 'Bo Ek'),
]);
console.log('reply ok');
