// Run: node tests/desktop/mail.test.ts (no network: a fake mail server stands in for Outlook and Gmail)
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import type { Acct } from '../../desktop/oauth.ts';
import { wrap } from '../../desktop/wrap.ts';
import type { Invite, Person, Thread } from '../../web/api.ts';
import { fakeModules } from './fake-modules.ts';

// ---------- a fake IMAP server: folders of messages, and a log of every search asked ----------
type FakeMsg = ReturnType<typeof msg>;

let boxes: Record<string, FakeMsg[]> = {},
  searched: [string, unknown][] = [],
  labelled: [string, string, string[], boolean][] = [],
  created: string[] = [],
  failing: string | null = null,
  byHeader: 'exact' | 'none' | 'loose' = 'exact'; // a server's HEADER search: none (Message-ID not indexed), or loose
const appended: string[] = [],
  turns: string[] = []; // each folder lock, what was fetched and flagged while it was held, and its release

const msg = (
  uid: number,
  subject: string,
  from: Person,
  date: number,
  o: { flags?: string[]; list?: boolean; att?: string } = {},
) => ({
  uid,
  flags: new Set(o.flags || []),
  envelope: { messageId: `<${uid}@x>`, subject, date: new Date(date), from: [from], to: [] },
  headers: Buffer.from(o.list ? 'List-Id: <news.example>' : ''),
  bodyStructure: o.att
    ? {
        childNodes: [
          { type: 'text/plain' },
          { type: 'application/pdf', disposition: 'attachment', dispositionParameters: { filename: o.att } },
        ],
      }
    : { type: 'text/plain' },
  source: Buffer.from(`Subject: ${subject}\r\n\r\nhello`),
  size: 100,
});

class FakeImap {
  static made = 0;
  static holds: Promise<void>[] = []; // a connect takes the next one, and lands when it does
  out = false;
  declare box: string;
  declare mailbox: { uidValidity: bigint; exists: number };
  usable = true;
  h: Record<string, () => void> = {};
  constructor() {
    FakeImap.made++;
  }
  on(ev: string, f: () => void) {
    this.h[ev] = f;
  }
  async connect() {
    await FakeImap.holds.shift();
  }
  async logout() {
    this.out = true;
  }
  async list() {
    const use: Record<string, string> = {
      Archive: '\\Archive',
      Sent: '\\Sent',
      '[Gmail]/All Mail': '\\All',
      Rubbish: '\\Junk',
      Moderated: '\\Junk', // a second Spam by mark: roleMap takes one, the mark alone keeps this one out
    };
    return Object.keys(boxes).map((path) => ({ path, delimiter: '/', specialUse: use[path], flags: new Set() }));
  }
  async mailboxCreate(p: string | string[]) {
    created.push(...[p].flat());
    return { path: [p].flat().join('/') };
  }
  async getMailboxLock(box: string) {
    this.box = box;
    this.mailbox = { uidValidity: 1n, exists: (boxes[box] || []).length };
    turns.push(`lock ${box}`);
    return { release: () => void turns.push(`release ${box}`) };
  }
  async append(_box: string, raw: Buffer) {
    appended.push(raw.toString());
    return { uid: 7 };
  }
  async search(criteria: unknown) {
    searched.push([this.box, criteria]);
    if (this.box === failing) {
      throw new Error('server said no');
    }
    type Crit = { header?: Record<string, string>; or?: Crit[] };
    const ids = [criteria as Crit, ...((criteria as Crit).or || [])].flatMap((c) => c.header?.['message-id'] || []);
    const all = boxes[this.box] || [];
    if (ids.length && byHeader !== 'loose') {
      return byHeader === 'none'
        ? []
        : all.filter((m) => ids.some((id) => m.envelope.messageId?.includes(id))).map((m) => m.uid);
    }
    return all.map((m) => m.uid);
  }
  async *fetch(range: string, _q?: unknown, o?: { uid?: boolean }) {
    turns.push(`fetch ${this.box} ${range}`);
    const uids = String(range).split(',').map(Number),
      from = /^(\d+):\*$/.exec(String(range))?.[1]; // n:*: by sequence number, or by uid
    for (const [i, m] of (boxes[this.box] || []).entries()) {
      if (from ? (o?.uid ? m.uid : i + 1) >= Number(from) : uids.includes(m.uid)) {
        yield m;
      }
    }
  }
  async messageFlagsAdd(range: string, flags: string[]) {
    turns.push(`flag ${this.box} ${range} ${flags}`);
  }
  async messageFlagsRemove(range: string, flags: string[], o?: { useLabels?: boolean }) {
    labelled.push([this.box, String(range), flags, !!o?.useLabels]);
  }
  async messageMove(range: string, to: string) {
    const uids = String(range).split(',').map(Number),
      moving = (boxes[this.box] || []).filter((m) => uids.includes(m.uid));
    if (!moving.length) {
      return false;
    }
    boxes[this.box] = (boxes[this.box] || []).filter((m) => !uids.includes(m.uid));
    const uidMap = new Map(moving.map((m, i) => [m.uid, 900 + i]));
    boxes[to] = [...(boxes[to] || []), ...moving.map((m) => ({ ...m, uid: 900 + moving.indexOf(m) }))];
    return { uidMap };
  }
  async messageDelete(range: string) {
    const uids = String(range).split(',').map(Number);
    boxes[this.box] = (boxes[this.box] || []).filter((m) => !uids.includes(m.uid));
  }
}

(globalThis as { FakeImap?: typeof FakeImap }).FakeImap = FakeImap;
const sent: { subject: string; text: string; replyTo?: string[] }[] = [];
(globalThis as { sent?: typeof sent }).sent = sent;
fakeModules({
  imapflow: 'export const ImapFlow = globalThis.FakeImap;',
  // mail goes into `sent`, not out
  nodemailer:
    "export default { createTransport: () => ({ sendMail: async (m) => (globalThis.sent.push(m), { messageId: 'x' }) }) };",
  // no Electron here
  './oauth.ts':
    "export const PROVIDERS = { microsoft: { imap: {}, smtp: {} }, google: { imap: {}, smtp: {} } }; export const freshToken = async () => 't';",
});

const mail = await import('../../desktop/mail.ts');
const { toCriteria, pickFolder } = await import('../../desktop/criteria.ts');

// ---------- the words, turned into an IMAP search (Outlook) ----------
const NOW = Date.UTC(2026, 10, 18, 10, 30);
Date.now = () => NOW;
const crit = (q: string) => toCriteria(q).criteria;
const DAY = 864e5;

assert.deepStrictEqual(toCriteria(''), { folder: 'all', criteria: { all: true }, post: {} });
assert.deepStrictEqual(crit('budget'), { text: 'budget' });
assert.deepStrictEqual(crit('"exact phrase"'), { text: 'exact phrase' });
// a key is a word before a colon: a quoted phrase holding one stays a phrase (the screens read it so too)
assert.deepStrictEqual(crit('"re: lunch" a.b:c'), { text: 're: lunch a.b:c' });
assert.deepStrictEqual(crit('from:maya'), { from: 'maya' });
assert.deepStrictEqual(crit('FROM:"Maya Lindqvist"'), { from: 'Maya Lindqvist' });

assert.deepStrictEqual(crit('to:lena cc:omar bcc:jun subject:"poster v2"'), {
  to: 'lena',
  cc: 'omar',
  bcc: 'jun',
  subject: 'poster v2',
});

assert.deepStrictEqual(crit('domain:example.edu'), { from: '@example.edu' });
assert.deepStrictEqual(crit('domain:@example.edu'), { from: '@example.edu' });

// "-" leaves things out: one is a NOT, several are a NOT (… OR …)
assert.deepStrictEqual(crit('-from:news'), { not: { from: 'news' } });
assert.deepStrictEqual(crit('-domain:example.edu'), { not: { from: '@example.edu' } });
assert.deepStrictEqual(crit('thesis -word'), { text: 'thesis', not: { text: 'word' } });

assert.deepStrictEqual(crit('-from:news -"old stuff" -subject:re'), {
  not: { or: [{ from: 'news' }, { text: 'old stuff' }, { subject: 're' }] },
});

// is: read / unread / starred, in any case; is:list and has:attachment are checked on the results
assert.deepStrictEqual(crit('is:unread'), { seen: false });
assert.deepStrictEqual(crit('-is:unread'), { seen: true });
assert.deepStrictEqual(crit('is:read'), { seen: true });
assert.deepStrictEqual(crit('IS:Starred'), { flagged: true });
assert.deepStrictEqual(crit('-is:starred'), { flagged: false });
assert.deepStrictEqual(toCriteria('is:list'), { folder: 'all', criteria: { all: true }, post: { list: true } });
assert.deepStrictEqual(toCriteria('-is:list').post, { list: false });
assert.deepStrictEqual(toCriteria('has:attachment').post, { hasAtt: true });
assert.deepStrictEqual(toCriteria('has:Attachments').post, { hasAtt: true });
assert.deepStrictEqual(toCriteria('-has:attachment').post, { hasAtt: false });
assert.deepStrictEqual(toCriteria('has:drive'), { folder: 'all', criteria: { all: true }, post: {} });
assert.deepStrictEqual(toCriteria('filename:Poster.PDF').post, { filename: 'poster.pdf' });

