// Run: node tests/desktop/searchdb.test.ts
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dbFile, gLabel, type Row, SearchDb } from '../../desktop/searchdb.ts';

const row = (folder: string, uid: number, subject: string, text: string, o: Partial<Row> = {}) => ({
  uid,
  key: `${folder}:${uid}`,
  chain: ['<a@x>'],
  subject,
  from: { name: 'Ann Lee', address: 'ann@x.com' },
  to: [{ name: 'Bob', address: 'bob@y.org' }],
  date: 1000 + uid,
  unread: true,
  starred: false,
  list: false,
  snippet: text,
  atts: [{ name: 'plan.pdf', type: 'application/pdf', size: 5 }],
  size: 10,
  folder,
  labels: ['inbox'],
  text,
  ...o,
});

const count = (x: SearchDb) => x.stats().mails;
const db = new SearchDb(':memory:');
db.put([
  row('INBOX', 3, 'Three', 'gamma words'),
  row('INBOX', 1, 'One', 'alpha words'),
  row('INBOX', 2, 'Two', 'beta words'),
  row('Sent', 1, 'Sent one', 'delta words'),
]);
assert.deepStrictEqual(db.uids('INBOX'), [1, 2, 3]);
assert.strictEqual(count(db), 4);
db.put([row('INBOX', 1, 'One again', 'alpha words')]);
assert.strictEqual(count(db), 4);

const raw = (db as unknown as { db: DatabaseSync }).db;
const get = (sql: string, ...a: string[]) => raw.prepare(sql).all(...a) as Record<string, unknown>[];
const one = get("SELECT * FROM msgs WHERE folder='INBOX' AND uid=1")[0];
assert.strictEqual(one.subject, 'One again');
assert.strictEqual(one.labels, '|inbox|');
const sh = get('SELECT * FROM short WHERE rowid=?', String(one.id))[0];
assert.strictEqual(sh.sender, 'Ann Lee ann@x.com');
assert.strictEqual(sh.recips, 'Bob bob@y.org');
assert.strictEqual(sh.files, 'plan.pdf');
assert.strictEqual(get("SELECT rowid FROM short WHERE short MATCH 'again'").length, 1);
assert.strictEqual(get("SELECT rowid FROM short WHERE short MATCH 'Three'").length, 1);

db.flags('INBOX', [1], { unread: false, starred: true, labels: ['work', 'x'] });
const f = get("SELECT unread, starred, labels FROM msgs WHERE folder='INBOX' AND uid=1")[0];
assert.deepStrictEqual({ ...f }, { unread: 0, starred: 1, labels: '|work|x|' });

assert.strictEqual(get("SELECT rowid FROM body WHERE body MATCH 'beta'").length, 1);
assert.strictEqual(get("SELECT rowid FROM body WHERE body MATCH 'alp*'").length, 1);
db.drop('INBOX', [2]);
assert.deepStrictEqual(db.uids('INBOX'), [1, 3]);
assert.strictEqual(get("SELECT rowid FROM body WHERE body MATCH 'beta'").length, 0);
assert.strictEqual(get("SELECT rowid FROM short WHERE short MATCH 'Two'").length, 0);

const st = { folder: 'Sent', validity: '7', low: 1, high: 9, modseq: '12', done: false, total: 40 };
db.setState(st);
assert.deepStrictEqual(db.state('Sent'), st);
db.setState({ ...st, done: true, low: null, modseq: null });
assert.deepStrictEqual(db.state('Sent'), { ...st, done: true, low: null, modseq: null });
assert.strictEqual(db.state('nope'), null);
assert.deepStrictEqual(db.folders(), ['Sent']);
db.drop('Sent');
assert.deepStrictEqual(db.uids('Sent'), []);
assert.strictEqual(db.state('Sent'), null);
assert.strictEqual(get("SELECT rowid FROM body WHERE body MATCH 'delta'").length, 0);

assert.strictEqual(db.spent('2026-12-03', 500), 500);
assert.strictEqual(db.spent('2026-12-03', 300), 800);
assert.strictEqual(db.spent('2026-12-03'), 800);
assert.strictEqual(db.spent('2026-12-04'), 0);
assert.ok(db.stats().bytes > 0);
db.close();

