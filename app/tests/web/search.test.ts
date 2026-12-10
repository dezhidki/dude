// Run: node tests/web/search.test.ts
import assert from 'node:assert';
import type { Thread } from '../../web/api.ts';
import { DemoBackend } from '../../web/demo.ts';
import { completions, dropsRoom, keepsRoom, matchQuery, matchRooms, roomLead } from '../../web/search.ts';

const maya = {
  from: { name: 'Maya Lindqvist', address: 'maya@cs.example.edu' },
  to: [
    { name: 'Me', address: 'me@example.edu' },
    { name: 'Lena V', address: 'lena@example.edu' },
  ],
  subject: 'Thesis chapter 3: draft',
  snippet: 'Comments are in. Be brilliant on Friday.',
  unread: true,
  starred: false,
  list: false,
  atts: [{ name: 'Chapter3.PDF' }],
  size: 2.5 * 1048576,
};

const news = {
  from: { name: 'The Weekly Byte', address: 'hello@weeklybyte.example' },
  to: [{ name: '', address: 'me@example.edu' }],
  subject: 'Ten keyboard tricks',
  snippet: 'unsubscribe any time',
  unread: false,
  starred: true,
  list: true,
};

const bare = { from: { address: 'x@badexample.edu' }, subject: '' }; // no to, atts, size, snippet
const all = { maya, news, bare };

const hits = (q: string | undefined) =>
  (Object.keys(all) as (keyof typeof all)[]).filter((k) => matchQuery(all[k] as Partial<Thread>, q)).join(' ');

// nothing typed: everything matches
assert.strictEqual(hits(''), 'maya news bare');
assert.strictEqual(hits(undefined), 'maya news bare');
assert.strictEqual(hits('   '), 'maya news bare');

// plain words: anywhere in subject, preview, sender name or address; any case; every word must match
assert.strictEqual(hits('thesis'), 'maya');
assert.strictEqual(hits('BRILLIANT'), 'maya');
assert.strictEqual(hits('lindqvist'), 'maya');
assert.strictEqual(hits('weeklybyte'), 'news');
assert.strictEqual(hits('friday thesis'), 'maya');
assert.strictEqual(hits('friday tricks'), '');
assert.strictEqual(hits('-thesis'), 'news bare');
assert.strictEqual(hits('-thesis -tricks'), 'bare');

// "exact phrase", also negated
assert.strictEqual(hits('"be brilliant"'), 'maya');
assert.strictEqual(hits('"brilliant be"'), '');
assert.strictEqual(hits('-"be brilliant"'), 'news bare');

// from: name or address, quoted full names, negated, key in any case
assert.strictEqual(hits('from:maya'), 'maya');
assert.strictEqual(hits('from:"maya lindqvist"'), 'maya');
assert.strictEqual(hits('from:"Lindqvist, Maya"'), '');
assert.strictEqual(hits('from:weeklybyte.example'), 'news');
assert.strictEqual(hits('FROM:Maya'), 'maya');
assert.strictEqual(hits('-from:maya'), 'news bare');

// to: / cc: / bcc: look at everyone the mail went to
assert.strictEqual(hits('to:lena'), 'maya');
assert.strictEqual(hits('cc:lena'), 'maya');
assert.strictEqual(hits('bcc:"lena v"'), 'maya');
assert.strictEqual(hits('to:me@example.edu'), 'maya news');
assert.strictEqual(hits('-to:lena'), 'news bare');

// subject: only the subject
assert.strictEqual(hits('subject:chapter'), 'maya');
assert.strictEqual(hits('subject:brilliant'), '');
assert.strictEqual(hits('subject:"chapter 3:"'), 'maya');

// domain: the sender's domain or one under it, with or without @
assert.strictEqual(hits('domain:example.edu'), 'maya');
assert.strictEqual(hits('domain:cs.example.edu'), 'maya');
assert.strictEqual(hits('domain:@weeklybyte.example'), 'news');
assert.strictEqual(hits('domain:ample.edu'), ''); // not badexample.edu or example.edu
assert.strictEqual(hits('domain:badexample.edu'), 'bare');
assert.strictEqual(hits('-domain:example.edu'), 'news bare');