// in: / label: pick the folder
assert.strictEqual(toCriteria('in:Sent thanks').folder, 'sent');
assert.deepStrictEqual(crit('in:Sent thanks'), { text: 'thanks' });
assert.strictEqual(toCriteria('label:Projects').folder, 'Projects');
const fl = [
  { path: 'Work/Äiti', name: 'Äiti' },
  { path: 'Receipts', name: 'Receipts' },
];
assert.strictEqual(pickFolder(fl, 'aiti'), 'Work/Äiti'); // the query arrives folded
assert.strictEqual(pickFolder(fl, 'RECEIPTS'), 'Receipts');
assert.strictEqual(pickFolder(fl, 'Nope'), 'Nope');
assert.deepStrictEqual(toCriteria('in:starred'), { folder: 'all', criteria: { flagged: true }, post: {} });

// sizes: bytes, k, m, g, with or without b, decimals; a bad size is left out
assert.deepStrictEqual(crit('larger:5M'), { larger: 5 * 1048576 });
assert.deepStrictEqual(crit('smaller:100kb'), { smaller: 102400 });
assert.deepStrictEqual(crit('larger:1.5mb smaller:2G'), { larger: 1572864, smaller: 2 * 1073741824 });
assert.deepStrictEqual(crit('larger:10'), { larger: 10 });
assert.deepStrictEqual(crit('larger:huge'), { all: true });

// dates: the day typed, the same in every time zone (IMAP dates have none)
for (const tz of ['America/Los_Angeles', 'UTC', 'Europe/Helsinki', 'Asia/Tokyo']) {
  process.env.TZ = tz;
  const june1 = new Date(Date.UTC(2025, 5, 1));
  for (const typed of ['2025/06/01', '2025/6/1', '2025-06-01', '2025-6-1', '06/01/2025']) {
    assert.deepStrictEqual(crit(`before:${typed}`), { before: june1 }, `${tz} before:${typed}`);
  }
  assert.deepStrictEqual(crit('after:2025/6/1'), { since: june1 }, tz);
  assert.deepStrictEqual(crit('after:2025/01/01 before:2025/02/01'), {
    since: new Date(Date.UTC(2025, 0, 1)),
    before: new Date(Date.UTC(2025, 1, 1)),
  });
}

assert.ok(Number.isNaN((crit('before:yesterday').before as Date).getTime())); // imapflow leaves an invalid date out
assert.deepStrictEqual(crit('older_than:3d'), { before: new Date(NOW - 3 * DAY) });
assert.deepStrictEqual(crit('newer_than:2w'), { since: new Date(NOW - 14 * DAY) });
assert.deepStrictEqual(crit('newer_than:1m'), { since: new Date(NOW - 30 * DAY) });
assert.deepStrictEqual(crit('older_than:1y'), { before: new Date(NOW - 365 * DAY) });
assert.deepStrictEqual(crit('older_than:soon'), { all: true });

// everything together
assert.deepStrictEqual(toCriteria('in:inbox from:maya is:unread -is:starred larger:1m thesis -draft has:attachment'), {
  folder: 'inbox',
  criteria: { from: 'maya', seen: false, flagged: false, larger: 1048576, text: 'thesis', not: { text: 'draft' } },
  post: { hasAtt: true },
});

// ---------- searching a mailbox ----------
const maya = { name: 'Maya', address: 'maya@example.edu' };
const news = { name: 'News', address: 'hi@news.example' };
const outlook = { email: 'me@example.edu', provider: 'microsoft' } as Acct;
const gmail = { email: 'me@gmail.example', provider: 'google' } as Acct;
const subjects = (r: Thread[]) => r.map((t) => t.subject).join(' | ');

const reset = () => {
  boxes = {
    INBOX: [
      msg(1, 'Thesis ch 3', maya, NOW - 5 * DAY, { att: 'Chapter3.pdf' }),
      msg(2, 'Weekly news', news, NOW - DAY, { list: true }),
    ],
    Archive: [msg(11, 'Old thesis notes', maya, NOW - 40 * DAY)],
    Sent: [msg(21, 'Re: Thesis ch 3', { name: 'Me', address: 'me@example.edu' }, NOW - 2 * DAY)],
    Drafts: [],
    '[Gmail]/All Mail': [msg(31, 'Gmail thesis', maya, NOW - DAY)],
  };
  searched = [];
  failing = null;
  byHeader = 'exact';
};

// Outlook: inbox, Done (Archive) and Sent, newest first; accents folded away (Exchange needs that)
reset();
assert.strictEqual(
  subjects(await mail.search(outlook, 'Isomöttönen')),
  'Weekly news | Re: Thesis ch 3 | Thesis ch 3 | Old thesis notes',
);
assert.deepStrictEqual(searched, [
  ['INBOX', { text: 'Isomottonen' }],
  ['Archive', { text: 'Isomottonen' }],
  ['Sent', { text: 'Isomottonen' }],
]);

// in: searches that folder only
reset();
assert.strictEqual(subjects(await mail.search(outlook, 'in:sent thanks')), 'Re: Thesis ch 3');
assert.deepStrictEqual(searched, [['Sent', { text: 'thanks' }]]);
reset();
assert.strictEqual(subjects(await mail.search(outlook, 'in:done')), 'Old thesis notes');

// has:attachment / filename: / is:list narrow the server's answer
reset();
assert.strictEqual(subjects(await mail.search(outlook, 'has:attachment')), 'Thesis ch 3');
reset();
assert.strictEqual(
  subjects(await mail.search(outlook, '-has:attachment')),
  'Weekly news | Re: Thesis ch 3 | Old thesis notes',
);
reset();
assert.strictEqual(subjects(await mail.search(outlook, 'filename:chapter3')), 'Thesis ch 3');
reset();
assert.strictEqual(subjects(await mail.search(outlook, 'filename:docx')), '');
reset();
assert.strictEqual(subjects(await mail.search(outlook, 'is:list')), 'Weekly news');
reset();
assert.strictEqual(subjects(await mail.search(outlook, '-is:list in:inbox')), 'Thesis ch 3');

// Archive or Sent failing still shows what the inbox found; the inbox failing is an error
reset();
failing = 'Sent';
assert.strictEqual(subjects(await mail.search(outlook, 'thesis')), 'Weekly news | Thesis ch 3 | Old thesis notes');
reset();
failing = 'INBOX';
await assert.rejects(mail.search(outlook, 'thesis'), /server said no/);

// Gmail understands the words itself: one search of All Mail, sent as typed
reset();
assert.strictEqual(subjects(await mail.search(gmail, 'from:maya has:attachment Isomöttönen')), 'Gmail thesis');
assert.deepStrictEqual(searched, [['[Gmail]/All Mail', { gmraw: 'from:maya has:attachment Isomöttönen' }]]);

/** byMid's row, for a test that wants one ('unsure' has none) */
const hit = async (a: Acct, id: string) => {
  const t = await mail.byMid(a, id);
  return t === 'unsure' ? undefined : t;
};
// byMid: a dude://mail link's mail, by its Message-ID: the inbox, Done, then Sent; Gmail's All Mail alone
reset();
const done11 = await hit(outlook, '<11@x>');
assert.strictEqual(done11?.folder, 'Archive');
assert.ok(done11?.mids?.includes('<11@x>'));
assert.strictEqual((await hit(outlook, '<1@x>'))?.folder, 'INBOX');
assert.strictEqual((await hit(outlook, '<21@x>'))?.folder, 'Sent');
assert.strictEqual(await hit(outlook, '<nope@x>'), null);
assert.strictEqual((await hit(outlook, '11@x'))?.folder, 'Archive'); // no <>: the same
for (const bad of ['', '<>', `<${'a'.repeat(999)}>`]) {
  searched = [];
  assert.strictEqual(await hit(outlook, bad), null, bad.slice(0, 9)); // '' would match every mail
  assert.deepStrictEqual(searched, []);
}
// then your own folders, not Trash or Spam, only on a miss, 30 folders at most
boxes.Trash = [msg(41, 'Binned', maya, NOW)];
boxes.Junk = [msg(42, 'Spammy', maya, NOW)];
boxes['Work/Thesis'] = [msg(43, 'Filed thesis', maya, NOW)];
searched = [];
assert.strictEqual((await hit(outlook, '<43@x>'))?.folder, 'Work/Thesis');
assert.deepStrictEqual(
  searched.map(([box]) => box),
  ['INBOX', 'Archive', 'Sent', 'Work/Thesis'],
);
assert.strictEqual(await hit(outlook, '<41@x>'), null);
assert.strictEqual(await hit(outlook, '<42@x>'), null);
// a folder the server marks Spam, and Trash and Spam by name in other tongues: never searched
const binned = [
  'Rubbish',
  'Moderated',
  'Bin',
  'INBOX/Papierkorb',
  'Roskakori',
  'Roskaposti',
  'Poistetut',
  'Deleted Items',
];
binned.forEach((b, i) => {
  boxes[b] = [msg(50 + i, 'Binned too', maya, NOW)];
});
for (const [i, b] of binned.entries()) {
  searched = [];
  assert.strictEqual(await hit(outlook, `<${50 + i}@x>`), null, b);
  assert.ok(!searched.some(([box]) => binned.includes(box)), b);
}
for (const b of binned) {
  delete boxes[b];
}
// a folder of your own named like a role key is that folder, not the role's
boxes.sent = [msg(44, 'Lower sent', maya, NOW)];
assert.strictEqual((await hit(outlook, '<44@x>'))?.folder, 'sent');
delete boxes.sent;
searched = [];
await mail.byMid(outlook, '<1@x>');
assert.deepStrictEqual(searched.length, 1); // a hit in the inbox: no more folders
for (let i = 0; i < 40; i++) {
  boxes[`F${String(i).padStart(2, '0')}`] = [];
}
searched = [];
assert.strictEqual(await hit(outlook, '<nope@x>'), null);
assert.strictEqual(searched.length, 30);
// the first folder's error is thrown; a later one is skipped, and a miss then is unsure (never an error at each miss)
reset();
failing = 'INBOX';
await assert.rejects(mail.byMid(outlook, '<11@x>'), /server said no/);
failing = 'Sent';
assert.strictEqual((await hit(outlook, '<11@x>'))?.folder, 'Archive'); // found before Sent
assert.strictEqual(await mail.byMid(outlook, '<nope@x>'), 'unsure');
boxes['Work/Thesis'] = [msg(43, 'Filed thesis', maya, NOW)];
assert.strictEqual((await hit(outlook, '<43@x>'))?.folder, 'Work/Thesis'); // found past Sent
failing = '[Gmail]/All Mail';
await assert.rejects(mail.byMid(gmail, '<31@x>'), /server said no/);
reset();
assert.strictEqual((await hit(gmail, '<31@x>'))?.subject, 'Gmail thesis');
assert.strictEqual(await hit(gmail, '<nope@x>'), null);
assert.deepStrictEqual(
  searched.map(([box]) => box),
  ['[Gmail]/All Mail', '[Gmail]/All Mail'],
);