assert.strictEqual(gLabel('\\Inbox'), 'inbox');
assert.strictEqual(gLabel('\\Draft'), 'drafts');
assert.strictEqual(gLabel('Work/Keep Me'), 'work-keep-me');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dude-sdb-'));
assert.strictEqual(path.basename(dbFile(dir, 'Me+x@Gmail.com')), 'me_x@gmail.com.db');
const file = dbFile(path.join(dir, 'search'), 'a@b.c');
let fd = new SearchDb(file);
fd.put([row('INBOX', 1, 'Kept', 'kept words')]);
fd.close();
if (process.platform !== 'win32') {
  // Windows has no such modes
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  assert.strictEqual(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
}
fd = new SearchDb(file);
assert.deepStrictEqual(fd.uids('INBOX'), [1]);
fd.close();
// FTS5 merges only in merge() steps: automerge is off in a new file, and in an old one once opened
const automerge = () => {
  const x = new DatabaseSync(file),
    v = ['short', 'body'].map(
      (t) => (x.prepare(`SELECT v FROM ${t}_config WHERE k='automerge'`).get() as { v: number })?.v,
    );
  x.close();
  return v;
};
assert.deepStrictEqual(automerge(), [0, 0]);
const old = new DatabaseSync(file); // a file from before: FTS5's default
old.exec("INSERT INTO short(short, rank) VALUES('automerge', 4); INSERT INTO body(body, rank) VALUES('automerge', 4)");
old.close();
assert.deepStrictEqual(automerge(), [4, 4]);
fd = new SearchDb(file);
fd.merge(300);
fd.close();
assert.deepStrictEqual(automerge(), [0, 0]);
const r = new DatabaseSync(file);
r.prepare("UPDATE meta SET v='0' WHERE k='schema'").run();
r.close();
fd = new SearchDb(file);
assert.deepStrictEqual(fd.uids('INBOX'), []);
// a file of schema 2 is read again from the start: its mail kept raw &rsquo; and an attached mail's inner.pdf chip
fd.put([row('INBOX', 1, 'Old', 'old words')]);
fd.close();
const r2 = new DatabaseSync(file);
r2.prepare("UPDATE meta SET v='2' WHERE k='schema'").run();
r2.close();
fd = new SearchDb(file);
assert.deepStrictEqual(fd.uids('INBOX'), []);
fd.put([row('INBOX', 2, 'New', 'new words')]);
assert.deepStrictEqual(fd.uids('INBOX'), [2]);
fd.close();
fs.rmSync(dir, { recursive: true });
// from: a whole address is that sender alone, not one whose address ends the same (john.smith@uni.fi); a part of one
// still finds by words
{
  const q = new SearchDb(':memory:'),
    smith = { name: 'Ann Smith', address: 'Smith@uni.fi' },
    john = { name: 'John Smith', address: 'john.smith@uni.fi' };
  q.put([
    row('INBOX', 1, 'Hers', 'x', { from: smith }),
    row('INBOX', 2, 'His', 'x', { from: john }),
    row('INBOX', 3, 'His too', 'x', { from: john }),
  ]);
  const o = { gmail: false, roles: { inbox: 'INBOX' } },
    subs = (s: string) =>
      q
        .query(s, o)
        .rows.map((w) => w.subject)
        .sort()
        .join('|');
  assert.strictEqual(subs('from:smith@uni.fi'), 'Hers');
  assert.strictEqual(subs('-from:smith@uni.fi'), 'His|His too');
  assert.strictEqual(subs('from:smith'), 'Hers|His|His too');
  assert.strictEqual(subs('from:uni.fi'), 'Hers|His|His too');
  // folded as the index folds (case, accents), and a domain cut short still finds by words
  q.put([
    row('INBOX', 4, 'Mum', 'x', { from: { name: 'Äiti', address: 'äiti@koti.fi' } }),
    row('INBOX', 5, 'Mum too', 'x', { from: { name: 'Äiti', address: 'Äiti@koti.fi' } }),
  ]);
  assert.strictEqual(subs('from:aiti@koti.fi'), 'Mum|Mum too');
  assert.strictEqual(subs('from:äiti@koti.fi'), 'Mum|Mum too');
  assert.strictEqual(subs('from:SMITH@UNI.FI'), 'Hers');
  assert.strictEqual(subs('from:smith@uni.f'), 'Hers|His|His too');
  assert.strictEqual(subs('from:x.f'), '');
  // a typed address cut short in its domain finds the senders it begins: main found them through the phrase
  q.put([
    row('INBOX', 6, 'Gm', 'x', { from: { name: 'Ann', address: 'ann@gmail.com' } }),
    row('INBOX', 7, 'Uk', 'x', { from: { name: 'Ann', address: 'ann@company.co.uk' } }),
    row('INBOX', 8, 'Au', 'x', { from: { name: 'Ann', address: 'ann@company.com.au' } }),
    row('INBOX', 9, 'Grp', 'x', { from: { name: "'ann@x.fi' via G", address: 'group@googlegroups.com' } }),
    row('INBOX', 10, 'Xcom', 'x', { from: { name: 'Ann', address: 'ann@x.com' } }),
    row('INBOX', 11, 'Xco', 'x', { from: { name: 'Ann', address: 'ann@x.co' } }),
  ]);
  assert.strictEqual(subs('from:ann@gmail.co'), 'Gm');
  assert.strictEqual(subs('from:ann@company.co'), 'Au|Uk');
  q.put([row('INBOX', 12, 'Sig', 'x', { from: { name: 'S', address: 'ΣΑΣ@x.gr' } })]);
  assert.strictEqual(subs('from:σασ@x.gr'), 'Sig'); // final sigma
  assert.strictEqual(subs('from:smith@uni.fi'), 'Hers');
  // an address only in the display name (Google Groups' "'ann@x.fi' via G")
  assert.strictEqual(subs('from:ann@x.fi'), 'Grp');
  // the side pane asks for exactly one address: ann@x.co is not ann@x.com
  const ex = (s: string) =>
    q
      .query(s, { ...o, exact: true })
      .rows.map((w) => w.subject)
      .sort()
      .join('|');
  assert.strictEqual(ex('from:ann@x.co'), 'Xco');
  assert.strictEqual(subs('from:ann@x.co'), 'Xco|Xcom');
  assert.strictEqual(ex('from:ann@x.fi'), '');
  assert.strictEqual(ex('from:smith@uni.fi'), 'Hers');
  q.close();
}
// Search words -> query.
{
  const me = { name: 'Me', address: 'me@home.net' },
    maya = { name: 'Maya Isomöttönen', address: 'maya@example.edu' },
    news = { name: 'Weekly', address: 'news@shop.com' };
  const q = new SearchDb(':memory:');
  const m = (folder: string, uid: number, subject: string, text: string, extra: Partial<Row> = {}) =>
    row(folder, uid, subject, text, {
      from: maya,
      to: [me],
      date: Date.UTC(2026, 5, uid),
      atts: [],
      labels: [],
      ...extra,
    });
  q.put([
    m('INBOX', 1, 'Poster v2', 'the poster looks great, see you tomorrow', {
      atts: [{ name: 'poster.pdf', type: 'application/pdf', size: 5 }],
      labels: ['inbox'],
      messageId: '<p@x>',
      size: 3000,
    }),
    m('Sent', 2, 'Re: Poster v2', 'thanks', { from: me, to: [maya], unread: false }),
    m('INBOX', 3, 'Weekly news', 'deals', { from: news, list: true, labels: ['inbox'] }),
    m('Work/Keep Me', 4, 'Keep this', 'keep', { from: news, labels: ['work-keep-me'] }),
    m('Spam', 5, 'Cheap pills', 'cheap', { from: news }),
    m('INBOX', 6, 'Old one', 'ancient', { from: news, date: Date.UTC(2024, 4, 1) }),
  ]);
  const roles = { inbox: 'INBOX', sent: 'Sent', spam: 'Spam', trash: 'Trash' };
  const o = { gmail: false, roles };
  const ids = (s: string, x = o) =>
    q
      .query(s, x)
      .rows.map((w) => w.subject)
      .sort();
  assert.deepStrictEqual(ids('mott'), ['Poster v2', 'Re: Poster v2']);
  assert.deepStrictEqual(ids('isomött'), ['Poster v2', 'Re: Poster v2']);
  assert.deepStrictEqual(ids('from:mott'), ['Poster v2']);
  assert.deepStrictEqual(ids('tomor'), ['Poster v2']);
  assert.deepStrictEqual(ids('morrow'), []);
  assert.deepStrictEqual(ids('"looks great"'), ['Poster v2']);
  assert.deepStrictEqual(ids('from:maya -has:attachment'), []);
  assert.deepStrictEqual(ids('filename:pdf'), ['Poster v2']);
  assert.deepStrictEqual(ids('is:unread is:list'), ['Weekly news']);
  assert.deepStrictEqual(ids('in:"work/keep me"'), ['Keep this']);
  assert.deepStrictEqual(ids('cheap'), []);
  assert.deepStrictEqual(ids('in:spam cheap'), ['Cheap pills']);
  assert.deepStrictEqual(ids('before:2025/01/01'), ['Old one']);
  assert.deepStrictEqual(ids('domain:example.edu'), ['Poster v2']);
  assert.deepStrictEqual(ids('domain:ample.edu'), []);
  assert.deepStrictEqual(ids('larger:2k'), ['Poster v2']);
  assert.deepStrictEqual(ids('to:maya'), ['Re: Poster v2']);
  assert.deepStrictEqual(ids('subject:keep'), ['Keep this']);
  assert.deepStrictEqual(ids('ma subject:poster'), ['Poster v2', 'Re: Poster v2']);
  assert.deepStrictEqual(ids('-poster is:list'), ['Weekly news']);
  assert.strictEqual(ids('after:2026/01/01 newer_than:1d').length, 0);
  assert.strictEqual(q.query('category:social', o).unknown, true);
  assert.strictEqual(q.query('is:important', o).unknown, true);
  assert.strictEqual(q.query('has:drive', o).unknown, true);
  assert.strictEqual(q.query('is:unread has:attachment', o).unknown, false);
  assert.strictEqual(q.query('poster', o).unknown, false);
  // Gmail's own words, which the index can't read: Gmail answers them, as it did before the index
  for (const w of ['from:me', 'to:Me', '-cc:me', 'bcc:me', 'alice OR bob', 'a AROUND 3 b', 'a AND b', '{alice bob}']) {
    assert.strictEqual(q.query(w, { ...o, gmail: true }).unknown, true, w);
    assert.strictEqual(q.query(w, o).unknown, false, w); // Outlook never knew them: words, as before
  }
  for (const w of ['subject:(lunch plans)', '-(a b)', 'from:(ann bob)']) {
    assert.strictEqual(q.query(w, { ...o, gmail: true }).unknown, true, w);
  }
  for (const w of ['from:meg', 'alice or bob', 'poster', 'is:unread']) {
    assert.strictEqual(q.query(w, { ...o, gmail: true }).unknown, false, w);
  }
  assert.strictEqual(q.query('', { ...o, limit: 2 }).rows.length, 2);
  for (const odd of [
    '"',
    'a"b',
    'NEAR(x y)',
    '(',
    '*',
    'poster*',
    'AND OR NOT',
    '-"',
    'x:',
    "'; drop table msgs; --",
  ]) {
    assert.doesNotThrow(() => q.query(odd, o), odd);
  }
  for (const w of ['ad', 'na', 'to:ad', 'filename:ty', 'filename:si', 'ty']) {
    assert.deepStrictEqual(ids(w), [], w);
  }
  assert.deepStrictEqual(ids('filename:po'), ['Poster v2']);
  assert.deepStrictEqual(ids('to:ma'), ['Re: Poster v2']);
  assert.strictEqual(count(q), 6);
  const first = q.query('poster', o).rows.find((x) => x.folder === 'INBOX') as Row;
  assert.strictEqual(first.key, '<p@x>');
  assert.strictEqual(first.folder, 'INBOX');
  assert.deepStrictEqual(first.to, [me]);
  assert.strictEqual(q.query('cheap in:spam', o).rows[0]?.key, '5');

  const g = { gmail: true, roles };
  assert.deepStrictEqual(ids('in:inbox', g), ['Poster v2', 'Weekly news']);
  assert.deepStrictEqual(ids('label:work-keep-me', g), ['Keep this']);
  assert.deepStrictEqual(ids('in:anywhere cheap', g), ['Cheap pills']);

  assert.strictEqual(q.people('ma')[0]?.address, 'maya@example.edu');
  assert.strictEqual(q.people('iso')[0]?.address, 'maya@example.edu');
  assert.strictEqual(q.people('xyz').length, 0);
  assert.strictEqual(q.people('exa')[0]?.address, 'maya@example.edu');
  assert.strictEqual(q.people('mple').length, 0);
  assert.strictEqual(q.people('')[0]?.address, 'me@home.net');
  assert.ok(q.people('').length >= 3);
  q.close();
}

// before: and after: count local days (last: the time zone stays set)
{
  process.env.TZ = 'Europe/Helsinki';
  const d = new SearchDb(':memory:');
  d.put([row('INBOX', 1, 'Early', 'x', { date: new Date(2025, 5, 1, 0, 30).getTime() })]);
  const n = (s: string) => d.query(s, { gmail: false, roles: {} }).rows.length;
  assert.strictEqual(n('after:2025/06/01'), 1);
  assert.strictEqual(n('before:2025/06/01'), 0);
  assert.strictEqual(n('before:2025-06-02'), 1);
  d.close();
}

console.log('searchdb ok');