// is: unread / read / starred / list; anything else matches nothing
assert.strictEqual(hits('is:unread'), 'maya');
assert.strictEqual(hits('is:read'), 'news bare');
assert.strictEqual(hits('is:starred'), 'news');
assert.strictEqual(hits('is:list'), 'news');
assert.strictEqual(hits('IS:UNREAD'), 'maya');
assert.strictEqual(hits('-is:unread'), 'news bare');
assert.strictEqual(hits('is:important'), '');

// has: attachment(s) / list
assert.strictEqual(hits('has:attachment'), 'maya');
assert.strictEqual(hits('has:attachments'), 'maya');
assert.strictEqual(hits('-has:attachment'), 'news bare');
assert.strictEqual(hits('has:list'), 'news');
assert.strictEqual(hits('has:drive'), '');

// filename: part of an attachment's name, any case
assert.strictEqual(hits('filename:pdf'), 'maya');
assert.strictEqual(hits('filename:chapter3'), 'maya');
assert.strictEqual(hits('filename:docx'), '');

// larger: / smaller: bytes, k, m, g (with or without b), decimals; a bad size matches nothing
assert.strictEqual(hits('larger:2M'), 'maya');
assert.strictEqual(hits('larger:2.5m'), ''); // not larger than itself
assert.strictEqual(hits('larger:2000kb'), 'maya');
assert.strictEqual(hits('larger:1g'), '');
assert.strictEqual(hits('smaller:3m'), 'maya news bare'); // no size counts as 0
assert.strictEqual(hits('smaller:100'), 'news bare');
assert.strictEqual(hits('larger:big'), '');
assert.strictEqual(hits('-larger:2m'), 'news bare');

// words combine: all must hold
assert.strictEqual(hits('from:maya is:unread has:attachment thesis'), 'maya');
assert.strictEqual(hits('from:maya is:read'), '');
assert.strictEqual(hits('is:starred -from:maya tricks'), 'news');

// an unknown word: is looked for as text (its part after the colon)
assert.strictEqual(hits('foo:tricks'), 'news');

// the demo mailbox searches with it, and also understands in:<folder>
const demo = async (q: string) => (await DemoBackend.search(q)).map((t) => t.id).join(' ');

assert.strictEqual(await demo('from:maya'), 'd1 d15');
assert.strictEqual(await demo('poster'), 'd3 d17');
assert.strictEqual(await demo('poster in:sent'), 'd17');
assert.strictEqual(await demo('in:done'), 'd16');
assert.strictEqual(await demo('in:inbox has:attachment'), 'd3 d12');
assert.strictEqual(await demo('domain:example.edu is:unread'), 'd1 d4');
assert.strictEqual(await demo('larger:1m filename:jpg'), 'd12');
assert.strictEqual(await demo('is:list -from:codehost'), 'd6 d8 d10 d14');
assert.strictEqual(await demo('nothing-like-this'), '');
// completions: the word under the caret
const ctx = {
  people: (q: string) =>
    [{ name: 'Maya L', address: 'maya@x.example' }].filter((p) => p.name.toLowerCase().startsWith(q) || !q),
  folders: [
    { path: 'Work/Keep Me', name: 'Keep Me' },
    { path: 'Receipts', name: 'Receipts' },
  ],
  gmail: false,
};
const ins = (t: string, g = false) =>
  completions(t, t.length, { ...ctx, gmail: g })?.items.map((i) => i.insert) ?? null;
assert.deepStrictEqual(ins('f'), ['from:', 'filename:']);
assert.deepStrictEqual(ins('budget -f'), ['from:', 'filename:']); // keeps the '-'
assert.strictEqual(completions('budget -f', 9, { ...ctx })?.start, 8);
assert.deepStrictEqual(ins('from:ma'), ['from:maya@x.example ']);
assert.deepStrictEqual(ins('from:'), ['from:maya@x.example ']); // top people when empty
assert.deepStrictEqual(ins('is:'), ['is:unread ', 'is:read ', 'is:starred ']);
assert.deepStrictEqual(ins('has:'), ['has:attachment ']);
assert.ok(ins('in:')?.includes('in:"Work/Keep Me" ')); // quoted: a space
assert.ok(ins('in:')?.includes('in:done '));
assert.ok(!ins('in:', true)?.includes('in:done '));
assert.ok(ins('in:', true)?.includes('in:anywhere '));
assert.deepStrictEqual(ins('label:', true), ['label:work-keep-me ', 'label:receipts ']);
assert.strictEqual(ins('label:'), null); // Outlook: no label:
assert.strictEqual(ins('budget '), null); // nothing under the caret
assert.strictEqual(ins('xyz'), null); // a plain word: no list
// an empty box: the common words, so nobody has to remember them
assert.deepStrictEqual(ins(''), ['from:', 'to:', 'subject:', 'in:', 'is:', 'has:', 'before:', 'after:']);
// domain: every known person's domain, not only the top 6 people's (people() gives 6 unless asked for more)
const many = Array.from({ length: 8 }, (_, i) => ({ name: `P${i}`, address: `p${i}@d${i}.example` }));
const doms = (t: string) =>
  completions(t, t.length, { ...ctx, people: (_q: string, max = 6) => many.slice(0, max) })?.items.map((i) => i.insert);