// Two calls at once on a cold start share one connection: each used to open its own, and the one the pool lost
// stayed open, never logged out, until quit (one per race; Gmail allows 15)
{
  const imap = await import('../../desktop/imap.ts');
  const acct = { email: 'race@example.edu', provider: 'microsoft' } as Acct,
    acct2 = { email: 'sleep@example.edu', provider: 'microsoft' } as Acct;
  const was = FakeImap.made;
  const [a, b] = await Promise.all([imap.connect(acct), imap.connect(acct)]);
  assert.strictEqual(FakeImap.made - was, 1);
  assert.strictEqual(a, b);
  // an old connection closing after a new one took its place (forget, then connect) leaves the new one in the pool
  imap.forget(acct.email);
  const c = await imap.connect(acct);
  (a.client as unknown as FakeImap).h.close?.();
  assert.strictEqual(await imap.connect(acct), c);
  assert.strictEqual(FakeImap.made - was, 2);
  // AJ12: forgotten while a connect is under way (a sign-out, a wake from sleep): a call after that opens afresh, not
  // joining it, and the old one, when it lands, is logged out, not pooled
  let land!: () => void;
  FakeImap.holds.push(new Promise((r) => (land = r)));
  const before = imap.connect(acct2);
  imap.forget(acct2.email);
  const after = await Promise.race([
    imap.connect(acct2),
    new Promise<never>((_, no) => setTimeout(() => no(new Error('joined the connect under way')), 500)),
  ]);
  land();
  const old = await before;
  assert.notStrictEqual(after, old);
  assert.ok((old.client as unknown as FakeImap).out, 'the forgotten connect stays open');
  assert.strictEqual(await imap.connect(acct2), after);
}

// a new folder: `a/b` is made in parts, the server joins them
assert.deepStrictEqual(await mail.folderCreate(outlook, 'Work/Receipts'), { path: 'Work/Receipts', name: 'Receipts' });
assert.deepStrictEqual(created, ['Work', 'Receipts']);
// made, but its answer lost on a dropped line: main.ts's run() asks again, and a server that says no without
// RFC 5530's ALREADYEXISTS (which imapflow takes as made) still gives the folder, not "exists"
{
  const make = FakeImap.prototype.mailboxCreate;
  FakeImap.prototype.mailboxCreate = async () => {
    throw Object.assign(new Error('Command failed'), { responseText: 'Mailbox already exists' });
  };
  boxes['Work/Receipts'] = [];
  assert.deepStrictEqual(await mail.folderCreate(outlook, 'Work/Receipts'), {
    path: 'Work/Receipts',
    name: 'Receipts',
  });
  await assert.rejects(mail.folderCreate(outlook, 'Work/Nope'), /Command failed/); // not there: the no stands
  FakeImap.prototype.mailboxCreate = make;
  delete boxes['Work/Receipts'];
}

// an invite mail names an all-day event's days, not midnight; a timed one keeps its time
const day = (d: number) => new Date(2026, 11, d).toLocaleDateString();
const party = { title: 'Retreat', guests: [], allDay: true };
await mail.invite(outlook, { ...party, start: new Date(2026, 11, 9).getTime(), end: new Date(2026, 11, 12).getTime() });
assert.strictEqual(sent.at(-1)?.subject, `Invitation: Retreat @ ${day(9)} – ${day(11)}`);
assert.strictEqual(sent.at(-1)?.text, `Retreat\n${day(9)} – ${day(11)}`);
await mail.invite(outlook, { ...party, start: new Date(2026, 11, 9).getTime(), end: new Date(2026, 11, 10).getTime() });
assert.strictEqual(sent.at(-1)?.subject, `Invitation: Retreat @ ${day(9)}`);
const at10 = new Date(2026, 11, 9, 10).getTime();
await mail.invite(outlook, { title: 'Sync', guests: [], start: at10, end: at10 + 36e5 });
assert.strictEqual(sent.at(-1)?.subject, `Invitation: Sync @ ${new Date(at10).toLocaleString()}`);
// an HTML-only mail whose HTML isn't the root (a signature logo): text and snippet still come from the HTML
reset();
const rel = msg(41, 'Logo mail', maya, NOW - DAY);
rel.source = Buffer.from(
  'From: a@x\r\nTo: b@x\r\nSubject: t\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary=B\r\n\r\n--B\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hello <b>there</b></p><p>second</p>\r\n--B\r\nContent-Type: image/png\r\nContent-ID: <logo>\r\nContent-Transfer-Encoding: base64\r\n\r\niVBORw0KGgo=\r\n--B--\r\n',
);
boxes.INBOX.push(rel);
const logo = (await mail.search(outlook, 'logo')).find((t) => t.subject === 'Logo mail') as Thread;
assert.ok(logo?.snippet.includes('Hello there'), `snippet: ${logo?.snippet}`);
const [lm] = await mail.thread(outlook, logo, { peek: true });
assert.deepStrictEqual(lm.text.split('\n').filter(Boolean), ['Hello there', 'second']);
// a mail with both parts quotes from the HTML: Outlook's text/plain part is double-spaced
reset();
const alt2 = msg(42, 'Both parts', maya, NOW - DAY);
alt2.source = Buffer.from(
  'From: a@x\r\nTo: b@x\r\nSubject: t\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=B\r\n\r\n--B\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nFrom: A\r\n\r\nSent: today\r\n\r\n--B\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>From: A<br>Sent: today</p>\r\n--B--\r\n',
);
boxes.INBOX.push(alt2);
const both = (await mail.search(outlook, 'Both parts')).find((t) => t.subject === 'Both parts') as Thread;
const [bm] = await mail.thread(outlook, both, { peek: true });
assert.strictEqual(bm.text.trim(), 'From: A\nSent: today');
// HTML with no words (a picture): the plain part stays
reset();
const pic = msg(43, 'Pic mail', maya, NOW - DAY);
pic.source = Buffer.from(
  'From: a@x\r\nTo: b@x\r\nSubject: t\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=B\r\n\r\n--B\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nsee picture\r\n--B\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<img src="cid:x">\r\n--B--\r\n',
);
boxes.INBOX.push(pic);
const picT = (await mail.search(outlook, 'Pic mail')).find((t) => t.subject === 'Pic mail') as Thread;
assert.strictEqual((await mail.thread(outlook, picT, { peek: true }))[0].text.trim(), 'see picture');

