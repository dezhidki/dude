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
assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
assert.strictEqual(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
fd = new SearchDb(file);
assert.deepStrictEqual(fd.uids('INBOX'), [1]);
fd.close();
const r = new DatabaseSync(file);
r.prepare("UPDATE meta SET v='0' WHERE k='schema'").run();
r.close();
fd = new SearchDb(file);
assert.deepStrictEqual(fd.uids('INBOX'), []);
fd.put([row('INBOX', 2, 'New', 'new words')]);
assert.deepStrictEqual(fd.uids('INBOX'), [2]);
fd.close();
fs.rmSync(dir, { recursive: true });
console.log('searchdb ok');
