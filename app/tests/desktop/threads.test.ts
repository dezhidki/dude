// Run: node tests/desktop/threads.test.ts
import assert from 'node:assert';
import { mid } from '../../desktop/addresses.ts';
import { chainIds, group, groupAcross, type Item } from '../../desktop/threads.ts';

const m = (uid: number, messageId: string, headers: string, subject = 'Same subject', date = uid) =>
  ({
    uid,
    messageId,
    chain: chainIds(headers),
    subject,
    date,
    from: {},
    snippet: '',
  }) as Item;

const msgs = [
  m(1, '<a@x>', ''),
  m(2, '<b@x>', 'In-Reply-To: <a@x>\r\nReferences: <a@x>'),
  m(3, '<c@x>', 'References: <a@x>\r\n <b@x>'), // folded header
  m(4, '<d@x>', ''), // same subject, unrelated
  m(5, '<e@x>', 'Thread-Index: AdtXyZ1234567890abcdefghijklmnopq'),
  m(6, '<f@x>', 'Thread-Index: AdtXyZ1234567890abcdefghijklmnopqrstuvAAAA'),
];

const g = group(msgs, 'INBOX');
// a Drafts list's conversations say they're drafts; another folder's don't
assert.ok(group(msgs, 'Drafts', true).every((t) => t.draft === true));
assert.ok(g.every((t) => !('draft' in t)));
const sizes = g.map((t) => t.count).sort();
assert.deepStrictEqual(sizes, [1, 2, 3], JSON.stringify(g.map((t) => t.uids)));
assert.ok(g.every((t) => !('chain' in t)));
// every message's Message-ID, in the order of its uids: the start finds a kept mail's copy in Drafts by any of them
const three = g.find((t) => t.count === 3);
assert.deepStrictEqual(
  [three?.uids, three?.mids],
  [
    [1, 2, 3],
    ['<a@x>', '<b@x>', '<c@x>'],
  ],
);

assert.strictEqual(
  g
    .find((t) => t.count === 3)
    ?.uids?.sort()
    .join(),
  '1,2,3',
);

const rank = (f: string) => ({ INBOX: 0, Archive: 2, Sent: 3 })[f] ?? 9;
const across = groupAcross(
  [
    { ...m(5, '<a@x>', ''), folder: 'INBOX', date: 5 },
    { ...m(5, '<b@x>', 'In-Reply-To: <a@x>'), folder: 'Sent', date: 6 },
    { ...m(9, '<c@x>', ''), folder: 'Archive', date: 3 },
  ],
  rank,
);
assert.strictEqual(across.length, 2);
assert.strictEqual(across[0].folder, 'INBOX');
assert.deepStrictEqual(across[0].uids, [5]);
assert.strictEqual(across[0].count, 2); // same uid, other folder: not the same message
assert.strictEqual(across[0].id, 'INBOX:5');
// AO3: with the Message-IDs of the uids it names, so a todo kept from a search row finds its mail once it is done
assert.deepStrictEqual(across[0].mids, ['<a@x>']);
assert.strictEqual(across[1].folder, 'Archive');

// same mail in INBOX and a moved copy in Archive, plus a newer reply in Sent: one result
const dup = groupAcross(
  [
    { ...m(7, '<a@x>', '', 'Hello', 1), folder: 'INBOX', from: { name: 'A', address: 'a@x' }, snippet: 'first' },
    { ...m(3, '<a@x>', '', 'Hello', 1), folder: 'Archive', from: { name: 'A', address: 'a@x' }, snippet: 'first' },
    {
      ...m(4, '<b@x>', 'In-Reply-To: <a@x>', 'Re: Hello', 2),
      folder: 'Sent',
      from: { name: 'Me', address: 'me@x' },
      snippet: 'reply',
    },
  ],
  rank,
);
assert.strictEqual(dup.length, 1);
assert.strictEqual(dup[0].count, 2); // distinct Message-IDs, not 3 rows
assert.strictEqual(dup[0].folder, 'INBOX');
assert.deepStrictEqual(dup[0].uids, [7]);
assert.strictEqual(dup[0].id, 'INBOX:7');
assert.strictEqual(dup[0].subject, 'Re: Hello');
assert.strictEqual(dup[0].snippet, 'reply');
assert.strictEqual(dup[0].from.name, 'Me');

// a file keeps its own mail's folder: the row is in INBOX, your reply with the file in Sent
const file = (name: string, uid: number) => ({ name, type: 'text/plain', size: 4, uid });
const split = groupAcross(
  [
    { ...m(4000, '<a@x>', ''), folder: 'INBOX', atts: [file('agenda.txt', 4000)] },
    { ...m(57, '<b@x>', 'In-Reply-To: <a@x>'), folder: 'Sent', atts: [file('plan-a.txt', 57)] },
  ],
  rank,
);
assert.strictEqual(split[0].folder, 'INBOX');
assert.deepStrictEqual(
  split[0].atts?.map((a) => [a.name, a.folder, a.uid]),
  [
    ['agenda.txt', 'INBOX', 4000],
    ['plan-a.txt', 'Sent', 57],
  ],
);

console.log('threads ok');

// AO2: a Message-ID as mailparser spells it, so the envelope's (as written) and the window's compare: <> where missing
assert.strictEqual(mid('plan-1234@host.example'), '<plan-1234@host.example>');
assert.strictEqual(mid(' <a@x> '), '<a@x>');
assert.strictEqual(mid('<plan@x> (added by gw)'), '<plan@x> (added by gw)>');
assert.strictEqual(mid(''), undefined);
assert.strictEqual(mid(undefined), undefined);