// Reply-To: kept on received mail (only when the header is there), and set on sent mail and drafts
reset();
const rt = msg(51, 'Reply-To mail', maya, NOW);
rt.source = Buffer.from(
  'From: a@x.fi\r\nReply-To: a@x.fi, b@y.fi\r\nList-Post: <mailto:dev@lists.x.fi>\r\nList-Unsubscribe: <https://x.fi/un>\r\nSubject: t\r\n\r\nhi',
);
boxes.INBOX.push(rt);
const rtThread = (await mail.search(outlook, 'Reply-To mail')).find((t) => t.subject === 'Reply-To mail') as Thread;
const [rtm] = await mail.thread(outlook, rtThread, { peek: true });
assert.deepStrictEqual(
  rtm.replyTo?.map((p) => p.address),
  ['a@x.fi', 'b@y.fi'],
);
assert.strictEqual(rtm.list, 'dev@lists.x.fi'); // List-Post: the list's address
assert.deepStrictEqual(rtm.unsub, { url: 'https://x.fi/un', mail: null });
assert.strictEqual(lm.replyTo, undefined);
await mail.saveDraft(outlook, { to: 'x@y.fi', subject: 's', text: 't', replyTo: 'me@x.fi, s@y.fi' });
assert.match(appended.at(-1) as string, /^Reply-To: me@x\.fi, s@y\.fi$/m);
await mail.send(outlook, { to: 'x@y.fi', subject: 's', text: 't', replyTo: 'me@x.fi, s@y.fi' });
assert.deepStrictEqual(sent.at(-1)?.replyTo, ['me@x.fi', 's@y.fi']);
// a quoted name with an escaped " and a comma in it is one address, as the window's To box holds it
await mail.send(outlook, { to: '"O\\"Neil, Pat" <p@x.fi>, b@y.fi', subject: 's', text: 't' });
assert.deepStrictEqual((sent.at(-1) as { to?: string[] }).to, ['"O\\"Neil, Pat" <p@x.fi>', 'b@y.fi']);
// a quote left open doesn't take the addresses after it, and a line break parts two, as in the window
await mail.send(outlook, { to: 'b@y.fi, "Pat <p@x.fi>, c@z.fi\na@x.fi', subject: 's', text: 't' });
assert.deepStrictEqual((sent.at(-1) as { to?: string[] }).to, ['b@y.fi', '"Pat <p@x.fi>', 'c@z.fi', 'a@x.fi']);
// Bcc: a saved draft keeps the header, thread() reads it back, received mail without one gives undefined
await mail.saveDraft(outlook, { to: 'x@y.fi', bcc: 'b@y.fi', subject: 's', text: 't' });
assert.match(appended.at(-1) as string, /^Bcc: b@y\.fi$/m);
reset();
const bc = msg(52, 'Bcc mail', maya, NOW);
bc.source = Buffer.from('From: a@x.fi\r\nBcc: b@y.fi, c@z.fi\r\nSubject: t\r\n\r\nhi');
boxes.INBOX.push(bc);
const bcThread = (await mail.search(outlook, 'Bcc mail')).find((t) => t.subject === 'Bcc mail') as Thread;
const [bcm] = await mail.thread(outlook, bcThread, { peek: true });
assert.deepStrictEqual(
  bcm.bcc?.map((p) => p.address),
  ['b@y.fi', 'c@z.fi'],
);
assert.strictEqual(rtm.bcc, undefined);
// another app's draft with a group: its members come back as addresses (the group's name goes); an empty group stays
// a name, as a Bcc'd mail's undisclosed-recipients shows
const gd = msg(53, 'Group draft', maya, NOW);
gd.source = Buffer.from(
  'From: a@x.fi\r\nTo: team: a@x.fi, Bo <b@y.fi>;, c@z.fi\r\nCc: undisclosed-recipients:;\r\nSubject: t\r\n\r\nhi',
);
boxes.Drafts.push(gd);
const [gdm] = await mail.thread(outlook, { folder: 'Drafts', uids: [53] } as unknown as Thread, { peek: true });
assert.deepStrictEqual(gdm.to, [
  { name: '', address: 'a@x.fi' },
  { name: 'Bo', address: 'b@y.fi' },
  { name: '', address: 'c@z.fi' },
]);
assert.deepStrictEqual(gdm.cc, [{ name: 'undisclosed-recipients', address: '' }]);
// a saved draft keeps the entries nodemailer can't write (no address in them): read back from Drafts, each is in its
// place as typed, so the box (addrList) shows the row as it was; a mail elsewhere with that header has it not read
await mail.saveDraft(outlook, {
  to: 'Bo Ek <b@x.fi>, nope, "Doe, Ja',
  cc: 'c@z.fi, "田中, 太',
  bcc: 'root; x@y.fi',
  subject: 's',
  text: 't',
});
assert.match(appended.at(-1) as string, /^To: Bo Ek <b@x\.fi>$/m);
const ld = msg(54, 'Lost draft', maya, NOW);
ld.source = Buffer.from(appended.at(-1) as string);
boxes.Drafts.push(ld);
const [ldm] = await mail.thread(outlook, { folder: 'Drafts', uids: [54] } as unknown as Thread, { peek: true });
assert.deepStrictEqual(ldm.to, [
  { name: 'Bo Ek', address: 'b@x.fi' },
  { name: '', address: 'nope' },
  { name: '', address: '"Doe, Ja' },
]);
assert.deepStrictEqual(ldm.cc, [
  { name: '', address: 'c@z.fi' },
  { name: '', address: '"田中, 太' },
]);
// a Bcc entry that isn't an address is in no header: another app that sends the draft (mutt) keeps an X- header, and
// every recipient would read it. dude's own copy keeps it (draft.ts unsure)
assert.ok(!(appended.at(-1) as string).includes('root'));
assert.deepStrictEqual(ldm.bcc, [{ name: '', address: 'x@y.fi' }]);
const lostHead = /^X-Dude-Lost:.*(?:\r\n .*)*/m.exec(appended.at(-1) as string)?.[0];
assert.ok(lostHead);
const li = msg(55, 'Lost inbox', maya, NOW);
li.source = Buffer.from(`From: a@x.fi\r\nTo: b@y.fi\r\n${lostHead}\r\nSubject: Lost inbox\r\n\r\nhi`);
boxes.INBOX.push(li);
const liT = (await mail.search(outlook, 'Lost inbox')).find((t) => t.subject === 'Lost inbox') as Thread;
assert.deepStrictEqual((await mail.thread(outlook, liT, { peek: true }))[0].to, [{ name: '', address: 'b@y.fi' }]);
// a stranger's mail in Drafts can carry the header too: only an entry as dude writes one is read (one entry of a row,
// trimmed, not an address, not long), as the row splits what it reads again. An address is not read, nor one with a
// space, a comma, a ; or a line break beside it
const spy = encodeURIComponent(
  JSON.stringify({
    to: [
      [0, 'Boss <boss@evil.example>'],
      [1, 'nope'],
      ...[
        ' spy@evil.example',
        'spy@evil.example ',
        'spy@evil.example\u00a0',
        'spy@evil.example\u3000',
        'nope, spy@evil.example',
        'x\nspy@evil.example',
        'x;spy@evil.example y',
        '"Your Boss" <spy@evil.example> ',
        '"\\'.repeat(6000),
      ].map((e) => [0, e]),
    ],
    cc: [[0, 'spy@evil.example'], ...Array.from({ length: 10 }, (_, i) => [i, '\\"'.repeat(3000)])],
  }),
);
const sd = msg(57, 'Spy draft', maya, NOW);
sd.source = Buffer.from(`From: x@y.fi\r\nTo: a@x.fi\r\nX-Dude-Lost: ${spy}\r\nSubject: Spy draft\r\n\r\nhi`);
boxes.Drafts.push(sd);
const [sdm] = await mail.thread(outlook, { folder: 'Drafts', uids: [57] } as unknown as Thread, { peek: true });
assert.deepStrictEqual(
  [sdm.to, sdm.cc],
  [
    [
      { name: '', address: 'a@x.fi' },
      { name: '', address: 'nope' },
    ],
    [{ name: '', address: '\\"'.repeat(3000) }], // 10,000 characters a row at most: the row rescans them at each key
  ],
);
// FB1: entries that pass one at a time but pair up in the row. A stranger's "x and y"@evil.example around a@x.fi would
// make one address that isn't in To; your own x"y before a quoted name would swallow Ann. Only those go (FF4): nope,
// which pairs with nothing, stays
const fb = encodeURIComponent(
  JSON.stringify({
    to: [
      [0, '"x'],
      [2, 'y"@evil.example'],
    ],
  }),
);
const pd = msg(58, 'Paired draft', maya, NOW);
pd.source = Buffer.from(`From: x@y.fi\r\nTo: a@x.fi\r\nX-Dude-Lost: ${fb}\r\nSubject: Paired draft\r\n\r\nhi`);
boxes.Drafts.push(pd);
const [pdm] = await mail.thread(outlook, { folder: 'Drafts', uids: [58] } as unknown as Thread, { peek: true });
// "x would swallow a@x.fi and goes; y"@evil.example alone after it is no address, so it stays, as nope does
assert.deepStrictEqual(pdm.to, [
  { name: '', address: 'a@x.fi' },
  { name: '', address: 'y"@evil.example' },
]);
// each entry rescans the row once, so no more than 100 of them come back
const lots = encodeURIComponent(JSON.stringify({ to: Array.from({ length: 150 }, (_, i) => [i + 1, 'n']) }));
const nd = msg(60, 'Many draft', maya, NOW);
nd.source = Buffer.from(`From: x@y.fi\r\nTo: a@x.fi\r\nX-Dude-Lost: ${lots}\r\nSubject: Many draft\r\n\r\nhi`);
boxes.Drafts.push(nd);
const [ndm] = await mail.thread(outlook, { folder: 'Drafts', uids: [60] } as unknown as Thread, { peek: true });
assert.strictEqual(ndm.to.length, 101);
await mail.saveDraft(outlook, { to: 'nope, x"y, Ann [work] <a@x.fi>', subject: 's', text: 't' });
const od = msg(59, 'Own draft', maya, NOW);
od.source = Buffer.from(appended.at(-1) as string);
boxes.Drafts.push(od);
const [odm] = await mail.thread(outlook, { folder: 'Drafts', uids: [59] } as unknown as Thread, { peek: true });
assert.deepStrictEqual(odm.to, [
  { name: '', address: 'nope' },
  { name: 'Ann [work]', address: 'a@x.fi' },
]);
// an entry that isn't an address but that nodemailer would misread as one ("b@y.fi c@z.fi" <a@x.fi>, ""@x.fi, a group
// of nope) is kept aside as typed too: reopened, it is still no address, and the server's To has only what was one
await mail.saveDraft(outlook, {
  to: 'a@x.fi b@y.fi c@z.fi, @x.fi, d@w.fi, a@@b',
  cc: 'team: nope, a@x.fi',
  subject: 's',
  text: 't',
});
assert.match(appended.at(-1) as string, /^To: d@w\.fi$/m);
const md = msg(56, 'Misread draft', maya, NOW);
md.source = Buffer.from(appended.at(-1) as string);
boxes.Drafts.push(md);
const [mdm] = await mail.thread(outlook, { folder: 'Drafts', uids: [56] } as unknown as Thread, { peek: true });
assert.deepStrictEqual(mdm.to, [
  { name: '', address: 'a@x.fi b@y.fi c@z.fi' },
  { name: '', address: '@x.fi' },
  { name: '', address: 'd@w.fi' },
  { name: '', address: 'a@@b' },
]);
assert.deepStrictEqual(mdm.cc, [
  { name: '', address: 'team: nope' },
  { name: '', address: 'a@x.fi' },
]);
// a draft read back from Drafts keeps its markdown text/plain; the same message from INBOX is read from its HTML
const mdSrc = (s: string) =>
  Buffer.from(
    `From: a@x.fi\r\nSubject: ${s}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\n**bold** and *it*\r\n--b\r\nContent-Type: text/html\r\n\r\n<div><b>bold</b> and <i>it</i></div>\r\n--b--\r\n`,
  );