assert.deepStrictEqual(doms('domain:d7'), ['domain:d7.example ']);
assert.strictEqual(doms('domain:')?.length, 6); // a short list, as for people
// rooms for an event's where: every typed word, any order, accents folded; the list's order kept
const rs = [
  { name: 'Main, U356 (Seminar) [24]', address: 'u356@x.fi' },
  { name: 'Dipoli, 0.041 (Järvinen) [6]', address: 'j@x.fi' },
];
assert.deepStrictEqual(
  matchRooms(rs, 'u356').map((r) => r.address),
  ['u356@x.fi'],
);
assert.deepStrictEqual(
  matchRooms(rs, 'jarvinen dipoli').map((r) => r.address),
  ['j@x.fi'],
); // accents fold, every word, any order
assert.deepStrictEqual(matchRooms(rs, 'dipoli u356'), []);
// one letter is enough; a room with a word starting with it comes first, the list's order kept within
const ka = [
  { name: 'Dipoli, 1.073 (Poli) [16]', address: 'poli@x.fi' },
  { name: 'Main, U356 (Seminar) [24]', address: 'u356@x.fi' },
  { name: 'Konemiehentie 2, A106 [30]', address: 'a106@x.fi' },
  { name: 'Konemiehentie 2, A112 [12]', address: 'a112@x.fi' },
];
assert.deepStrictEqual(
  matchRooms(ka, 'a').map((r) => r.address),
  ['a106@x.fi', 'a112@x.fi', 'u356@x.fi'],
); // Main has an a inside a word
assert.deepStrictEqual(
  matchRooms(ka, 'a1').map((r) => r.address),
  ['a106@x.fi', 'a112@x.fi'],
);
assert.deepStrictEqual(
  matchRooms(ka, 'poli').map((r) => r.address),
  ['poli@x.fi'],
); // (Poli) starts a word, Dipoli holds it inside: one room
assert.deepStrictEqual(
  matchRooms(ka, '1.0').map((r) => r.address),
  ['poli@x.fi'],
);
assert.strictEqual(roomLead('Konemiehentie 2, A106 [30]', 'a 2'), 2);
assert.strictEqual(roomLead('Main, U356 (Seminar) [24]', 'a'), 0);
assert.deepStrictEqual(matchRooms(ka, '').length, 4); // empty matches all: the caller shows rooms booked before instead
assert.strictEqual(keepsRoom('Main, U356 (Seminar) [24] – bring laptop', rs[0]), true);
assert.strictEqual(keepsRoom('main, u356 (seminar) [24]', rs[0]), true);
assert.strictEqual(keepsRoom('Zoom', rs[0]), false);
assert.strictEqual(keepsRoom('', rs[0]), false);
// an edit of where frees the room only when the text named it and no longer does, or is empty
const u356 = 'Main, U356 (Seminar) [24]';
assert.strictEqual(dropsRoom(u356, 'Zoom', rs[0]), true); // another place
assert.strictEqual(dropsRoom(u356, 'Main, U356 (Seminar) [2', rs[0]), true); // mid-name
assert.strictEqual(dropsRoom(u356, `${u356} – laptop`, rs[0]), false);
assert.strictEqual(dropsRoom('Room B204', 'Room B204, 2nd floor', rs[0]), false); // never named: an Outlook booking stays
assert.strictEqual(dropsRoom('Room B204', '  ', rs[0]), true); // cleared
console.log('search ok');