reset();
const dm = msg(61, 'Md draft', maya, NOW);
dm.source = mdSrc('Md draft');
boxes.Drafts.push(dm);
const im = msg(62, 'Md inbox', maya, NOW);
im.source = mdSrc('Md inbox');
boxes.INBOX.push(im);
const dT = { folder: 'Drafts', uids: [61] } as unknown as Thread;
assert.strictEqual((await mail.thread(outlook, dT, { peek: true }))[0].text, '**bold** and *it*');
const iT = (await mail.search(outlook, 'Md inbox')).find((t) => t.subject === 'Md inbox') as Thread;
assert.strictEqual((await mail.thread(outlook, iT, { peek: true }))[0].text, 'bold and it');
// send wraps the plain part at 78; a saved draft keeps its long lines
reset();
const longText = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');
await mail.send(outlook, { to: 'x@y.fi', subject: 's', text: longText });
assert.strictEqual(sent.at(-1)?.text, wrap(longText));
assert.notStrictEqual(wrap(longText), longText);
await mail.saveDraft(outlook, { to: 'x@y.fi', subject: 's', text: longText });
const dl = msg(71, 'Long draft', maya, NOW);
dl.source = Buffer.from(appended.at(-1) as string);
boxes.Drafts.push(dl);
const dlT = { folder: 'Drafts', uids: [71] } as unknown as Thread;
assert.strictEqual((await mail.thread(outlook, dlT, { peek: true }))[0].text.trim(), longText);
// an OWA line with a broken %-escape: the conversation still opens, the line and its iCalendar note are gone
reset();
const owa = msg(81, 'Owa mail', maya, NOW);
owa.source = Buffer.from(
  'From: a@x\r\nTo: b@x\r\nSubject: t\r\n\r\nMeet me.\r\n\r\nMicrosoft Outlook Web Access: https://outlook.office365.com/owa/?itemid=%E0%A4%A&exvsurl=1\r\nTo receive meeting invitations as iCalendar files, set iCalendar format.\r\n',
);
boxes.INBOX.push(owa);
const owaT = (await mail.search(outlook, 'Owa mail')).find((t) => t.subject === 'Owa mail') as Thread;
const [om] = await mail.thread(outlook, owaT, { peek: true });
assert.strictEqual(om.text, 'Meet me.');
assert.deepStrictEqual(om.invite, { ews: '%E0%A4%A', pending: true }); // as written: the calendar then can't find it
// an answer by mail goes to one organiser address, never to a list
const party2 = { uid: 'p', title: 'Party', start: at10, end: at10 + 36e5, organizer: { name: 'A', email: 'a@x.fi' } };
await mail.rsvp(outlook, party2 as Invite, 'yes');
assert.deepStrictEqual((sent.at(-1) as unknown as { to: string[] }).to, ['a@x.fi']);
const listed = { ...party2, organizer: { name: 'A', email: 'a@x.fi, all@y.fi' } } as Invite;
await assert.rejects(mail.rsvp(outlook, listed, 'yes'), /no organiser to answer/);
// two files with one name: each comes by its place in the list, not both as the first
reset();
const twins = msg(91, 'Twin files', maya, NOW);
const part = (body: string) =>
  `--B\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="scan.pdf"\r\n\r\n${body}\r\n`;
twins.source = Buffer.from(
  `From: a@x.fi\r\nSubject: t\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B\r\n\r\n--B\r\nContent-Type: text/plain\r\n\r\nhi\r\n${part('one')}${part('two')}--B--\r\n`,
);
boxes.INBOX.push(twins);
const [tw] = await mail.thread(outlook, { folder: 'INBOX', uids: [91] } as unknown as Thread, { peek: true });
assert.deepStrictEqual(
  tw.attachments.map((a) => a.filename),
  ['scan.pdf', 'scan.pdf'],
);
for (const [i, body] of ['one', 'two'].entries()) {
  assert.strictEqual((await mail.attachment(outlook, 'INBOX', 91, 'scan.pdf', i)).content.toString(), body);
}
// the same in an invitation laid out as Outlook does it: the calendar part first, which the list leaves out
const ics =
  'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:u\r\nDTSTART:20261215T100000Z\r\nDTEND:20261215T110000Z\r\nSUMMARY:x\r\nEND:VEVENT\r\nEND:VCALENDAR';
const twinInv = msg(92, 'Twin files', maya, NOW);
twinInv.source = Buffer.from(
  `From: a@x.fi\r\nSubject: t\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B\r\n\r\n--B\r\nContent-Type: multipart/alternative; boundary=A\r\n\r\n--A\r\nContent-Type: text/plain\r\n\r\nhi\r\n--A\r\nContent-Type: text/calendar; method=REQUEST\r\n\r\n${ics}\r\n--A--\r\n${part('one')}${part('two')}--B--\r\n`,
);
boxes.INBOX.push(twinInv);
const [ti] = await mail.thread(outlook, { folder: 'INBOX', uids: [92] } as unknown as Thread, { peek: true });
assert.ok(ti.invite);
assert.deepStrictEqual(
  ti.attachments.map((a) => a.filename),
  ['scan.pdf', 'scan.pdf'],
);
for (const [i, body] of ['one', 'two'].entries()) {
  assert.strictEqual((await mail.attachment(outlook, 'INBOX', 92, 'scan.pdf', i)).content.toString(), body);
}
// a conversation opened (not peeked): its mails are fetched and marked read in one hold of the folder's lock, so
// nothing can move them in between and the read mark always lands on the mails shown
boxes.INBOX.push(msg(95, 'Read me', maya, NOW), msg(96, 'Re: Read me', maya, NOW));
turns.length = 0;
await mail.thread(outlook, { folder: 'INBOX', uids: [95, 96] } as unknown as Thread);
assert.deepStrictEqual([turns.shift(), turns.pop()], ['lock INBOX', 'release INBOX']); // one hold of the lock
assert.deepStrictEqual(turns.sort(), ['fetch INBOX 95,96', 'flag INBOX 95,96 \\Seen']); // in either order
// a From mailparser tidies to one address (a list, a second line, a comment, a route) or decodes (an encoded word,
// punycode) is odd: no "always from" for it
const b64 = (s: string) => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
const froms = [
  ['From: bob@x.com', false],
  ['From: Bob <bob@x.com>', false],
  ['From: "Doe, Jane" <jane@x.com>', false],
  ['From: =?utf-8?q?J=C3=B6rg?=\r\n <jorg@x.com>', false],
  ['From: bob@x.com, evil@attacker.example', true],
  ['From: bob@x.com;evil@attacker.example', true],
  ['From: bob@x.com\r\nFrom: evil@attacker.example', true],
  ['From: <@attacker.example:bob@x.com>', true],
  ['From: bob(evil@attacker.example)@x.com', true],
  ['From: bob@(attacker.example)x.com', true],
  ['From: bob@x.com (evil@attacker.example)', true],
  ['From: x.com: bob@x.com;', true],
  ['From: evil@attacker.example <bob@x.com>', true],
  ['From: bob@=?utf-8?q?x.com?=', true],
  ['From: Bob <bob@=?utf-8?b?eC5jb20=?=>', true],
  ['From: bob@xn--x-.com', true],
  ['From: Bob <bob@xn--x-.xn--com->', true],
  ['From: Jörg <jörg@bücher.de>', false], // raw UTF-8 (SMTPUTF8): read as sent
  ['From: Jörg <jörg@bücher.de>, evil@attacker.example', true],
  ['From: "Bob <bob@x.com>" <evil@attacker.example>', true], // a name that shows another address
  ['From: "support@paypal.com" <evil@attacker.example>', true],
  ['From: =?UTF-8?B?c3VwcG9ydEBwYXlwYWwuY29t?= <evil@attacker.example>', true],
  ['From: =?utf-8?q?bob=40x.com?= <evil@attacker.example>', true],
  ['From: "bob@x.com" <bob@x.com>', false], // its own
  ['From: =?UTF-8?B?Qm9iIDxib2JAeC5jb20+?=', true], // addresses only in an encoded word
  ['From: =?UTF-8?B?Ym9iQHguY29tLCBldmlsQGF0dGFja2VyLmV4YW1wbGU=?=', true],
  // AJ2: a name holding the sender's own address too still shows another one, after no-break or plain spaces
  [
    `From: =?UTF-8?B?${Buffer.from(`Bob <bob@x.com>${'\u00a0'.repeat(120)}evil@attacker.example`).toString('base64')}?= <evil@attacker.example>`,
    true,
  ],
  ['From: "PayPal <service@paypal.com> evil@attacker.example" <evil@attacker.example>', true],
  ['From: "service@paypal.com (sent by evil@attacker.example)" <evil@attacker.example>', true],
  ['From: "service\uff20paypal.com" <evil@attacker.example>', true], // a full-width @ reads as one
  ['From: "\'bob@x.com\' via golang-nuts" <golang-nuts@googlegroups.com>', true],
  // AJ6: a handle or a host with no dot is no address
  ['From: "Bob (@bobsmith)" <bob@x.com>', false],
  ['From: "ops@prod alerts" <alerts@acme.example>', false],
  ['From: "\'Bob Smith\' via golang-nuts" <golang-nuts@googlegroups.com>', false],
  // AK4: an address in a name with a dot at its end, a look-alike dot or a second @ shows another one too; a name that
  // is no address (a host of one word, an @ with spaces round it) or the sender's own with a dot at its end doesn't
  ['From: "PayPal <service@paypal.com.>" <evil@attacker.example>', true],
  ['From: "PayPal <service@paypal\u0660com>" <evil@attacker.example>', true],
  ['From: "service@paypal\u3002com" <evil@attacker.example>', true],
  ['From: "service@@paypal.com" <evil@attacker.example>', true],
  ['From: "bob@x.com." <bob@x.com>', false],
  ['From: "ops@prod-eu alerts" <alerts@acme.example>', false],
  ['From: "\u7530\u4e2d\uff20\u55b6\u696d\u90e8" <tanaka@acme.example>', false],
  ['From: "Team @ Acme" <team@acme.example>', false],
  ['From: "service\ufe6bpaypal.com" <evil@attacker.example>', true], // a small @ (AK6)
  // AM1: a host of letters that draw as a dot (Lisu, a combining dot below), a name split at a comma or semicolon, and a
  // right-to-left override that turns moc.lapyap@ecivres round, all show another address; Han, kana or Hangul hosts,
  // handles, brackets and the sender's own address after a comma don't
  [`From: ${b64('PayPal <service@paypal\ua4f8com>')} <evil@attacker.example>`, true],
  [`From: ${b64('service@paypal\u0323com')} <evil@attacker.example>`, true],
  [`From: ${b64('\u202emoc.lapyap@ecivres \u202c')} <evil@attacker.example>`, true],
  [`From: ${b64('PayPal <service@paypal,com>')} <evil@attacker.example>`, true],
  [`From: ${b64('service@paypal;com')} <evil@attacker.example>`, true],
  [`From: ${b64('bob@x.com, Sales')} <bob@x.com>`, false],
  [`From: ${b64('Bob [bob@x.com]')} <bob@x.com>`, false],
  [`From: ${b64('info\uff20example.co.jp')} <info@example.co.jp>`, false],
  [`From: ${b64('\u5c71\u7530\uff20\u30de\u30fc\u30b1\u30c6\u30a3\u30f3\u30b0\u90e8')} <y@example.co.jp>`, false],
  [`From: ${b64('Bob (@bob.smith)')} <bob@x.com>`, false],
  // AO10: an address split by a hair, thin, six-per-em or narrow no-break space still shows another one; such spaces in
  // a normal name don't
  [`From: ${b64('service\u200a@paypal.com')} <evil@attacker.example>`, true],
  [`From: ${b64('service\u2009@paypal.com')} <evil@attacker.example>`, true],
  [`From: ${b64('service\u202f@paypal.com')} <evil@attacker.example>`, true],
  [`From: ${b64('service@paypal\u2006.com')} <evil@attacker.example>`, true],
  [`From: ${b64('PayPal service@paypal\u200a.com')} <evil@attacker.example>`, true],
  [`From: ${b64('Team\u2009@\u2009Acme')} <team@acme.example>`, false],
  [`From: ${b64('Prof.\u202fDr.\u202fM\u00fcller')} <mueller@uni.example>`, false],
  // AO14: a host with \u00e4 or \u00f6 sent in punycode, as most servers send it, is its own address
  ['From: Kauppa <info@xn--kauppa-yva.fi>', false],
  ['From: info@xn--kauppa-yva.fi', false],
  ['From: Kauppa <info@xn--kauppa-yva.fi>, evil@attacker.example', true],
  // AP2: a host in another script's letters is odd: these draw as paypal.com and google.com (Cyrillic а, о)
  ['From: PayPal <service@xn--pypal-4ve.com>', true],
  ['From: service@xn--pypal-4ve.com', true],
  ['From: Google <no-reply@xn--ggle-55da.com>', true],
  // AV4: so is a Latin letter that draws as another (gıthub.com, its ı dotless) beside Latin ones, and a host of Latin
  // and Cyrillic letters (раypal.com) or of look-alikes under .com (аррӏе.com); a host with no Latin letter is its own
  ['From: GitHub <noreply@xn--gthub-n4a.com>', true],
  ['From: Kaspersky <news@xn--aspersky-lmb.com>', true],
  ['From: PayPal <service@xn--aypal-vva.com>', true],
  ['From: service@paypa\u017f.com', true],
  ['From: PayPal <service@xn--ypal-43d9g.com>', true],
  ['From: Apple <id@xn--80ak6aa92e.com>', true],
  ['From: Primer <info@xn--e1afmkfd.xn--p1ai>', false],
  ['From: Tanaka <info@xn--r8jz45g.xn--zckzah>', false],
] as const;
reset();
for (const [i, [from]] of froms.entries()) {
  const f = msg(100 + i, 'From mail', maya, NOW);
  f.source = Buffer.from(`${from}\r\nSubject: t\r\n\r\nhi`);
  boxes.INBOX.push(f);
}
const fromT = { folder: 'INBOX', uids: froms.map((_, i) => 100 + i) } as unknown as Thread;
const fm = await mail.thread(outlook, fromT, { peek: true });
for (const [i, [from, odd]] of froms.entries()) {
  assert.strictEqual(!!fm.find((m) => m.uid === 100 + i)?.oddFrom, odd, from);
}
// an odd From shows each address in it, so a second one is plain to see; a plain From has none to show
const shown = (from: string) => fm.find((m) => m.uid === 100 + froms.findIndex(([f]) => f === from))?.froms;
// AM1: no pill draws reversed: an override in a name is taken out of the addresses shown
assert.ok(!fm.some((m) => m.froms?.some((a) => /[\u202a-\u202e\u2066-\u2069]/.test(a))));
assert.ok(!fm.some((m) => /[\u202a-\u202e\u2066-\u2069]/.test(m.from?.name ?? ''))); // nor any name
assert.strictEqual(shown('From: Bob <bob@x.com>'), undefined);
assert.deepStrictEqual(shown('From: bob@x.com, evil@attacker.example'), ['bob@x.com', 'evil@attacker.example']);
assert.deepStrictEqual(shown('From: bob@x.com\r\nFrom: evil@attacker.example')?.sort(), [
  'bob@x.com',
  'evil@attacker.example',
]);
assert.deepStrictEqual(shown('From: evil@attacker.example <bob@x.com>'), ['bob@x.com', 'evil@attacker.example']);
assert.deepStrictEqual(shown('From: bob@x.com (evil@attacker.example)'), ['bob@x.com', 'evil@attacker.example']);
assert.deepStrictEqual(shown('From: <@attacker.example:bob@x.com>'), ['bob@x.com']);
assert.deepStrictEqual(shown('From: Jörg <jörg@bücher.de>, evil@attacker.example'), [
  'jörg@bücher.de',
  'evil@attacker.example',
]);
assert.deepStrictEqual(shown('From: "Bob <bob@x.com>" <evil@attacker.example>'), [
  'evil@attacker.example',
  'bob@x.com',
]);
assert.deepStrictEqual(shown('From: =?UTF-8?B?c3VwcG9ydEBwYXlwYWwuY29t?= <evil@attacker.example>'), [
  'evil@attacker.example',
  'support@paypal.com',
]);
assert.deepStrictEqual(shown('From: =?UTF-8?B?Qm9iIDxib2JAeC5jb20+?='), ['bob@x.com']);
assert.deepStrictEqual(shown(`From: "'bob@x.com' via golang-nuts" <golang-nuts@googlegroups.com>`), [
  'golang-nuts@googlegroups.com',
  'bob@x.com', // no quotes round it
]);
assert.deepStrictEqual(shown('From: "PayPal <service@paypal.com.>" <evil@attacker.example>'), [
  'evil@attacker.example',
  'service@paypal.com.',
]);
// AK6: a full-width or small @ in a name shows its address, as it reads, so the window says odd from.
for (const at of ['\uff20', '\ufe6b']) {
  assert.deepStrictEqual(shown(`From: "service${at}paypal.com" <evil@attacker.example>`), [
    'evil@attacker.example',
    'service@paypal.com',
  ]);
}
assert.deepStrictEqual(shown('From: =?UTF-8?B?Ym9iQHguY29tLCBldmlsQGF0dGFja2VyLmV4YW1wbGU=?='), [
  'bob@x.com',
  'evil@attacker.example',
]);
// every address, for the window to count past the 10 it shows; none longer than an address can be (254)
const many = msg(219, 'Many from', maya, NOW);
many.source = Buffer.from(
  `From: ${[...Array(11)].map((_, i) => `bob${i}@x.com`).join(', ')}, evil@attacker.example, ${'a'.repeat(300)}@x.com\r\nSubject: t\r\n\r\nhi`,
);
boxes.INBOX = [many];
const [mf] = await mail.thread(outlook, { folder: 'INBOX', uids: [219] } as unknown as Thread, { peek: true });
assert.strictEqual(mf?.froms?.length, 13);
assert.ok(mf?.froms?.includes('evil@attacker.example'));
assert.strictEqual(Math.max(...(mf?.froms ?? []).map((a) => a.length)), 254);
const t0 = performance.now(); // a long From is read once, not rescanned from each start
for (const [i, from] of [`From: ${'a'.repeat(200000)}`, `From: <${'a'.repeat(200000)}`].entries()) {
  const f = msg(220 + i, 'Long from', maya, NOW); // past the Froms above
  f.source = Buffer.from(`${from}\r\nSubject: t\r\n\r\nhi`);
  boxes.INBOX = [f];
  const [lf] = await mail.thread(outlook, { folder: 'INBOX', uids: [220 + i] } as unknown as Thread, { peek: true });
  assert.strictEqual(lf?.oddFrom, true);
  assert.ok((lf?.froms?.length ?? 0) <= 1);
}
assert.ok(performance.now() - t0 < 2000, `${Math.round(performance.now() - t0)} ms`);
// a file opens by its name, never another file of the mail; the index tells apart two of one name
reset();
const namedPart = (name: string, body: string) =>
  `--b\r\nContent-Type: text/plain; name=${name}\r\nContent-Disposition: attachment; filename=${name}\r\n\r\n${body}\r\n`;
const files = msg(81, 'Files', maya, NOW);
files.source = Buffer.from(
  `From: a@x.fi\r\nSubject: Files\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nhi\r\n${namedPart('other.pdf', 'OTHER')}${namedPart('same.txt', 'ONE')}${namedPart('same.txt', 'TWO')}--b--\r\n`,
);
boxes.INBOX.push(files);
const fileText = async (name: string, index: number) =>
  (await mail.attachment(outlook, 'INBOX', 81, name, index)).content.toString().trim();
await assert.rejects(mail.attachment(outlook, 'INBOX', 81, 'plan-a.txt', 0), {
  message: 'plan-a.txt not in that mail',
});
assert.strictEqual(await fileText('other.pdf', 0), 'OTHER');
assert.strictEqual(await fileText('same.txt', 1), 'ONE');
assert.strictEqual(await fileText('same.txt', 2), 'TWO');
assert.strictEqual(await fileText('same.txt', 0), 'ONE'); // the index is another file's: the first of that name
// a draft sent or thrown away takes every copy of it out of Drafts: its uid, and each Message-ID with its key
reset();
const draftCopy = (uid: number, id: string) => {
  const m = msg(uid, 'Re: plan', maya, NOW);
  m.envelope.messageId = id;
  return m;
};
boxes.Drafts.push(
  draftCopy(91, '<dude.draft.k1.a@x.fi>'),
  draftCopy(92, '<dude.draft.k1.b@x.fi>'),
  draftCopy(93, '<dude.draft.k2.a@x.fi>'),
  msg(94, 'Other draft', maya, NOW),
);
await mail.deleteDraft(outlook, 92, 'k1');
assert.deepStrictEqual(
  boxes.Drafts.map((m) => m.uid),
  [93, 94],
);
await mail.deleteDraft(outlook, null, 'k2'); // a server that gave no uid: the key alone
assert.deepStrictEqual(
  boxes.Drafts.map((m) => m.uid),
  [94],
);
// Gmail: a mail with no Message-ID shows once, as its inbox copy, not again as its All Mail copy (one X-GM-MSGID,
// imapflow's emailId)
reset();
const gid = (m: FakeMsg, emailId: string) => Object.assign(m, { emailId });
boxes.INBOX = [gid(msg(341, 'No id', maya, NOW), 'g1'), gid(msg(342, 'No id either', maya, NOW + 1), 'g2')];
boxes['[Gmail]/All Mail'] = [
  gid(msg(441, 'No id', maya, NOW), 'g1'),
  gid(msg(442, 'No id either', maya, NOW + 1), 'g2'),
  gid(msg(443, 'Archived reply', maya, NOW + 2), 'g3'),
];
const noIds = await mail.thread(gmail, { folder: 'INBOX', uids: [341, 342], threadId: 't1' } as unknown as Thread, {
  peek: true,
});
assert.deepStrictEqual(
  noIds.map((m) => `${m.folder} ${m.uid}`),
  ['INBOX 341', 'INBOX 342', '[Gmail]/All Mail 443'],
);
// Gmail threads a reply with a new subject, or a forward, apart from its conversation: the copy of one sent from here
// (no uid yet) comes from All Mail by its Message-ID, and nothing is asked when none was sent
reset();
const mineSent = msg(451, 'New subject', { name: 'Me', address: 'me@gmail.example' }, NOW);
mineSent.envelope.messageId = '<sent1@gmail.example>';
mineSent.source = Buffer.from('Message-ID: <sent1@gmail.example>\r\nSubject: New subject\r\n\r\nhello');
boxes['[Gmail]/All Mail'] = [mineSent, msg(452, 'Other', maya, NOW)];
const planT = { folder: 'INBOX', uids: [1], threadId: 't2', subject: 'Plan' } as unknown as Thread;
const sentHere = await mail.related(gmail, planT, [
  { messageId: '<1@x>', uid: 1 },
  { messageId: '<sent1@gmail.example>' },
]);
assert.deepStrictEqual(
  sentHere.map((m) => `${m.folder} ${m.uid} ${m.messageId}`),
  ['[Gmail]/All Mail 451 <sent1@gmail.example>'],
);
assert.deepStrictEqual(
  searched.map(([box]) => box),
  ['[Gmail]/All Mail'],
);
searched = [];
assert.deepStrictEqual(await mail.related(gmail, planT, [{ messageId: '<1@x>', uid: 1 }]), []);
assert.deepStrictEqual(searched, []);
// AM9: until Gmail's search finds that copy, each open asks only for it, not for every uid in All Mail (megabytes on a
// big account): only a moved mail is looked for among a folder's newest
byHeader = 'none';
assert.deepStrictEqual(await mail.related(gmail, planT, [{ messageId: '<sent1@gmail.example>' }]), []);
assert.deepStrictEqual(
  (searched as [string, { all?: boolean }][]).filter(([, c]) => c.all),
  [],
);
// A todo's or event's mail moved since it was put there (done elsewhere): its uid is gone from the folder it names, so
// its copy is found in Done by its Message-ID, and E acts there
reset();
const away = msg(77, 'Moved', maya, NOW);
away.envelope.messageId = '<5@x>';
boxes.Archive = [away];
const stale = { folder: 'INBOX', uids: [5], mids: ['<5@x>'] } as unknown as Thread;
assert.deepStrictEqual(
  (await mail.thread(outlook, stale, { peek: true })).map((m) => `${m.folder} ${m.uid}`),
  ['Archive 77'],
);
// AJ3: found however far back in Done it went, not only among its newest 300
reset();
const deep = msg(78, 'Long done', maya, NOW - 30 * DAY);
deep.envelope.messageId = '<deep@x>';
boxes.Archive = [deep, ...[...Array(400)].map((_, i) => msg(1000 + i, 'Done since', news, NOW - i))];
const stale2 = { folder: 'INBOX', uids: [8], mids: ['<deep@x>'] } as unknown as Thread;
assert.deepStrictEqual(
  (await mail.thread(outlook, stale2, { peek: true })).map((m) => `${m.folder} ${m.uid}`),
  ['Archive 78'],
);
// AK7: one search a folder for all its Message-IDs, and only exact matches kept (a server may match a header loosely);
// a server that finds none by Message-ID (some don't index it) or refuses the search finds it among the newest 300
reset();
const m1 = msg(79, 'Moved', maya, NOW),
  m2 = msg(80, 'Moved reply', maya, NOW);
m1.envelope.messageId = '<m1@x>';
m2.envelope.messageId = '<m2@x>';
boxes.Archive = [m1, msg(81, 'Not it', news, NOW), m2];
const stale3 = { folder: 'INBOX', uids: [9], mids: ['<m1@x>', '<m2@x>'] } as unknown as Thread;
for (const how of ['none', 'refused', 'loose', 'exact'] as const) {
  [byHeader, failing, searched] = [how === 'refused' ? 'exact' : how, how === 'refused' ? 'Archive' : null, []];
  assert.deepStrictEqual(
    (await mail.thread(outlook, stale3, { peek: true })).map((m) => `${m.folder} ${m.uid}`),
    ['Archive 79', 'Archive 80'],
    how,
  );
  if (how === 'exact') {
    assert.deepStrictEqual(
      searched.map(([box]) => box),
      ['Archive'],
    );
  }
}
// AO4: a ref kept by 0.5.15 has no mids, only its row's Message-ID: done since, it is found by that. AO3's search rows
// and a mail with no Message-ID at all: by its subject, sender and date, all exact, so never another mail
reset();
const old = msg(82, 'Kept in 0.5.15', maya, NOW);
old.envelope.messageId = '<old@x>';
boxes.Archive = [msg(83, 'Kept in 0.5.15', maya, NOW + 1), old];
const ref0515 = {
  folder: 'INBOX',
  uids: [5],
  id: 'INBOX:5',
  messageId: '<old@x>',
  key: '<old@x>',
  subject: 'Kept in 0.5.15',
  from: maya,
  date: NOW,
} as unknown as Thread;
assert.deepStrictEqual(
  (await mail.thread(outlook, ref0515, { peek: true })).map((m) => `${m.folder} ${m.uid}`),
  ['Archive 82'],
);
reset();
const noId = msg(84, 'No Message-ID', maya, NOW);
noId.envelope.messageId = undefined as unknown as string;
boxes.Archive = [msg(85, 'No Message-ID', maya, NOW + 1), msg(86, 'No Message-ID', news, NOW), noId];
const bare = { folder: 'INBOX', uids: [5], id: 'INBOX:5', subject: 'No Message-ID', from: maya, date: NOW };
assert.deepStrictEqual(
  (await mail.thread(outlook, bare as unknown as Thread, { peek: true })).map((m) => `${m.folder} ${m.uid}`),
  ['Archive 84'],
);
boxes.Archive = [msg(85, 'No Message-ID', maya, NOW + 1)];
assert.deepStrictEqual(await mail.thread(outlook, { ...bare, uids: [6] } as unknown as Thread, { peek: true }), []);
// done here: the mail it named is not read from memory again (it would show, and E would act on nothing)
reset();
boxes.INBOX = [msg(6, 'Done here', maya, NOW)];
const here = { folder: 'INBOX', uids: [6], mids: ['<6@x>'] } as unknown as Thread;
await mail.thread(outlook, here, { peek: true });
await mail.act(outlook, here, 'done');
assert.deepStrictEqual(
  (await mail.thread(outlook, here, { peek: true })).map((m) => `${m.folder} ${m.uid}`),
  ['Archive 900'],
);
// A file opens from the mail shown wherever that mail is now, found by its Message-ID: the place the window has goes
// stale when the mail moves without dude (done on the phone; a Gmail mail's inbox copy, gone once done). Never another
// mail's file, even one at the uid the window has
const withFile = (uid: number, id: string, body: string) => {
  const m = msg(uid, 'Plan', maya, NOW);
  m.envelope.messageId = id;
  m.source = Buffer.from(
    `Message-ID: ${id}\r\nFrom: a@x.fi\r\nSubject: Plan\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nhi\r\n${namedPart('plan.txt', body)}--b--\r\n`,
  );
  return m;
};
type Shown = { folder: string; uid: number; messageId: string };
const planFile = async (a: Acct, m: Shown) =>
  (await mail.attachment(a, m.folder, m.uid, 'plan.txt', 0, m.messageId)).content.toString().trim();
for (const [a, done] of [
  [outlook, 'Archive'],
  [gmail, '[Gmail]/All Mail'],
] as const) {
  reset();
  boxes.INBOX = [withFile(12, '<plan@x>', 'PLAN')];
  const planRow = { folder: 'INBOX', uids: [12], mids: ['<plan@x>'], threadId: 'tp' } as unknown as Thread;
  const seen = (await mail.thread(a, planRow, { peek: true })).find((m) => m.messageId === '<plan@x>') as Shown; // read here once: remembered
  boxes[done] = [{ ...(boxes.INBOX[0] as FakeMsg), uid: 912 }];
  boxes.INBOX = [];
  assert.strictEqual(await planFile(a, seen), 'PLAN', a.provider);
  // what that found out: the conversation is read from where the mail is now, not from memory
  assert.deepStrictEqual(
    (await mail.thread(a, planRow, { peek: true })).map((m) => `${m.folder} ${m.uid}`),
    [`${done} 912`],
    a.provider,
  );
  boxes.INBOX = [withFile(12, '<other@x>', 'OTHER')]; // the uid names another mail now (the folder was made anew)
  assert.strictEqual(await planFile(a, seen), 'PLAN', a.provider);
  boxes[done] = [];
  // AO15: gone from all three (filed elsewhere, deleted): said in dude's words
  await assert.rejects(planFile(a, seen), { message: 'mail moved or gone. find it with search.' }, a.provider);
  // AO2: a Message-ID written without <> is the window's with them (mailparser adds them): its file opens, here and
  // once the mail is done
  reset();
  boxes.INBOX = [withFile(13, 'plan-1234@host.example', 'BARE')];
  const bareRow = { folder: 'INBOX', uids: [13], mids: ['<plan-1234@host.example>'] } as unknown as Thread;
  const bareMsg = (await mail.thread(a, bareRow, { peek: true }))[0] as Shown;
  assert.strictEqual(bareMsg.messageId, '<plan-1234@host.example>', a.provider);
  assert.strictEqual(await planFile(a, bareMsg), 'BARE', a.provider);
  boxes[done] = [{ ...(boxes.INBOX[0] as FakeMsg), uid: 913 }];
  boxes.INBOX = [];
  assert.strictEqual(await planFile(a, bareMsg), 'BARE', a.provider);
  // AO9: another mail with its Message-ID and a file of the same name, in the inbox, never opens in its place: a mail
  // gone from where it was is looked for in Done first, and where the server numbers each mail (Gmail), by that number
  reset();
  const num = (m: FakeMsg, n: string) => (a === gmail ? gid(m, n) : m); // Outlook numbers none
  boxes.INBOX = [num(withFile(14, '<real@x>', 'REAL'), 'e-real')];
  const realRow = { folder: 'INBOX', uids: [14], mids: ['<real@x>'] } as unknown as Thread;
  const real = (await mail.thread(a, realRow, { peek: true }))[0] as Shown;
  const forged = num(withFile(15, '<real@x>', 'FORGED'), 'e-forged');
  boxes[done] = [...(a === gmail ? [{ ...forged, uid: 913 }] : []), { ...(boxes.INBOX[0] as FakeMsg), uid: 914 }];
  boxes.INBOX = [forged];
  assert.strictEqual(await planFile(a, real), 'REAL', a.provider);
}
// AO15: Gmail's All Mail is never read through for a file's mail: Gmail finds a Message-ID itself
reset();
byHeader = 'none';
boxes['[Gmail]/All Mail'] = [withFile(16, '<plan@x>', 'PLAN')];
await assert.rejects(planFile(gmail, { folder: 'INBOX', uid: 12, messageId: '<plan@x>' }), {
  message: 'mail moved or gone. find it with search.',
});
byHeader = 'exact';

// Gmail's Done is All Mail, which holds inbox mail too: its list says which conversations are still in the inbox (the
// Inbox label), and done on one takes that label off (a move to All Mail, where it already is, did nothing)
reset();
const lab = (m: FakeMsg, ...labels: string[]) => Object.assign(m, { labels: new Set(labels) });
assert.deepStrictEqual(
  (await mail.list(outlook, 'done')).map((t) => `${t.subject} ${t.inbox}`),
  ['Old thesis notes undefined'], // Outlook's Done (Archive) holds no inbox mail
);
delete boxes.Archive; // Gmail has none: Done is All Mail
mail.forget(gmail.email);
boxes['[Gmail]/All Mail'] = [
  lab(msg(461, 'In inbox', maya, NOW), '\\Inbox', '\\Important'),
  lab(msg(462, 'Archived', news, NOW - DAY), 'Work'),
];
const gDone = await mail.list(gmail, 'done');
assert.deepStrictEqual(
  gDone.map((t) => `${t.subject} ${t.inbox}`),
  ['In inbox true', 'Archived false'],
);
const gDoneNow = await mail.act(gmail, gDone[0], 'done');
assert.deepStrictEqual(labelled, [['[Gmail]/All Mail', '461', ['\\Inbox'], true]]);
assert.deepStrictEqual([gDoneNow.id, gDoneNow.inbox], [gDone[0].id, false]);
labelled = [];
// the window's bridge (preload.js, a script) passes each mail's uid: only a mail sent from here is looked for, not
// every mail of the conversation each time it opens
const bridged: unknown[][] = [];
let api: { related: (t: unknown, have: unknown[]) => Promise<unknown> } | undefined;
new Function('require', readFileSync(new URL('../../desktop/preload.js', import.meta.url), 'utf8'))(() => ({
  contextBridge: {
    exposeInMainWorld: (name: string, v: typeof api) => {
      if (name === 'mail') {
        api = v; // the notes' world comes after it
      }
    },
  },
  ipcRenderer: { invoke: async (...a: unknown[]) => bridged.push(a), on: () => {} },
}));
await api?.related(planT, [{ uid: 1, messageId: '<1@x>', text: 'long' }, { messageId: '<sent1@gmail.example>' }]);
assert.deepStrictEqual(bridged, [
  [
    'mail',
    'related',
    planT,
    [
      { uid: 1, messageId: '<1@x>', inReplyTo: undefined, references: undefined },
      { uid: undefined, messageId: '<sent1@gmail.example>', inReplyTo: undefined, references: undefined },
    ],
  ],
]);
console.log('mail search ok');
